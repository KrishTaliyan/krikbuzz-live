import { EventEmitter } from 'node:events';
import http from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';
import { connectRedis, MatchRelay } from '../src/services/matchRelay.js';
import { getServiceStatus } from '../src/services/status.service.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { MatchHub } from '../src/websocket/matchHub.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';
import { createSeededRandom } from './helpers/seededRandom.js';

// A stand-in for Redis pub/sub that a test can cut off. Like the real one, it keeps nothing: a
// message published while a subscriber is away is lost.
class FakeRedis {
  constructor() {
    this.subscribers = new Set();
    this.dropNext = 0; // lose this many messages on the way
    this.publisherDown = false;
  }
  client() {
    const client = new EventEmitter();
    client.status = 'ready';
    client.subscribe = async () => void this.subscribers.add(client);
    client.publish = async (channel, text) => {
      if (this.publisherDown) throw new Error('Connection is closed.');
      if (this.dropNext > 0) return void (this.dropNext -= 1);
      for (const subscriber of this.subscribers) setImmediate(() => subscriber.emit('message', channel, text));
    };
    client.disconnect = () => this.subscribers.delete(client);
    client.goAway = () => {
      this.subscribers.delete(client);
      client.emit('close');
    };
    client.comeBack = () => client.emit('ready');
    return client;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(check, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(10);
  }
  throw new Error('Timed out waiting for a condition');
}
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

let instances;
let fans;

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  instances = [];
  fans = [];
});
afterEach(async () => {
  for (const fan of fans) fan.ws.terminate();
  for (const { relay, hub, server } of instances) {
    await relay.stop();
    hub.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

// One server instance: its own event bus, hub, HTTP server and relay, sharing only MongoDB and Redis.
async function startInstance({ redis, bowls = false, relayOptions = {} }) {
  const events = new EventEmitter();
  const hub = new MatchHub({ events, presenceThrottleMs: 20 });
  const simulator = bowls ? new MatchSimulator({ match: DEMO_MATCH, random: createSeededRandom(5), events }) : null;
  await simulator?.init();
  const server = http.createServer(createApp({ simulators: new Map(simulator ? [['demo', simulator]] : []) }));
  hub.attach(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const connections = typeof redis === 'string' ? connectRedis(redis) : { publisher: redis.client(), subscriber: redis.client() };
  const relay = new MatchRelay({ ...connections, matchIds: ['demo'], events, checkEveryMs: 20, quietAfterMs: 100, ...relayOptions });
  await relay.start();
  await waitFor(() => relay.subscribed);
  const instance = { events, hub, simulator, server, relay, ...connections, port: server.address().port };
  instances.push(instance);
  return instance;
}

async function openFan(instance, since = 0) {
  const ws = new WebSocket(`ws://127.0.0.1:${instance.port}/ws?matchId=demo&since=${since}`);
  const fan = { ws, messages: [] };
  fan.seqs = () => fan.messages.filter((message) => message.type === 'ball').map((message) => message.seq);
  fan.last = (type) => fan.messages.filter((message) => message.type === type).at(-1);
  ws.on('message', (data) => fan.messages.push(JSON.parse(data)));
  fans.push(fan);
  await waitFor(() => fan.last('replay_complete'));
  return fan;
}

async function bowl({ simulator }, count) {
  for (let i = 0; i < count; i += 1) await simulator.simulateNextBall();
}

// The same behaviour is checked against the stand-in and, when REDIS_TEST_URL is set (in CI), a real Redis.
const targets = [['a stand-in Redis', () => new FakeRedis()]];
if (process.env.REDIS_TEST_URL) targets.push(['a real Redis', () => process.env.REDIS_TEST_URL]);

describe.each(targets)('two instances sharing match events through %s', (_name, createRedis) => {
  const start = async () => {
    const redis = createRedis();
    const relayOptions = { channel: `test-${Math.random()}` }; // never mixed up with another run
    const a = await startInstance({ redis, bowls: true, relayOptions });
    const b = await startInstance({ redis, relayOptions });
    return { redis, a, b };
  };

  it('gives fans of both instances every ball, in order and once', async () => {
    const { a, b } = await start();
    await bowl(a, 3);
    const onA = await openFan(a);
    const onB = await openFan(b);
    await bowl(a, 10);

    await waitFor(() => onA.seqs().includes(13) && onB.seqs().includes(13));
    expect(onA.seqs()).toEqual(range(1, 13));
    expect(onB.seqs()).toEqual(range(1, 13));
  });

  it('lets a fan drop off one instance and catch up on the other', async () => {
    const { a, b } = await start();
    const fan = await openFan(a);
    await bowl(a, 4);
    await waitFor(() => fan.seqs().includes(4));
    fan.ws.terminate();
    await bowl(a, 5);

    const returning = await openFan(b, 4);
    await bowl(a, 2);
    await waitFor(() => returning.seqs().includes(11));
    expect(returning.seqs()).toEqual(range(5, 11));
  });

  it('carries chat and other messages both ways, once each', async () => {
    const { a, b } = await start();
    const onA = await openFan(a);
    const onB = await openFan(b);
    a.events.emit('broadcast', { matchId: 'demo', message: { type: 'chat', message: { id: 'from-a' } } });
    b.events.emit('broadcast', { matchId: 'demo', message: { type: 'chat', message: { id: 'from-b' } } });

    const ids = (fan) => fan.messages.filter((m) => m.type === 'chat').map((m) => m.message.id).sort();
    await waitFor(() => ids(onA).length >= 2 && ids(onB).length >= 2);
    await sleep(50);
    expect(ids(onA)).toEqual(['from-a', 'from-b']);
    expect(ids(onB)).toEqual(['from-a', 'from-b']);
  });

  it('counts the fans of both instances in the audience', async () => {
    const { a, b } = await start();
    const onA = await openFan(a);
    const onB = await openFan(b);
    await openFan(b);

    await waitFor(() => onA.last('presence')?.watching === 3 && onB.last('presence')?.watching === 3);
    expect(a.hub.audience('demo')).toBe(3);
    expect(a.hub.connectionCount('demo')).toBe(1);
  });
});

describe('when Redis fails', () => {
  const start = async (relayOptions) => {
    const redis = new FakeRedis();
    const a = await startInstance({ redis, bowls: true });
    const b = await startInstance({ redis, relayOptions });
    return { redis, a, b };
  };

  it('fills a gap from MongoDB when a ball is lost on the way', async () => {
    const { redis, a, b } = await start({ quietAfterMs: 60_000 }); // only the gap itself can trigger it
    const onB = await openFan(b);
    await bowl(a, 2);
    await waitFor(() => onB.seqs().includes(2));
    redis.dropNext = 2;
    await bowl(a, 3);

    await waitFor(() => onB.seqs().includes(5));
    expect(onB.seqs()).toEqual(range(1, 5));
    expect(b.relay.status().ballsFromDatabase).toBeGreaterThanOrEqual(2);
  });

  it('keeps balls coming from MongoDB while disconnected, then returns to Redis', async () => {
    const { a, b } = await start();
    const onB = await openFan(b);
    b.subscriber.goAway();
    expect(b.relay.status().redis).toBe('disconnected');
    await bowl(a, 4);
    await waitFor(() => onB.seqs().includes(4));

    b.subscriber.comeBack();
    await waitFor(() => b.relay.subscribed);
    await bowl(a, 3);
    await waitFor(() => onB.seqs().includes(7));
    expect(onB.seqs()).toEqual(range(1, 7));
  });

  it('never slows down or loses a ball for fans of the bowling instance', async () => {
    const { redis, a, b } = await start();
    const onA = await openFan(a);
    const onB = await openFan(b);
    redis.publisherDown = true;
    await bowl(a, 5);

    await waitFor(() => onA.seqs().includes(5) && onB.seqs().includes(5));
    expect(onA.seqs()).toEqual(range(1, 5));
    expect(onB.seqs()).toEqual(range(1, 5));
    await waitFor(() => a.relay.status().publishFailed >= 5);
  });

  it('ignores messages it cannot read', async () => {
    const { b } = await start();
    b.subscriber.emit('message', 'x', 'not json');
    expect(b.relay.status().received).toBe(0);
  });
});

describe('work done once', () => {
  it('a relayed ball reaches only the hub: scoring, alerts and commentary do not see it', async () => {
    const redis = new FakeRedis();
    const a = await startInstance({ redis, bowls: true });
    const b = await startInstance({ redis });
    const localBall = vi.fn();
    const remoteBall = vi.fn();
    b.events.on('ball', localBall);
    b.events.on('remote_ball', remoteBall);
    await bowl(a, 2);

    await waitFor(() => remoteBall.mock.calls.length === 2);
    expect(localBall).not.toHaveBeenCalled();
  });

  it('an instance that does not bowl reports a problem when balls stop arriving', async () => {
    let now = Date.now();
    const redis = new FakeRedis();
    const a = await startInstance({ redis, bowls: true });
    const b = await startInstance({ redis, relayOptions: { now: () => now } });
    const status = () => getServiceStatus({ simulators: new Map(), relay: b.relay, databaseConnected: true, now });
    now += 20_000;
    expect(status().healthy).toBe(false);
    expect(status().body.problems).toEqual(['no balls arriving for match demo']);

    await bowl(a, 1);
    await waitFor(() => status().healthy);
  });

  it('an instance that vanished stops counting as audience', async () => {
    let now = 1_000_000;
    const redis = new FakeRedis();
    const a = await startInstance({ redis, bowls: true, relayOptions: { now: () => now } });
    a.relay.receiveAudience({ from: 'gone', matchId: 'demo', watching: 7 });
    expect(a.hub.audience('demo')).toBe(7);
    now += 31_000;
    await waitFor(() => a.hub.audience('demo') === 0);
  });
});
