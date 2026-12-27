import { useEffect, useState } from 'react';
import { apiRequest } from '../services/api.js';

const keyOf = (summary) => `${summary.game}-${summary.innings}`;

// The innings summaries: the stored ones over HTTP (again after a reconnect, in case one was
// missed), new ones over the WebSocket (`latest` from useLiveMatch). Newest first. An AI summary
// takes the place of our own for the same innings, never the reverse.
export function useSummaries(matchId, { latest, connection }) {
  const [summaries, setSummaries] = useState([]);

  const merge = (incoming) =>
    setSummaries((current) => {
      const byInnings = new Map(current.map((summary) => [keyOf(summary), summary]));
      for (const summary of incoming) {
        if (byInnings.get(keyOf(summary))?.source === 'ai' && summary.source !== 'ai') continue;
        byInnings.set(keyOf(summary), summary);
      }
      return [...byInnings.values()].sort((a, b) => b.game - a.game || b.innings - a.innings).slice(0, 2);
    });

  useEffect(() => {
    if (connection !== 'live') return undefined;
    const controller = new AbortController();
    apiRequest(`/api/matches/${matchId}/summaries`, { signal: controller.signal })
      .then((data) => merge(data.summaries))
      .catch(() => {}); // an extra: without it the page simply has no summary card
    return () => controller.abort();
  }, [matchId, connection]);

  useEffect(() => {
    if (latest) merge([latest]);
  }, [latest]);

  return summaries;
}
