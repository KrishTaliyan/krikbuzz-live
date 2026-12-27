import { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../services/api.js';

// A game has at most ~520 deliveries (2 × 120 legal balls plus extras): reading back this far
// from the newest ball always reaches the game's first ball.
const MAX_DELIVERIES_PER_GAME = 600;

// Every ball of the current game: read once from the existing replay endpoint
// (GET /api/matches/:id/balls?since=), then kept up to date from the live balls the page already has.
// If the read fails (offline), the live balls alone are used.
export function useGameBalls(matchId, latestBall, liveBalls) {
  const game = latestBall?.game ?? null;
  const latestSeqRef = useRef(latestBall?.seq ?? 0);
  latestSeqRef.current = latestBall?.seq ?? 0;
  const [loaded, setLoaded] = useState({ game: null, balls: [] });

  useEffect(() => {
    if (game === null) return undefined;
    const controller = new AbortController();
    const since = Math.max(0, latestSeqRef.current - MAX_DELIVERIES_PER_GAME);
    apiRequest(`/api/matches/${matchId}/balls?since=${since}`, { signal: controller.signal })
      .then((data) => setLoaded({ game, balls: data.balls.filter((ball) => ball.game === game) }))
      .catch(() => {}); // offline or aborted: the live balls are still shown
    return () => controller.abort();
  }, [matchId, game]);

  return useMemo(() => {
    const bySeq = new Map();
    for (const ball of loaded.game === game ? loaded.balls : []) bySeq.set(ball.seq, ball);
    for (const ball of liveBalls) if (ball.game === game) bySeq.set(ball.seq, ball);
    return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  }, [loaded, liveBalls, game]);
}
