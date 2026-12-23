import { EventEmitter } from 'node:events';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { findStalledSimulators, getServiceStatus, STUCK_AFTER_MS } from '../src/services/status.service.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';
import { createSeededRandom } from './helpers/seededRandom.js';

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

async function createRunningSimulator() {
  const simulator = new MatchSimulator({ match: DEMO_MATCH, random: createSeededRandom(1), events: new EventEmitter() });
  await simulator.init();
  await simulator.simulateNextBall();
  // Marked as running without starting the timer, so each test controls time itself.
  simulator.running = true;
  simulator.startedAt = simulator.lastBallAt;
  return simulator;
}

describe('GET /api/status', () => {
  it('reports ok with the match progress and audience while the match is bowling', async () => {
    const simulator = await createRunningSimulator();
    const fakeHub = { connectionCount: (matchId) => (matchId === 'demo' ? 3 : 0) };
    const app = createApp({ simulators: new Map([['demo', simulator]]), hub: fakeHub });

    const response = await request(app).get('/api/status');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({
      status: 'ok',
      problems: [],
      database: 'connected',
      matches: [{ id: 'demo', running: true, lastSeq: 1, fansConnected: 3 }],
    });
    expect(response.body.matches[0].secondsSinceLastBall).toBeLessThan(5);
  });

  it('returns 503 when a running match has stopped bowling, so the uptime monitor raises an alert', async () => {
    const simulator = await createRunningSimulator();
    simulator.lastBallAt -= 20_000;
    simulator.startedAt -= 20_000;
    const app = createApp({ simulators: new Map([['demo', simulator]]) });

    const response = await request(app).get('/api/status');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('degraded');
    expect(response.body.problems).toEqual(['match demo has stopped bowling']);
  });

  it('keeps /api/health exactly as the contract requires, whatever the status', async () => {
    const simulator = await createRunningSimulator();
    simulator.lastBallAt -= 20_000;
    simulator.startedAt -= 20_000;
    const app = createApp({ simulators: new Map([['demo', simulator]]) });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });
});

describe('getServiceStatus', () => {
  it('reports a disconnected database as a problem', () => {
    const { healthy, body } = getServiceStatus({ simulators: new Map(), hub: null, databaseConnected: false });

    expect(healthy).toBe(false);
    expect(body.problems).toEqual(['database disconnected']);
  });
});

describe('findStalledSimulators (used by the restart watchdog)', () => {
  it('flags only running simulators that made no progress within the limit', async () => {
    const simulator = await createRunningSimulator();
    const now = simulator.lastBallAt;
    const simulators = new Map([['demo', simulator]]);

    expect(findStalledSimulators(simulators, { now: now + STUCK_AFTER_MS - 1, limitMs: STUCK_AFTER_MS })).toEqual([]);
    expect(findStalledSimulators(simulators, { now: now + STUCK_AFTER_MS + 1, limitMs: STUCK_AFTER_MS })).toEqual([simulator]);

    simulator.running = false; // a stopped simulator (e.g. during shutdown) is not "stuck"
    expect(findStalledSimulators(simulators, { now: now + STUCK_AFTER_MS + 1, limitMs: STUCK_AFTER_MS })).toEqual([]);
  });
});
