import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../services/api.js';
import { useAuth } from './useAuth.js';

const MAX_SHOWN = 100;

// Match chat: history over HTTP, new messages over the WebSocket (`chatLive` from useLiveMatch),
// merged by id so a message is never shown twice. Every rule (login, rate limit, moderation) is
// enforced by the server; this hook only reports what the server answered.
export function useChat(matchId, { chatLive, connection }) {
  const { token } = useAuth();
  const [history, setHistory] = useState({ status: 'loading', messages: [], error: null });
  const [sent, setSent] = useState([]); // own messages, shown at once (the WebSocket echo is deduped)
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState(null); // { kind: 'held' | 'error', text, retryAt? }

  const loadHistory = useCallback(
    async (signal) => {
      try {
        const data = await apiRequest(`/api/matches/${matchId}/chat?limit=${MAX_SHOWN}`, { signal });
        setHistory({ status: 'ready', messages: data.messages, error: null });
      } catch (error) {
        if (error.name === 'AbortError') return;
        setHistory((current) => (current.status === 'ready' ? current : { status: 'error', messages: [], error }));
      }
    },
    [matchId],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadHistory(controller.signal);
    return () => controller.abort();
  }, [loadHistory]);

  // Back online after a disconnect: messages sent meanwhile were missed, so reload the history.
  const previousConnection = useRef(connection);
  useEffect(() => {
    const wasDown = previousConnection.current !== 'live' && previousConnection.current !== 'connecting';
    previousConnection.current = connection;
    if (connection === 'live' && wasDown) loadHistory();
  }, [connection, loadHistory]);

  const messages = useMemo(() => {
    const byId = new Map();
    for (const message of [...history.messages, ...chatLive, ...sent]) byId.set(message.id, message);
    return [...byId.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).slice(-MAX_SHOWN);
  }, [history.messages, chatLive, sent]);

  // Returns true when the text was accepted (published or held), so the input can be cleared.
  const send = useCallback(
    async (text) => {
      setSending(true);
      setFeedback(null);
      try {
        const data = await apiRequest(`/api/matches/${matchId}/chat`, { method: 'POST', token, body: { text } });
        if (data.status === 'visible') setSent((current) => [...current, data.message].slice(-MAX_SHOWN));
        else setFeedback({ kind: 'held', text: 'Moderation is busy right now. Your message will appear once it has been checked.' });
        return true;
      } catch (error) {
        if (error.status === 429) {
          const seconds = error.body?.retryAfterSeconds ?? 10;
          setFeedback({ kind: 'error', text: 'Slow down: 5 messages every 10 seconds.', retryAt: Date.now() + seconds * 1000 });
        } else if (error.status === 422) {
          setFeedback({ kind: 'error', text: `Not posted. ${error.details?.[0]?.message ?? error.message}` });
        } else {
          setFeedback({ kind: 'error', text: error.message });
        }
        return false;
      } finally {
        setSending(false);
      }
    },
    [matchId, token],
  );

  return { status: history.status, error: history.error, messages, send, sending, feedback, retry: () => loadHistory() };
}
