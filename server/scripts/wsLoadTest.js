// Realtime load test shaped like the challenge's own test: many fans connect to the WebSocket,
// and for every ball we check that every fan received it, in order, and how long it took.
// Then some fans drop off, miss balls, reconnect with their last seq and must catch up exactly.
//
//   npm run loadtest                                                  (local server)
//   npm run loadtest -- --url wss://<backend-host> --clients 50 --balls 10
//   npm run loadtest -- --url ws://localhost:4001,ws://localhost:4002   (two instances: fans are split
//        between them, and fans who drop off come back on the other one)
//
// Times measured:
//   server → fan : arrival time minus the ball's createdAt. Exact locally; against a remote
//                  server it also includes the difference between the two machines' clocks.
//   fan-out      : first fan → last fan receiving the same ball (needs no clock agreement).
import { parseArgs } from 'node:util';
import { WebSocket } from 'ws';

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'ws://localhost:4000' },
    match: { type: 'string', default: 'demo' },
    clients: { type: 'string', default: '50' },
    balls: { type: 'string', default: '10' },
    'reconnect-clients': { type: 'string', default: '10' },
  },
});

const SERVERS = args.url.split(',').map((url) => url.trim().replace(/\/+$/, ''));
const HTTP_BASE = SERVERS[0].replace(/^ws/, 'http');
const CLIENTS = Number(args.clients);
const BALLS = Number(args.balls);
const RECONNECT_CLIENTS = Math.min(Number(args['reconnect-clients']), CLIENTS);
const MAX_GAP_MS = 3000;
const LATENCY_LIMIT_MS = 1000;

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const percentile = (values, p) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
const isContiguous = (seqs) => seqs.every((seq, i) => i === 0 || seq === seqs[i - 1] + 1);

// One simulated fan. Records every ball and whether it arrived as replay or live.
function openFan(since, server) {
  const fan = { balls: [], replayDone: false, socket: null };
  fan.ready = new Promise((resolve, reject) => {
    const socket = new WebSocket(`${SERVERS[server % SERVERS.length]}/ws?matchId=${args.match}&since=${since}`);
    fan.socket = socket;
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type === 'ball') {
        fan.balls.push({ seq: message.seq, createdAt: Date.parse(message.createdAt), receivedAt: Date.now(), live: fan.replayDone });
      } else if (message.type === 'replay_complete') {
        fan.replayDone = true;
        resolve(fan);
      }
    });
    socket.once('error', reject);
  });
  return fan;
}

async function waitFor(condition, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await sleep(50);
  }
}

async function main() {
  console.log(`Krikbuzz Live realtime test → ${SERVERS.join(' + ')}  (${CLIENTS} fans, ${BALLS} balls)\n`);

  const health = await fetch(`${HTTP_BASE}/api/health`).then((r) => r.json());
  check(health.status === 'ok', 'GET /api/health did not return { status: "ok" }');
  const { matches } = await fetch(`${HTTP_BASE}/api/matches`).then((r) => r.json());
  const startSeq = matches.find((m) => m.id === args.match)?.latest?.seq ?? 0;

  // Phase 1: every fan connects from the same seq, so all of them should see identical balls.
  const connectStarted = Date.now();
  const fans = Array.from({ length: CLIENTS }, (_, index) => openFan(startSeq, index));
  await Promise.all(fans.map((fan) => fan.ready));
  console.log(`✓ ${CLIENTS} fans connected and replayed in ${Date.now() - connectStarted} ms`);

  const lastSeq = startSeq + BALLS;
  await waitFor(() => fans.every((fan) => fan.balls.some((b) => b.seq >= lastSeq)), BALLS * MAX_GAP_MS + 15_000, `${BALLS} balls`);

  const expected = Array.from({ length: BALLS }, (_, i) => startSeq + 1 + i);
  const serverToFan = [];
  const arrivalsBySeq = new Map();
  for (const [index, fan] of fans.entries()) {
    const seqs = fan.balls.filter((b) => b.seq <= lastSeq).map((b) => b.seq);
    check(JSON.stringify(seqs) === JSON.stringify(expected), `fan ${index} got seqs ${seqs.join(',')} (expected ${startSeq + 1}..${lastSeq})`);
    for (const ball of fan.balls.filter((b) => b.live && b.seq <= lastSeq)) {
      serverToFan.push(ball.receivedAt - ball.createdAt);
      if (!arrivalsBySeq.has(ball.seq)) arrivalsBySeq.set(ball.seq, []);
      arrivalsBySeq.get(ball.seq).push(ball.receivedAt);
    }
  }
  const fanOutSpread = [...arrivalsBySeq.values()].map((times) => Math.max(...times) - Math.min(...times));
  const createdTimes = fans[0].balls.filter((b) => b.seq <= lastSeq).map((b) => b.createdAt);
  const gaps = createdTimes.slice(1).map((time, i) => time - createdTimes[i]);

  console.log(`✓ every fan received balls ${startSeq + 1}..${lastSeq}: ${failures.length === 0 ? 'yes, in order, no duplicates' : 'NO'}`);
  console.log(
    `  server → fan  p50 ${percentile(serverToFan, 50)} ms · p95 ${percentile(serverToFan, 95)} ms · max ${Math.max(...serverToFan)} ms`,
  );
  console.log(
    `  fan-out spread p50 ${percentile(fanOutSpread, 50)} ms · p95 ${percentile(fanOutSpread, 95)} ms · max ${Math.max(...fanOutSpread)} ms`,
  );
  console.log(`  gap between balls max ${Math.max(...gaps)} ms (limit ${MAX_GAP_MS} ms)`);
  check(Math.max(...fanOutSpread) < LATENCY_LIMIT_MS, `fan-out spread exceeded ${LATENCY_LIMIT_MS} ms`);
  check(Math.max(...gaps) <= MAX_GAP_MS, `a gap between balls exceeded ${MAX_GAP_MS} ms`);

  // Phase 2: some fans lose network, miss balls, and reconnect with their last seq.
  const leaving = fans.slice(0, RECONNECT_CLIENTS);
  const lastSeen = leaving.map((fan) => fan.balls.at(-1).seq);
  for (const fan of leaving) fan.socket.terminate();
  console.log(`\n… ${RECONNECT_CLIENTS} fans disconnected, waiting for balls to be missed`);
  const missedUntil = Math.max(...lastSeen) + 2;
  await waitFor(() => fans[CLIENTS - 1].balls.some((b) => b.seq >= missedUntil), 4 * MAX_GAP_MS, 'balls while offline');

  const returning = lastSeen.map((seq, index) => openFan(seq, index + 1)); // on the next server, if there are several
  await Promise.all(returning.map((fan) => fan.ready));
  const catchUpTarget = Math.max(...returning.map((fan) => fan.balls.at(-1)?.seq ?? 0)) + 1;
  await waitFor(() => returning.every((fan) => fan.balls.some((b) => b.seq >= catchUpTarget)), 2 * MAX_GAP_MS + 5000, 'live balls after reconnect');

  for (const [index, fan] of returning.entries()) {
    const seqs = fan.balls.map((b) => b.seq);
    const replayed = fan.balls.filter((b) => !b.live).map((b) => b.seq);
    check(seqs[0] === lastSeen[index] + 1, `returning fan ${index} started at ${seqs[0]}, expected ${lastSeen[index] + 1}`);
    check(isContiguous(seqs), `returning fan ${index} has gaps or duplicates: ${seqs.join(',')}`);
    check(replayed.length >= 2, `returning fan ${index} replayed only ${replayed.length} balls`);
    check(fan.balls.findIndex((b) => b.live) > replayed.length - 1, `returning fan ${index} got a live ball before replay finished`);
  }
  console.log(`✓ ${RECONNECT_CLIENTS} fans reconnected and caught up: missed balls in order, then live, no gaps or duplicates`);

  for (const fan of [...fans, ...returning]) fan.socket.terminate();

  if (failures.length > 0) {
    console.log(`\n✗ ${failures.length} check(s) failed:`);
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exit(1);
  }
  console.log('\nAll realtime checks passed.');
  process.exit(0);
}

main().catch((error) => {
  console.error('\n✗ Load test could not finish:', error.message);
  process.exit(1);
});
