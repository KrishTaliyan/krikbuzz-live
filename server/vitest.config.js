import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Tests never read server/.env: they get their own fixed values here,
    // and each test file starts its own throwaway in-memory MongoDB.
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-only-secret-not-used-anywhere-else',
      JWT_EXPIRES_IN: '1h',
    },
    testTimeout: 20_000,
    // The first run downloads a MongoDB binary for mongodb-memory-server, which can be slow.
    hookTimeout: 120_000,
  },
});
