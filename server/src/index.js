import http from 'node:http';
import { assertRequiredConfig, config } from './config/env.js';
import { connectDatabase, disconnectDatabase, ensureIndexes } from './config/database.js';
import { createApp } from './app.js';
import { ensureDemoUsers } from './services/demoUsers.service.js';
import { DEMO_MATCH } from './simulator/demoMatch.js';
import { MatchSimulator } from './simulator/matchSimulator.js';
import { MatchHub } from './websocket/matchHub.js';

async function start() {
  assertRequiredConfig();

  await connectDatabase(config.mongodbUri);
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

  const app = createApp({ simulators });
  // We create the HTTP server ourselves (instead of app.listen) so the WebSocket
  // hub can share the same port: ws://<host>/ws upgrades on this server.
  const server = http.createServer(app);
  const hub = new MatchHub();
  hub.attach(server);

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

  async function shutdown(signal) {
    console.log(`[server] ${signal} received, shutting down`);
    await Promise.all([...simulators.values()].map((simulator) => simulator.stop()));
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
