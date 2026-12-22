import http from 'node:http';
import { assertRequiredConfig, config } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { createApp } from './app.js';

async function start() {
  assertRequiredConfig();

  await connectDatabase(config.mongodbUri);
  console.log('[db] connected to MongoDB');

  const app = createApp();
  // We create the HTTP server ourselves (instead of app.listen) so the WebSocket
  // server can later share the same port by attaching to this server.
  const server = http.createServer(app);

  server.listen(config.port, () => {
    console.log(`[http] Krikbuzz Live API listening on port ${config.port}`);
  });

  async function shutdown(signal) {
    console.log(`[server] ${signal} received, shutting down`);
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
