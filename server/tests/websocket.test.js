import { EventEmitter } from 'node:events';
import http from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';
import { getBallsSince } from '../src/services/match.service.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { MatchHub } from '../src/websocket/matchHub.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';
import { createSeededRandom } from './helpers/seededRandom.js';

let events;
let simulator;
let hub;
let server;
let port;
let clients;

// Starts a real HTTP + WebSocket server on a random port. `hubOptions` lets a test slow down
// or break the replay's database read.
async function startServer(hubOptions = {}) {
  hub = new MatchHub({ events, presenceThrottleMs: 50, ...hubOptions });
  server = http.createServer(createApp({ simulators: new Map([['demo', simulator]]) }));
  hub.attach(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
}

// A test client that records every message and can wait until a condition is true.
function connect(query) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${query}`);
  const client = { ws, messages: [], closeCode: null, waiters: [] };
  client.balls = () => client.messages.filter((m) => m.type === 'ball');
  client.seqs = () => client.balls().map((m) => m.seq);
  client.opened = new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  client.closed = new Promise((resolve) => {
    ws.once('close', (code) => {
      client.closeCode = code;
      resolve(code);
    });
  });
  const check = () => {
    client.waiters = client.waiters.filter(({ predicate, resolve }) => (predicate(client) ? (resolve(), false) : true));
  };
  ws.on('message', (data) => {
    client.messages.push({ ...JSON.parse(data), receivedAt: Date.now() });
    check();
  });
  client.waitFor = (predicate, timeoutMs = 5000) =>
    new Promise((resolve, reject) => {
      if (predicate(client)) return resolve();
      const timer = setTimeout(() => reject(new Error(`Timed out; got seqs ${client.seqs()}`)), timeoutMs);
      client.waiters.push({ predicate, resolve: () => (clearTimeout(timer), resolve()) });
    });
  client.waitForReplay = () => client.waitFor((c) => c.messages.some((m) => m.type === 'replay_complete'));
  clients.push(client);
  return client;
}

async function bowl(count) {
  for (let i = 0; i < count; i += 1) await simulator.simulateNextBall();
}

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);

beforeEach(async () => {
  await clearTestDatabase();
  clients = [];
  events = new EventEmitter();
  simulator = new MatchSimulator({ match: DEMO_MATCH, random: createSeededRandom(5), events });
  await simulator.init();
});

afterEach(async () => {
  for (const client of clients) client.ws.terminate();
  hub?.close();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  hub = null;
  server = null;
});

describe('WebSocket /ws?matchId=<id>&since=<seq>', () => {
  it('sends every stored ball after `since` in order, then live balls', async () => {
    await startServer();
    await bowl(5);

    const client = connect('?matchId=demo&since=2');
    await client.waitForReplay();
    await bowl(1);
    await client.waitFor((c) => c.seqs().includes(6));

    expect(client.seqs()).toEqual([3, 4, 5, 6]);
    const replayDone = client.messages.find((m) => m.type === 'replay_complete');
    expect(replayDone).toMatchObject({ replayed: 3, lastSeq: 5 });
    for (const ball of client.balls()) {
      expect(ball.type).toBe('ball');
      expect(Number.isInteger(ball.seq)).toBe(true);
      expect(ball.scoreAfter.batters).toHaveLength(2);
    }
  });

  it('only gives live balls to a client that sends no `since`', async () => {
    await startServer();
    await bowl(3);

    const client = connect('?matchId=demo');
    await client.opened;
    await bowl(2);
    await client.waitFor((c) => c.seqs().length === 2);

    expect(client.seqs()).toEqual([4, 5]);
  });

  it('fans every ball out to 50 clients, in order, well within 1 second', async () => {
    await startServer();
    const fans = Array.from({ length: 50 }, () => connect('?matchId=demo&since=0'));
    await Promise.all(fans.map((fan) => fan.waitForReplay()));

    const announcedAt = new Map();
    events.on('ball', (ball) => announcedAt.set(ball.seq, Date.now()));
    for (let i = 0; i < 10; i += 1) {
      await bowl(1);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await Promise.all(fans.map((fan) => fan.waitFor((c) => c.seqs().length === 10)));

    let slowestMs = 0;
    for (const fan of fans) {
      expect(fan.seqs()).toEqual(range(1, 10));
      for (const ball of fan.balls()) slowestMs = Math.max(slowestMs, ball.receivedAt - announcedAt.get(ball.seq));
    }
    expect(slowestMs).toBeLessThan(1000);
  });

  it('gives a reconnecting fan every missed ball, in order, before any live ball', async () => {
    await startServer();
    const first = connect('?matchId=demo&since=0');
    await first.waitForReplay();
    await bowl(3);
    await first.waitFor((c) => c.seqs().length === 3);
    const lastSeen = first.seqs().at(-1);
    first.ws.close();
    await first.closed;

    await bowl(5); // balls 4–8 happen while the fan is offline

    const again = connect(`?matchId=demo&since=${lastSeen}`);
    await again.waitForReplay();
    await bowl(1);
    await again.waitFor((c) => c.seqs().includes(9));

    expect(again.seqs()).toEqual(range(4, 9));
    const types = again.messages.map((m) => (m.type === 'ball' ? m.seq : m.type)).filter((t) => t !== 'presence');
    expect(types).toEqual([4, 5, 6, 7, 8, 'replay_complete', 9]);
  });

  it('has no gaps or duplicates when balls arrive before the replay query runs', async () => {
    // Balls bowled while the replay is "loading" end up both in the fan's buffer AND in the
    // database result. Each must still be delivered exactly once.
    let releaseLoader;
    const loaderGate = new Promise((resolve) => (releaseLoader = resolve));
    let loaderStarted;
    const started = new Promise((resolve) => (loaderStarted = resolve));
    await startServer({
      loadBallsSince: async (matchId, since) => {
        loaderStarted();
        await loaderGate;
        return getBallsSince(matchId, since);
      },
    });
    await bowl(5);

    const client = connect('?matchId=demo&since=2');
    await started;
    await bowl(3); // 6, 7, 8: buffered and also stored before the query runs
    releaseLoader();
    await client.waitForReplay();
    await bowl(1);
    await client.waitFor((c) => c.seqs().includes(9));

    expect(client.seqs()).toEqual(range(3, 9));
  });

  it('has no gaps or duplicates when balls arrive after the replay query ran', async () => {
    // Here the query result is already fixed, so balls bowled meanwhile exist ONLY in the buffer.
    let releaseLoader;
    const loaderGate = new Promise((resolve) => (releaseLoader = resolve));
    let loaderStarted;
    const started = new Promise((resolve) => (loaderStarted = resolve));
    await startServer({
      loadBallsSince: async (matchId, since) => {
        const balls = await getBallsSince(matchId, since);
        loaderStarted();
        await loaderGate;
        return balls;
      },
    });
    await bowl(5);

    const client = connect('?matchId=demo&since=2');
    await started;
    await bowl(3);
    releaseLoader();
    await client.waitForReplay();
    await bowl(1);
    await client.waitFor((c) => c.seqs().includes(9));

    expect(client.seqs()).toEqual(range(3, 9));
  });

  it('closes the connection instead of going live with a gap if the replay fails', async () => {
    await startServer({ loadBallsSince: async () => Promise.reject(new Error('database unavailable')) });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const client = connect('?matchId=demo&since=0');
    expect(await client.closed).toBe(1011);
    expect(client.balls()).toEqual([]);
  });

  it('tells fans how many people are watching and cleans up closed connections', async () => {
    await startServer();
    const fans = [connect('?matchId=demo'), connect('?matchId=demo'), connect('?matchId=demo')];
    await Promise.all(fans.map((fan) => fan.opened));
    await fans[0].waitFor((c) => c.messages.some((m) => m.type === 'presence' && m.watching === 3));
    expect(hub.connectionCount('demo')).toBe(3);

    fans[1].ws.close();
    fans[2].ws.close();
    await fans[0].waitFor((c) => c.messages.some((m) => m.type === 'presence' && m.watching === 1));
    expect(hub.connectionCount('demo')).toBe(1);
    // Only ball messages carry `seq`, so clients ordering by seq are never confused by presence.
    expect(fans[0].messages.filter((m) => m.type !== 'ball').every((m) => m.seq === undefined)).toBe(true);
  });

  it('forwards match broadcasts such as the leaderboard to every fan, without a seq', async () => {
    await startServer();
    const fans = [connect('?matchId=demo'), connect('?matchId=demo&since=0')];
    await Promise.all(fans.map((fan) => fan.opened));
    await fans[1].waitForReplay();

    const message = { type: 'leaderboard', settledOvers: [{ game: 1, innings: 1, over: 0, runs: 7, bucket: '6-10' }], players: 1, leaderboard: [] };
    events.emit('broadcast', { matchId: 'demo', message });
    for (const fan of fans) {
      await fan.waitFor((c) => c.messages.some((m) => m.type === 'leaderboard'));
      const received = fan.messages.find((m) => m.type === 'leaderboard');
      expect(received).toMatchObject(message);
      expect(received.seq).toBeUndefined();
    }
  });

  it.each([
    ['an unknown match', '?matchId=nope&since=0', 404],
    ['a missing matchId', '?since=0', 400],
    ['a negative since', '?matchId=demo&since=-1', 400],
    ['a non-numeric since', '?matchId=demo&since=abc', 400],
  ])('rejects %s', async (_label, query, status) => {
    await startServer();
    const client = connect(query);
    await expect(client.opened).rejects.toThrow(String(status));
  });

  it('rejects other paths', async () => {
    await startServer();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/not-ws?matchId=demo`);
    clients.push({ ws });
    await expect(new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject))).rejects.toThrow('404');
  });
});

describe('slow consumers', () => {
  it('disconnects a fan whose socket has too much unsent data instead of buffering forever', () => {
    hub = new MatchHub({ events: new EventEmitter(), maxUnsentBytes: 1024 });
    const ws = { readyState: WebSocket.OPEN, bufferedAmount: 5000, send: vi.fn(), close: vi.fn(), terminate: vi.fn() };
    const connection = { ws, matchId: 'demo', lastSentSeq: 0, replaying: false, buffer: [] };
    hub.join(connection);

    hub.deliver(connection, 1, '{"type":"ball","seq":1}');

    expect(ws.send).not.toHaveBeenCalled();
    expect(ws.close).toHaveBeenCalledWith(1013, expect.any(String));
    expect(connection.lastSentSeq).toBe(0); // so the reconnect replays ball 1
    expect(hub.connectionCount('demo')).toBe(0);
  });
});
