import { useCallback, useRef, useState } from 'react';
import { apiRequest } from '../services/api.js';
import { useAuth } from './useAuth.js';

const MAX_KEPT = 12;

// "Ask the match": sends a question and keeps the conversation (the last few answers), newest first.
// Works logged out too (the server gives logged-in fans their own quota).
// Each entry: { id, question, status: 'pending' | 'answered' | 'failed', answer, answerable,
// facts, asOf, error }.
export function useAsk(matchId) {
  const { token } = useAuth();
  const [entries, setEntries] = useState([]);
  const [pending, setPending] = useState(false);
  const [retryAt, setRetryAt] = useState(null);
  const nextId = useRef(1);

  const update = (id, changes) =>
    setEntries((current) => current.map((entry) => (entry.id === id ? { ...entry, ...changes } : entry)));

  // Returns the server's answer, or null if the question could not be answered.
  const ask = useCallback(
    async (question) => {
      const id = nextId.current;
      nextId.current += 1;
      setPending(true);
      setEntries((current) => [{ id, question, status: 'pending' }, ...current].slice(0, MAX_KEPT));
      try {
        const data = await apiRequest(`/api/matches/${matchId}/ask`, { method: 'POST', token, body: { question } });
        update(id, { status: 'answered', ...data });
        return data;
      } catch (error) {
        if (error.status === 429 || error.status === 503) {
          setRetryAt(Date.now() + (error.body?.retryAfterSeconds ?? 10) * 1000);
        }
        const message = error.status === 400 ? (error.details?.[0]?.message ?? error.message) : error.message;
        update(id, { status: 'failed', error: message });
        return null;
      } finally {
        setPending(false);
      }
    },
    [matchId, token],
  );

  return { entries, pending, retryAt, ask };
}
