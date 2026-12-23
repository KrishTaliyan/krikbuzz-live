// Soak test: does the server stay healthy when it runs for weeks unattended?
// Bowls many full games as fast as the database allows (each game is ~1/3 of a day's balls at the
// real pace), while simulated fans keep joining, replaying, leaving and vanishing without closing.
// It checks that storage stays bounded, every fan's balls arrive in order with no duplicates,
// the hub forgets every fan that left, and memory does not keep growing.
//
//   node --expose-gc scripts/soakTest.js                  (needs a local MongoDB)
//   node --expose-gc scripts/soakTest.js --games 60 --fans 40
//
// It uses its own database (krikbuzz-soak by default) and deletes it at the end.
import http from 'node:http';
import { parseArgs } from 'node:util';
import { WebSocket } from 'ws';
import { connectDatabase, disconnectDatabase, ensureIndexes } from '../src/config/database.js';
import { Ball } from '../src/models/Ball.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { MatchHub } from '../src/websocket/matchHub.js';
import mongoose from 'mongoose';

const { values: args } = parseArgs({
  options: {
    mongo: { type: 'string', default: 'mongodb://127.0.0.1:27017/krikbuzz-soak' },
    games: { type: 'string', default: '30' },
    fans: { type: 'string', default: '30' },
  },
});
const GAMES = Number(args.games);
const FANS = Number(args.fans);
const WARMUP_GAMES = 3;
const MAX_HEAP_GROWTH_MB = 15;

if (typeof global.gc !== 'function') {
  console.error('Run with: node --expose-gc scripts/soakTest.js');
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mb = (bytes) => Math.round((bytes / 1024 / 1024) * 10) / 10;
const failures = [];

function heapNow() {
  global.gc();
  return process.memoryUsage().heapUsed;
}

await connectDatabase(args.mongo);
await mongoose.connection.dropDatabase();
await ensureIndexes();

const simulator = new MatchSimulator({ match: DEMO_MATCH, intervalMs: 1 });
await simulator.init();
const server = http.createServer();
const hub = new MatchHub({ heartbeatIntervalMs: 500 });
hub.attach(server);
await new Promise((resolve) => server.listen(0, resolve));
const wsBase = `ws://127.0.0.1:${server.address().port}`;

// A fan connects (live only, or replaying from a recent or very old seq), checks its balls,
// then leaves: usually politely, sometimes by vanishing (no close frame, like a phone losing signal).
const stats = { sessions: 0, ballsReceived: 0, vanished: 0 };
let stopping = false;

async function fanSession() {
  const latest = simulator.lastSeq;
  const roll = Math.random();
  const since = roll < 0.3 ? null : roll < 0.9 ? Math.max(0, latest - Math.floor(Math.random() * 50)) : 0;
  const url = `${wsBase}/ws?matchId=demo${since === null ? '' : `&since=${since}`}`;
  const socket = new WebSocket(url);
  const seqs = [];
  await new Promise((resolve) => {
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type === 'ball') seqs.push(message.seq);
    });
    socket.once('open', resolve);
    socket.once('error', resolve);
  });
  await sleep(50 + Math.random() * 400);
  if (Math.random() < 0.15) {
    socket.pause(); // stop reading and answering pings, then drop the TCP connection
    socket._socket?.destroy();
    stats.vanished += 1;
  } else {
    socket.close();
  }
  stats.sessions += 1;
  stats.ballsReceived += seqs.length;
  for (let i = 1; i < seqs.length; i += 1) {
    if (seqs[i] !== seqs[i - 1] + 1) {
      failures.push(`a fan received seq ${seqs[i]} after ${seqs[i - 1]} (since=${since})`);
      break;
    }
  }
}

async function fanLoop() {
  while (!stopping) await fanSession();
}

const startedAt = Date.now();
simulator.start();
const fanLoops = Array.from({ length: FANS }, fanLoop);

const samples = [];
const finalGame = simulator.scoreboard.game + GAMES;
let lastGame = simulator.scoreboard.game;
while (simulator.scoreboard.game < finalGame) {
  await sleep(200);
  const game = simulator.scoreboard.game;
  if (game !== lastGame && (game - 1) % 5 === 0) {
    const ballsStored = await Ball.countDocuments({ matchId: 'demo' });
    samples.push({ game, heap: heapNow(), ballsStored, seq: simulator.lastSeq });
    console.log(
      `game ${String(game).padStart(3)} · seq ${String(simulator.lastSeq).padStart(6)} · balls stored ${ballsStored} · ` +
        `heap ${mb(samples.at(-1).heap)} MB · fans connected ${hub.connectionCount('demo')} · sessions ${stats.sessions}`,
    );
  }
  lastGame = game;
}

stopping = true;
await Promise.all(fanLoops);
await simulator.stop();
await sleep(2000); // > 2 heartbeat rounds, so vanished fans are detected and removed

// --- checks ---
const ballsStored = await Ball.countDocuments({ matchId: 'demo' });
const gamesStored = await Ball.distinct('game', { matchId: 'demo' });
if (gamesStored.length > 2) failures.push(`expected at most 2 games stored, found ${gamesStored.length}`);
if (ballsStored > 2 * 350) failures.push(`storage not bounded: ${ballsStored} balls stored`);

const storedSeqs = (await Ball.find({ matchId: 'demo' }, { seq: 1 }).sort({ seq: 1 }).lean()).map((b) => b.seq);
if (!storedSeqs.every((seq, i) => i === 0 || seq === storedSeqs[i - 1] + 1)) failures.push('stored seqs have a gap');

if (hub.connectionCount('demo') !== 0) failures.push(`hub still holds ${hub.connectionCount('demo')} connections`);
if (hub.wss.clients.size !== 0) failures.push(`WebSocket server still tracks ${hub.wss.clients.size} sockets`);

const afterWarmup = samples.filter((s) => s.game > WARMUP_GAMES + 1);
const growth = afterWarmup.length >= 2 ? afterWarmup.at(-1).heap - afterWarmup[0].heap : 0;
if (mb(growth) > MAX_HEAP_GROWTH_MB) failures.push(`heap grew ${mb(growth)} MB after warm-up`);

const seconds = (Date.now() - startedAt) / 1000;
const realDays = (simulator.lastSeq * 2.5) / 86_400;
console.log(`
Bowled ${simulator.lastSeq} balls (${GAMES} games, ≈ ${realDays.toFixed(1)} days at the real pace) in ${seconds.toFixed(0)} s
Fan sessions: ${stats.sessions} (${stats.vanished} vanished without closing), ${stats.ballsReceived} balls delivered
Stored at the end: ${ballsStored} balls in games [${gamesStored.join(', ')}]
Heap after warm-up: ${afterWarmup.length >= 2 ? `${mb(afterWarmup[0].heap)} → ${mb(afterWarmup.at(-1).heap)} MB` : 'not enough samples'}
Hub connections left: ${hub.connectionCount('demo')}`);

hub.close();
server.close();
await mongoose.connection.dropDatabase();
await disconnectDatabase();

if (failures.length > 0) {
  console.log(`\nFAILED:\n- ${[...new Set(failures)].slice(0, 20).join('\n- ')}`);
  process.exit(1);
}
console.log('\nSoak test passed.');
process.exit(0);
