import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../services/api.js';
import { useAuth } from './useAuth.js';

const LEADERBOARD_SIZE = 10;
const REFRESH_SPREAD_MS = 2000;

// The fan's predictions and the leaderboard for one match.
// Points are never worked out here: they come from the server, which scores every prediction
// from the stored balls. `leaderboardUpdate` is the message the server pushes over the
// WebSocket after each scored over; `connection` is the live connection status.
export function usePredictions(matchId, { leaderboardUpdate, connection }) {
  const { token } = useAuth();
  const [board, setBoard] = useState({ status: 'loading', data: null, error: null });
  const [mine, setMine] = useState({ status: token ? 'loading' : 'idle', predictions: [] });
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
        setMine({ status: 'idle', predictions: [] });
        return;
      }
      try {
        const data = await apiRequest(`/api/matches/${matchId}/predictions`, { token, signal });
        setMine({ status: 'ready', predictions: data.predictions });
      } catch (error) {
        if (error.name === 'AbortError') return;
        setMine((current) => ({ ...current, status: current.predictions.length > 0 ? 'ready' : 'error' }));
      }
    },
    [matchId, token],
  );

  // First load, and again whenever the fan logs in or out.
  useEffect(() => {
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

  const submit = useCallback(
    async (target, bucket) => {
      setSubmitting(true);
      setSubmitError(null);
      try {
        const { prediction } = await apiRequest(`/api/matches/${matchId}/predictions`, {
          method: 'POST',
          token,
          body: { innings: target.innings, over: target.over, bucket },
        });
        setMine((current) => ({ status: 'ready', predictions: [prediction, ...current.predictions] }));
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

  return {
    board,
    predictions: mine.predictions,
    predictionsStatus: mine.status,
    submit,
    submitting,
    submitError,
    clearSubmitError,
    retryBoard: () => loadBoard(),
  };
}
