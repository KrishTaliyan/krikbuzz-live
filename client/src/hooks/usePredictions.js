import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../services/api.js';
import { useAuth } from './useAuth.js';

const LEADERBOARD_SIZE = 10;
const REFRESH_SPREAD_MS = 2000;

// What to celebrate between two loads of the fan's predictions: picks that were pending and are
// now scored with points, badges newly earned, a new level. Null when there is nothing new.
function findCelebration(before, after) {
  const wasPending = new Set(before.predictions.filter((p) => p.status === 'pending').map((p) => p.id));
  const wins = after.predictions.filter((p) => p.status === 'scored' && p.points > 0 && wasPending.has(p.id));
  const earnedBefore = new Set((before.record?.badges ?? []).filter((b) => b.earned).map((b) => b.id));
  const newBadges = before.record ? (after.record?.badges ?? []).filter((b) => b.earned && !earnedBefore.has(b.id)) : [];
  const levelUp = before.record && after.record && after.record.level.id !== before.record.level.id ? after.record.level : null;
  if (wins.length === 0 && newBadges.length === 0 && !levelUp) return null;
  return { key: Date.now(), points: wins.reduce((sum, p) => sum + p.points, 0), wins, newBadges, levelUp };
}

// The fan's predictions and the leaderboard for one match.
// Points are never worked out here: they come from the server, which scores every prediction
// from the stored balls. `leaderboardUpdate` is the message the server pushes over the
// WebSocket after each scored over; `connection` is the live connection status.
export function usePredictions(matchId, { leaderboardUpdate, connection }) {
  const { token } = useAuth();
  const [board, setBoard] = useState({ status: 'loading', data: null, error: null });
  const [mine, setMine] = useState({ status: token ? 'loading' : 'idle', predictions: [], record: null });
  const [celebration, setCelebration] = useState(null);
  // The last predictions and record loaded from the server, to spot what changed.
  const lastLoaded = useRef(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const loadBoard = useCallback(
    async (signal) => {
      try {
        const data = await apiRequest(`/api/matches/${matchId}/leaderboard?limit=${LEADERBOARD_SIZE}`, { token, signal });
        setBoard({ status: 'ready', data, error: null });
      } catch (error) {
        if (error.name === 'AbortError') return;
        // Keep showing the last leaderboard we had; only show an error if there is nothing to show.
        setBoard((current) => (current.data ? current : { status: 'error', data: null, error }));
      }
    },
    [matchId, token],
  );

  const loadMine = useCallback(
    async (signal) => {
      if (!token) {
        lastLoaded.current = null;
        setMine({ status: 'idle', predictions: [], record: null });
        return;
      }
      try {
        const data = await apiRequest(`/api/matches/${matchId}/predictions`, { token, signal });
        const before = lastLoaded.current;
        lastLoaded.current = { predictions: data.predictions, record: data.record ?? null };
        const news = before ? findCelebration(before, lastLoaded.current) : null;
        if (news) setCelebration(news);
        setMine({ status: 'ready', predictions: data.predictions, record: data.record ?? null });
      } catch (error) {
        if (error.name === 'AbortError') return;
        setMine((current) => ({ ...current, status: current.predictions.length > 0 ? 'ready' : 'error' }));
      }
    },
    [matchId, token],
  );

  // First load, and again whenever the fan logs in or out.
  useEffect(() => {
    lastLoaded.current = null; // the first load never celebrates old results
    const controller = new AbortController();
    loadBoard(controller.signal);
    loadMine(controller.signal);
    return () => controller.abort();
  }, [loadBoard, loadMine]);

  // An over was scored: show the pushed top 10 at once, then fetch this fan's own points and
  // rank. The random delay stops every fan's browser from asking at the very same moment.
  useEffect(() => {
    if (!leaderboardUpdate) return undefined;
    setBoard((current) => ({
      status: 'ready',
      error: null,
      data: {
        matchId,
        me: current.data?.me ?? null,
        players: leaderboardUpdate.players,
        leaderboard: leaderboardUpdate.leaderboard,
      },
    }));
    if (!token) return undefined;
    const timer = setTimeout(() => {
      loadBoard();
      loadMine();
    }, Math.random() * REFRESH_SPREAD_MS);
    return () => clearTimeout(timer);
  }, [leaderboardUpdate, matchId, token, loadBoard, loadMine]);

  // Back online after a disconnect: leaderboard pushes sent meanwhile were missed, so reload.
  const previousConnection = useRef(connection);
  useEffect(() => {
    const wasDown = previousConnection.current !== 'live' && previousConnection.current !== 'connecting';
    previousConnection.current = connection;
    if (connection === 'live' && wasDown) {
      loadBoard();
      loadMine();
    }
  }, [connection, loadBoard, loadMine]);

  // `pick`: { bucket } for the runs pick, { market: 'wicket', call } for the wicket pick.
  const submit = useCallback(
    async (target, pick) => {
      setSubmitting(true);
      setSubmitError(null);
      try {
        const { prediction } = await apiRequest(`/api/matches/${matchId}/predictions`, {
          method: 'POST',
          token,
          body: { innings: target.innings, over: target.over, ...pick },
        });
        setMine((current) => ({ ...current, status: 'ready', predictions: [prediction, ...current.predictions] }));
        if (lastLoaded.current) {
          lastLoaded.current = { ...lastLoaded.current, predictions: [prediction, ...lastLoaded.current.predictions] };
        }
      } catch (error) {
        setSubmitError(error);
        if (error.status === 409) loadMine(); // e.g. already predicted from another tab: show that pick
      } finally {
        setSubmitting(false);
      }
    },
    [matchId, token, loadMine],
  );

  const clearSubmitError = useCallback(() => setSubmitError(null), []);
  const dismissCelebration = useCallback(() => setCelebration(null), []);

  return {
    board,
    predictions: mine.predictions,
    predictionsStatus: mine.status,
    record: mine.record,
    celebration,
    dismissCelebration,
    submit,
    submitting,
    submitError,
    clearSubmitError,
    retryBoard: () => loadBoard(),
  };
}
