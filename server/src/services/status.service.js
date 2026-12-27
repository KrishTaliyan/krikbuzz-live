import mongoose from 'mongoose';

// A ball is due every 2.5 s, so 15 s without one means at least five missed deliveries.
export const BEHIND_AFTER_MS = 15_000;
// With the database reachable, two minutes without progress means the match loop is stuck,
// not just waiting out a short database outage. The server then restarts itself (see index.js).
export const STUCK_AFTER_MS = 120_000;

export function isDatabaseConnected() {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}

// Simulators that are running and have made no progress for longer than limitMs.
export function findStalledSimulators(simulators, { now = Date.now(), limitMs }) {
  return [...simulators.values()].filter((simulator) => simulator.running && simulator.msSinceProgress(now) > limitMs);
}

// Deeper than /api/health (which must stay exactly { status: 'ok' } for the contract): checks the
// database connection and that every live match is still bowling. Used by the uptime monitor, so
// a stalled match raises an alert even while the server itself is responding.
// AI health is reported but never makes the status "degraded": the app keeps working without the
// AI (chat holds messages, Ask says it is unavailable, commentary uses template lines).
export function describeAi({ llm, commentator, summarizer, ask }) {
  if (!llm) return null;
  return {
    configured: llm.configured,
    available: llm.isAvailable(),
    lastFailure: llm.lastFailure,
    commentary: commentator ? commentator.status() : null,
    summaries: summarizer ? summarizer.status() : null,
    ask: ask ? { ...ask.counts } : null,
  };
}

export function getServiceStatus({ simulators, hub, databaseConnected, ai = null, alerts = null, relay = null, now = Date.now() }) {
  const problems = [];
  if (!databaseConnected) problems.push('database disconnected');

  const behind = new Set(findStalledSimulators(simulators, { now, limitMs: BEHIND_AFTER_MS }));
  const matches = [...simulators.values()].map((simulator) => {
    if (behind.has(simulator)) problems.push(`match ${simulator.match.id} has stopped bowling`);
    return {
      id: simulator.match.id,
      running: simulator.running,
      lastSeq: simulator.lastSeq,
      secondsSinceLastBall: simulator.lastBallAt === null ? null : Math.round((now - simulator.lastBallAt) / 1000),
      fansConnected: hub ? hub.connectionCount(simulator.match.id) : null,
    };
  });

  // An instance that does not bowl gets its balls through the relay: no balls is a problem there too.
  if (relay && simulators.size === 0) {
    for (const matchId of relay.silentMatches(BEHIND_AFTER_MS)) problems.push(`no balls arriving for match ${matchId}`);
  }

  return {
    healthy: problems.length === 0,
    body: {
      status: problems.length === 0 ? 'ok' : 'degraded',
      problems,
      database: databaseConnected ? 'connected' : 'disconnected',
      uptimeSeconds: Math.round(process.uptime()),
      matches,
      ai,
      alerts,
      relay: relay?.status() ?? null, // null with a single instance
    },
  };
}
