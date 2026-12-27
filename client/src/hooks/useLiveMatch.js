import { useCallback, useEffect, useReducer, useRef } from 'react';
import { apiRequest, matchSocketUrl, savedAt, SOCKET_SERVERS } from '../services/api.js';
import { endsInnings } from '../utils/cricket.js';

const MAX_BALLS_KEPT = 150; // enough for the feed and this over; older balls are dropped from memory
const MAX_CHAT_KEPT = 100;
const MAX_COMMENTARY_KEPT = 60;
const MAX_RECONNECT_DELAY_MS = 10_000;
// A tab nobody has looked at for a minute closes its live connection: the feed it receives counts
// against the server's monthly outbound bandwidth, and every connection counts as a viewer for the
// AI commentary budget. Coming back reconnects with the last seq, so the replay fills the gap.
const BACKGROUND_PAUSE_MS = 60_000;
// With two servers to choose from, a connection that has not opened by now moves on to the other one.
const CONNECT_TIMEOUT_MS = 6000;

const initialState = {
  phase: 'loading', // 'loading' | 'ready' | 'error'
  error: null,
  match: null,
  scoreboard: null, // full scorecard from the API (refreshed when an innings ends)
  balls: [], // oldest → newest
  connection: 'connecting', // 'connecting' | 'live' | 'reconnecting' | 'offline' | 'paused' (tab in the background)
  watching: null,
  catchUp: null, // { count, lastSeq, id } after a reconnect replay: how many balls were missed, up to which seq
  liveSince: null, // seq of the last replayed ball; balls after it arrived live (used for animations)
  leaderboardUpdate: null, // the latest { type: 'leaderboard', … } message, pushed after an over is scored
  chatLive: [], // chat messages received over the WebSocket, oldest first (history comes from useChat)
  inningsSummary: null, // the latest summary pushed when an innings ended (stored ones come from useSummaries)
  reactions: null, // the latest second of fans' reactions: { counts: { fire: n, … }, id }
  // Commentary that arrived after its ball: ball seq → { text, source } ('ai' or 'template').
  // A line can even arrive before its ball during a replay, so it is kept by seq, not in the ball.
  commentary: {},
  // When the match was loaded from this device's saved copy (no connection): the time it was saved.
  // Cleared once the live connection has caught up.
  savedAt: null,
};

function reducer(state, action) {
  switch (action.type) {
    case 'LOADED':
      return {
        ...state,
        phase: 'ready',
        error: null,
        match: action.match,
        scoreboard: action.scoreboard,
        balls: action.balls,
        savedAt: action.savedAt,
      };
    case 'LOADING':
      return { ...state, phase: 'loading', error: null };
    case 'LOAD_FAILED':
      return { ...state, phase: 'error', error: action.error };
    case 'SCOREBOARD':
      return { ...state, scoreboard: action.scoreboard };
    case 'BALL': {
      const last = state.balls.at(-1);
      if (last && action.ball.seq <= last.seq) return state; // already have it
      return { ...state, balls: [...state.balls, action.ball].slice(-MAX_BALLS_KEPT) };
    }
    case 'REPLAY_COMPLETE':
      return {
        ...state,
        connection: 'live',
        savedAt: null,
        liveSince: action.lastSeq,
        catchUp: action.isReconnect && action.replayed > 0 ? { count: action.replayed, lastSeq: action.lastSeq, id: Date.now() } : state.catchUp,
      };
    case 'CONNECTION':
      return { ...state, connection: action.status };
    case 'PRESENCE':
      return { ...state, watching: action.watching };
    case 'CHAT':
      if (state.chatLive.some((message) => message.id === action.message.id)) return state;
      return { ...state, chatLive: [...state.chatLive, action.message].slice(-MAX_CHAT_KEPT) };
    case 'COMMENTARY': {
      const known = state.commentary[action.ballSeq];
      if (known?.text === action.text) return state;
      if (known?.source === 'ai' && action.source !== 'ai') return state; // an AI line is never replaced
      // Integer keys keep ascending order, so slicing keeps the newest balls' lines.
      const entries = Object.entries({ ...state.commentary, [action.ballSeq]: { text: action.text, source: action.source } });
      return { ...state, commentary: Object.fromEntries(entries.slice(-MAX_COMMENTARY_KEPT)) };
    }
    case 'LEADERBOARD':
      return { ...state, leaderboardUpdate: { ...action.message, id: Date.now() } };
    case 'INNINGS_SUMMARY':
      return { ...state, inningsSummary: action.summary };
    case 'REACTIONS':
      return { ...state, reactions: { counts: action.counts, id: (state.reactions?.id ?? 0) + 1 } };
    default:
      return state;
  }
}

// Everything the live match screen needs: the scoreboard, recent balls and a WebSocket that
// reconnects by itself and always asks for the balls it missed (since = last seq it has).
export function useLiveMatch(matchId) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const lastSeqRef = useRef(0);
  const lastBallRef = useRef(null); // { game, innings } of the newest ball, to spot a new innings/game
  const loadedFromSavedCopy = useRef(false);
  const [loadAttempt, bumpLoadAttempt] = useReducer((count) => count + 1, 0);

  const retryLoad = useCallback(() => {
    dispatch({ type: 'LOADING' });
    bumpLoadAttempt();
  }, []);

  const refreshScoreboard = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/matches/${matchId}`);
      if (savedAt(data)) return; // an older saved copy must never replace what the screen already has
      dispatch({ type: 'SCOREBOARD', scoreboard: data.scoreboard });
    } catch {
      // The live view keeps working from the ball snapshots; the scorecard refreshes next time.
    }
  }, [matchId]);

  // 1. Initial load over HTTP: match details, full scoreboard and the latest balls.
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/api/matches/${matchId}`, { signal: controller.signal })
      .then((data) => {
        const newest = data.recentBalls.at(-1);
        lastSeqRef.current = newest?.seq ?? 0;
        lastBallRef.current = newest ? { game: newest.game, innings: newest.innings } : null;
        loadedFromSavedCopy.current = savedAt(data) !== null;
        dispatch({ type: 'LOADED', match: data.match, scoreboard: data.scoreboard, balls: data.recentBalls, savedAt: savedAt(data) });
      })
      .catch((error) => {
        if (error.name !== 'AbortError') dispatch({ type: 'LOAD_FAILED', error });
      });
    return () => controller.abort();
  }, [matchId, loadAttempt]);

  const isReady = state.phase === 'ready';
  const oversPerInnings = state.match?.oversPerInnings;

  // 2. Live updates over WebSocket, from the last ball we have.
  useEffect(() => {
    if (!isReady) return undefined;

    let socket = null;
    let retryTimer = null;
    let attempt = 0;
    // Fans spread over the servers at random; every failed or dropped connection tries the next one.
    // Any server can replay any fan's missed balls, so changing server never loses one.
    let server = Math.floor(Math.random() * SOCKET_SERVERS.length);
    let connectTimer = null;
    let stopped = false;
    let hasBeenLive = false;
    let paused = false; // closed on purpose because the tab is in the background
    let backgroundTimer = null;

    function connect() {
      if (stopped) return;
      clearTimeout(retryTimer);
      paused = false;
      dispatch({ type: 'CONNECTION', status: hasBeenLive ? 'reconnecting' : 'connecting' });
      const current = new WebSocket(matchSocketUrl(matchId, lastSeqRef.current, server));
      socket = current;
      clearTimeout(connectTimer);
      if (SOCKET_SERVERS.length > 1) {
        connectTimer = setTimeout(() => {
          if (current.readyState === WebSocket.CONNECTING) current.close(); // onclose then tries the next server
        }, CONNECT_TIMEOUT_MS);
      }

      current.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.type === 'ball') {
          if (message.seq <= lastSeqRef.current) return; // never apply a ball twice
          lastSeqRef.current = message.seq;
          dispatch({ type: 'BALL', ball: message });
          // Refresh the full scorecard when an innings ends or a new innings/game has started.
          const previous = lastBallRef.current;
          const changed = previous && (previous.game !== message.game || previous.innings !== message.innings);
          lastBallRef.current = { game: message.game, innings: message.innings };
          if (changed || endsInnings(message, oversPerInnings)) refreshScoreboard();
        } else if (message.type === 'replay_complete') {
          attempt = 0;
          // Opened from the saved copy: the replay brought the balls up to date; fetch the full scorecard
          // too, and tell the fan how much it caught up on, as after any reconnect.
          const fromSavedCopy = loadedFromSavedCopy.current;
          if (fromSavedCopy) {
            loadedFromSavedCopy.current = false;
            refreshScoreboard();
          }
          dispatch({ type: 'REPLAY_COMPLETE', replayed: message.replayed, lastSeq: message.lastSeq, isReconnect: hasBeenLive || fromSavedCopy });
          hasBeenLive = true;
        } else if (message.type === 'presence') {
          dispatch({ type: 'PRESENCE', watching: message.watching });
        } else if (message.type === 'leaderboard') {
          dispatch({ type: 'LEADERBOARD', message });
        } else if (message.type === 'chat') {
          dispatch({ type: 'CHAT', message: message.message });
        } else if (message.type === 'innings_summary') {
          dispatch({ type: 'INNINGS_SUMMARY', summary: message.summary });
        } else if (message.type === 'reactions') {
          dispatch({ type: 'REACTIONS', counts: message.counts });
        } else if (message.type === 'commentary') {
          dispatch({ type: 'COMMENTARY', ballSeq: message.ballSeq, text: message.text, source: message.source ?? 'ai' });
        }
      };

      current.onclose = () => {
        // Ignore a socket that was replaced, or closed because the tab went to the background.
        if (stopped || paused || socket !== current) return;
        if (!navigator.onLine) {
          dispatch({ type: 'CONNECTION', status: 'offline' }); // the 'online' event reconnects
          return;
        }
        dispatch({ type: 'CONNECTION', status: 'reconnecting' });
        // 1 s, 2 s, 4 s… up to 10 s. The random part spreads out thousands of fans who all
        // lost the connection at the same moment, so they do not all hit the server at once.
        const delay = Math.min(MAX_RECONNECT_DELAY_MS, 1000 * 2 ** attempt) * (0.5 + Math.random() / 2);
        attempt += 1;
        server = (server + 1) % SOCKET_SERVERS.length;
        retryTimer = setTimeout(connect, delay);
      };
    }

    const isClosed = () => !socket || socket.readyState === WebSocket.CLOSED;
    const handleOnline = () => {
      if (isClosed() && !paused) connect();
    };
    const handleOffline = () => {
      dispatch({ type: 'CONNECTION', status: 'offline' });
      socket?.close();
    };
    function pause() {
      if (stopped || document.visibilityState !== 'hidden') return;
      paused = true;
      clearTimeout(retryTimer);
      dispatch({ type: 'CONNECTION', status: 'paused' });
      socket?.close();
    }
    const startBackgroundTimer = () => {
      clearTimeout(backgroundTimer);
      backgroundTimer = setTimeout(pause, BACKGROUND_PAUSE_MS);
    };
    // Back in front: reconnect at once if the connection was paused, or if the phone suspended the
    // tab and the socket died meanwhile.
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        startBackgroundTimer();
        return;
      }
      clearTimeout(backgroundTimer);
      if (paused || isClosed()) connect();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    connect();
    if (document.visibilityState === 'hidden') startBackgroundTimer(); // opened in a background tab

    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(backgroundTimer);
      clearTimeout(connectTimer);
      socket?.close();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isReady, matchId, oversPerInnings, refreshScoreboard]);

  return { ...state, refreshScoreboard, retryLoad };
}
