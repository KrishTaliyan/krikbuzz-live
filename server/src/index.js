import http from 'node:http';
import { assertRequiredConfig, config } from './config/env.js';
import { connectDatabase, disconnectDatabase, ensureIndexes, logDatabaseEvents } from './config/database.js';
import { createApp } from './app.js';
import { Commentator } from './services/commentary.service.js';
import { ensureDemoUsers } from './services/demoUsers.service.js';
import { InningsSummarizer } from './services/inningsSummary.service.js';
import { LlmClient } from './services/llmClient.js';
import { connectRedis, MatchRelay } from './services/matchRelay.js';
import { PredictionScorer } from './services/predictionScorer.js';
import { findStalledSimulators, isDatabaseConnected, STUCK_AFTER_MS } from './services/status.service.js';
import { DEMO_MATCH } from './simulator/demoMatch.js';
import { MatchSimulator } from './simulator/matchSimulator.js';
import { MatchHub } from './websocket/matchHub.js';

async function start() {
  assertRequiredConfig();

  await connectDatabase(config.mongodbUri);
  logDatabaseEvents();
  // The imports at the top of this file load every route, service and therefore every
  // Mongoose model, so ensureIndexes() sees all of them.
  await ensureIndexes();
  console.log('[db] connected to MongoDB, indexes ready');

  if (config.demoAccounts.length > 0) {
    await ensureDemoUsers(config.demoAccounts);
    console.log(`[auth] demo accounts ready: ${config.demoAccounts.map((a) => a.email).join(', ')}`);
  }

  // The demo match: restored from the database, then one ball every interval, forever.
  const simulators = new Map();
  if (config.simulatorEnabled) {
    const demoSimulator = new MatchSimulator({ match: DEMO_MATCH, intervalMs: config.simulatorIntervalMs });
    await demoSimulator.init();
    simulators.set(DEMO_MATCH.id, demoSimulator);
  }

  // Everything that reacts to a ball (scoring, AI commentary, summaries, wicket alerts) runs on the
  // instance that bowls it. An extra instance (SIMULATOR_ENABLED=false) serves the API and its fans.
  const bowlsHere = simulators.size > 0;

  // Scores predictions after each over. Started before the simulator, so no over is missed;
  // the first run settles any over that finished while the server was down.
  const predictionScorer = new PredictionScorer();
  predictionScorer.start();
  if (bowlsHere) predictionScorer.scoreSoon(DEMO_MATCH.id);

  // One AI client for moderation, Ask and commentary.
  const llm = new LlmClient(config.ai);
  const app = createApp({ simulators, llm });
  console.log(
    llm.configured
      ? `[ai] ${new URL(config.ai.baseUrl).host}, model ${config.ai.model}`
      : '[ai] AI_API_KEY or AI_MODEL not set: chat messages are held, Ask is unavailable and commentary uses template lines',
  );
  // We create the HTTP server ourselves (instead of app.listen) so the WebSocket
  // hub can share the same port: ws://<host>/ws upgrades on this server.
  const server = http.createServer(app);
  const hub = new MatchHub();
  hub.attach(server);
  app.locals.hub = hub;

  // AI commentary for each ball, written in the background while fans are watching.
  const commentator = new Commentator({
    llm,
    viewerCount: (matchId) => hub.audience(matchId),
    perMinute: config.ai.commentaryPerMinute,
    perDay: config.ai.commentaryPerDay,
  });
  // A headline and three highlights when an innings ends, also in the background.
  const summarizer = new InningsSummarizer({
    llm,
    viewerCount: (matchId) => hub.audience(matchId),
    perDay: config.ai.summaryPerDay,
  });
  if (bowlsHere) {
    commentator.start();
    summarizer.start([...simulators.keys()]);
    app.locals.commentator = commentator;
    app.locals.summarizer = summarizer;
  }

  // Several instances: share match events through Redis (G1). Without REDIS_URL nothing changes.
  let relay = null;
  if (config.redisUrl) {
    relay = new MatchRelay({ ...connectRedis(config.redisUrl), matchIds: [DEMO_MATCH.id] });
    await relay.start();
    app.locals.relay = relay;
  } else if (!bowlsHere) {
    console.warn('[relay] SIMULATOR_ENABLED=false without REDIS_URL: fans on this instance get no live balls');
  }

  // Wicket alerts, sent in the background after each wicket is stored.
  app.locals.alerts.start();
  console.log(app.locals.alerts.enabled ? '[alerts] wicket alerts on' : '[alerts] VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY not set: wicket alerts are off');

  server.listen(config.port, () => {
    console.log(`[http] Krikbuzz Live API listening on port ${config.port}`);
    for (const simulator of simulators.values()) {
      simulator.start();
      console.log(
        `[simulator] ${simulator.match.id}: game ${simulator.scoreboard.game}, last seq ${simulator.lastSeq}, ` +
          `one ball every ${simulator.intervalMs} ms`,
      );
    }
  });

  // Last line of defence for running unattended: if the database is reachable but the match has
  // not moved for 2 minutes, something is stuck. Exit so the host restarts the server; the
  // simulator then resumes from MongoDB and fans reconnect and replay what they missed.
  const watchdog = setInterval(() => {
    if (!isDatabaseConnected()) return; // a database outage is waited out, not "fixed" by restarting
    const stalled = findStalledSimulators(simulators, { limitMs: STUCK_AFTER_MS });
    if (stalled.length === 0) return;
    console.error(`[watchdog] ${stalled.map((s) => s.match.id).join(', ')} stuck for over 2 minutes, restarting`);
    process.exit(1);
  }, 30_000);
  watchdog.unref();

  // Chat messages the AI could not check yet are checked again every 15 s (see chat.service.js).
  const chatRetry = setInterval(() => {
    app.locals.chat.retryHeld().catch((error) => console.error('[chat] retrying held messages failed:', error.message));
  }, 15_000);
  chatRetry.unref();

  async function shutdown(signal) {
    clearInterval(watchdog);
    clearInterval(chatRetry);
    console.log(`[server] ${signal} received, shutting down`);
    await Promise.all([...simulators.values()].map((simulator) => simulator.stop()));
    await predictionScorer.stop();
    await commentator.stop();
    await summarizer.stop();
    await app.locals.alerts.stop();
    await relay?.stop();
    hub.close();
    server.close();
    await disconnectDatabase();
    process.exit(0);
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  console.error('[server] failed to start:', error.message);
  process.exit(1);
});
