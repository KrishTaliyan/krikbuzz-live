// Runs the WebSocket hub on several server instances (G1). Fans connected to any instance get every
// ball, chat message, reaction, leaderboard and commentary line, whichever instance it started on.
//
//   instance A (bowls the match)                 instance B (SIMULATOR_ENABLED=false)
//   'ball' / 'broadcast' event ──► A's hub       B's hub ◄── 'remote_ball' / 'remote_broadcast'
//                 └──► relay ──► Redis channel ──► relay ──┘
//
// - Local fans never wait for Redis: an instance's own hub hears its events directly, as with one server.
// - Nothing is handled twice. What arrives from Redis is re-emitted under other names ('remote_…'),
//   which only the hub listens to. So a relayed ball is not relayed again, and only the instance that
//   bowled it scores predictions, sends wicket alerts and pays for AI commentary.
// - Redis pub/sub does not keep messages, so it is never trusted to have delivered everything. The
//   balls are in MongoDB before they are announced: when a seq is skipped, when the subscription comes
//   back, or when the channel goes quiet, the relay reads the missing balls from there. With Redis
//   down, fans on B still get every ball, about a second late, and return to Redis by themselves.
//   (Chat and reactions sent during an outage reach only the sender's instance until a page reload.)

import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { Ball } from '../models/Ball.js';
import { getBallsSince } from './match.service.js';
import { matchEvents } from './matchEvents.js';

const CHANNEL = 'krikbuzz:match-events';
const CHECK_EVERY_MS = 1000;
const QUIET_AFTER_MS = 4000; // a ball is due every 2.5 s, so 4 s without one means Redis may be failing
const AUDIENCE_EVERY_MS = 10_000; // each instance repeats its audience, so a new instance learns it
const AUDIENCE_EXPIRES_MS = 30_000; // an instance that vanished stops counting after this long

async function findLatestSeq(matchId) {
  const ball = await Ball.findOne({ matchId }).sort({ seq: -1 }).select('seq').lean();
  return ball?.seq ?? 0;
}

// Redis needs two connections: one that is subscribed can do nothing else.
export function connectRedis(url) {
  const options = { maxRetriesPerRequest: 1, retryStrategy: (attempt) => Math.min(attempt * 500, 5000) };
  return {
    // Publishing while disconnected fails at once instead of queueing: old balls sent late help nobody.
    publisher: new Redis(url, { ...options, enableOfflineQueue: false }),
    subscriber: new Redis(url, { ...options, autoResubscribe: false }),
  };
}

export class MatchRelay {
  constructor({
    publisher,
    subscriber,
    matchIds,
    events = matchEvents,
    loadBallsSince = getBallsSince,
    loadLatestSeq = findLatestSeq,
    channel = CHANNEL,
    checkEveryMs = CHECK_EVERY_MS,
    quietAfterMs = QUIET_AFTER_MS,
    instanceId = randomUUID().slice(0, 8),
    now = Date.now,
  }) {
    this.publisher = publisher;
    this.subscriber = subscriber;
    this.matchIds = matchIds;
    this.events = events;
    this.loadBallsSince = loadBallsSince;
    this.loadLatestSeq = loadLatestSeq;
    this.channel = channel;
    this.checkEveryMs = checkEveryMs;
    this.quietAfterMs = quietAfterMs;
    this.instanceId = instanceId;
    this.now = now;

    this.subscribed = false;
    this.stopped = false;
    this.lastSeq = new Map(); // matchId → newest seq this instance's fans were given
    this.lastBallAt = new Map(); // matchId → when a ball last came from this instance or from Redis
    this.lastArrivalAt = new Map(); // matchId → when fans here last got a ball, by any route
    this.lastOwnBallAt = new Map(); // matchId → when this instance last bowled one
    this.queues = new Map(); // matchId → promise chain, so balls are handled strictly one after another
    this.localAudience = new Map(); // matchId → fans connected to this instance
    this.remoteAudience = new Map(); // matchId → Map(instanceId → { watching, at })
    this.counts = { published: 0, publishFailed: 0, received: 0, ballsFromDatabase: 0 };

    this.onBall = (ball) => {
      this.lastSeq.set(ball.matchId, Math.max(ball.seq, this.lastSeq.get(ball.matchId) ?? 0));
      this.lastBallAt.set(ball.matchId, this.now());
      this.lastOwnBallAt.set(ball.matchId, this.now());
      this.lastArrivalAt.set(ball.matchId, this.now());
      this.publish({ kind: 'ball', ball });
    };
    this.onBroadcast = ({ matchId, message }) => this.publish({ kind: 'broadcast', matchId, message });
    this.onAudience = ({ matchId, watching }) => {
      if (this.localAudience.get(matchId) === watching) return;
      this.localAudience.set(matchId, watching);
      this.publish({ kind: 'audience', matchId, watching });
    };
    this.onReady = () => this.subscribe();
    this.onClose = () => {
      if (this.subscribed) console.warn('[relay] lost Redis: reading balls from MongoDB until it is back');
      this.subscribed = false;
    };
    this.onMessage = (_channel, text) => this.receive(text);
    this.onError = (error) => {
      if (this.lastError !== error.message) console.warn('[relay] Redis:', error.message); // once per problem, not per retry
      this.lastError = error.message;
    };
  }

  async start() {
    // Fans who connect replay from MongoDB, so only balls after the newest stored one are news.
    for (const matchId of this.matchIds) {
      this.lastSeq.set(matchId, await this.loadLatestSeq(matchId));
      this.lastBallAt.set(matchId, this.now());
      this.lastArrivalAt.set(matchId, this.now());
    }
    this.events.on('ball', this.onBall);
    this.events.on('broadcast', this.onBroadcast);
    this.events.on('audience', this.onAudience);
    this.publisher.on('error', this.onError);
    this.subscriber.on('error', this.onError);
    this.subscriber.on('close', this.onClose);
    this.subscriber.on('message', this.onMessage);
    this.subscriber.on('ready', this.onReady);
    if (this.subscriber.status === 'ready') this.onReady();

    this.checkTimer = setInterval(() => this.check(), this.checkEveryMs);
    this.audienceTimer = setInterval(() => this.shareAudience(), AUDIENCE_EVERY_MS);
    this.checkTimer.unref();
    this.audienceTimer.unref();
  }

  async subscribe() {
    try {
      await this.subscriber.subscribe(this.channel);
    } catch (error) {
      this.onError(error); // the connection dropped again; the next 'ready' tries once more
      return;
    }
    if (this.stopped) return;
    this.subscribed = true;
    this.lastError = null;
    console.log(`[relay] instance ${this.instanceId} sharing match events through Redis`);
    this.shareAudience();
    // Balls announced before the subscription was in place were not delivered: fetch them.
    for (const matchId of this.matchIds) this.enqueue(matchId, () => this.catchUp(matchId));
  }

  // Never throws and is never awaited: publishing must not hold up the match.
  publish(message) {
    if (this.stopped) return;
    this.publisher.publish(this.channel, JSON.stringify({ from: this.instanceId, ...message })).then(
      () => (this.counts.published += 1),
      () => (this.counts.publishFailed += 1), // the other instances notice the gap and use MongoDB
    );
  }

  receive(text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (this.stopped || message.from === this.instanceId) return; // Redis also sends us our own messages
    this.counts.received += 1;
    if (message.kind === 'ball') {
      this.lastBallAt.set(message.ball.matchId, this.now());
      this.enqueue(message.ball.matchId, () => this.receiveBall(message.ball));
    } else if (message.kind === 'broadcast') {
      this.events.emit('remote_broadcast', { matchId: message.matchId, message: message.message });
    } else if (message.kind === 'audience') {
      this.receiveAudience(message);
    }
  }

  async receiveBall(ball) {
    const last = this.lastSeq.get(ball.matchId) ?? 0;
    if (ball.seq <= last) return;
    // The next ball in line goes straight out. A jump means some were lost on the way: MongoDB has
    // them, and this ball too, because it was stored before it was announced.
    if (ball.seq === last + 1) this.deliver(ball);
    else await this.catchUp(ball.matchId);
  }

  async catchUp(matchId) {
    const balls = await this.loadBallsSince(matchId, this.lastSeq.get(matchId) ?? 0);
    for (const ball of balls) {
      if (ball.seq <= (this.lastSeq.get(matchId) ?? 0)) continue; // bowled here while we were reading
      this.deliver(ball);
      this.counts.ballsFromDatabase += 1;
    }
  }

  deliver(ball) {
    this.lastSeq.set(ball.matchId, ball.seq);
    this.lastArrivalAt.set(ball.matchId, this.now());
    this.events.emit('remote_ball', ball);
  }

  // Runs every second: when Redis is down or silent, MongoDB is the way balls arrive.
  check() {
    for (const matchId of this.matchIds) {
      const quiet = this.now() - (this.lastBallAt.get(matchId) ?? 0) > this.quietAfterMs;
      // An instance that is bowling hears its own balls, so losing Redis alone is no reason to ask.
      const bowlingHere = this.now() - (this.lastOwnBallAt.get(matchId) ?? 0) <= this.quietAfterMs;
      if (quiet || (!this.subscribed && !bowlingHere)) {
        this.enqueue(matchId, () => this.catchUp(matchId));
      }
      this.updateAudience(matchId); // forgets instances that stopped reporting
    }
  }

  enqueue(matchId, task) {
    const run = (this.queues.get(matchId) ?? Promise.resolve())
      .then(() => (this.stopped ? undefined : task()))
      .catch((error) => console.warn(`[relay] ${matchId}: catching up failed, will retry:`, error.message));
    this.queues.set(matchId, run);
    return run;
  }

  shareAudience() {
    for (const matchId of this.matchIds) {
      this.publish({ kind: 'audience', matchId, watching: this.localAudience.get(matchId) ?? 0 });
    }
  }

  receiveAudience({ from, matchId, watching }) {
    if (!this.remoteAudience.has(matchId)) this.remoteAudience.set(matchId, new Map());
    const instances = this.remoteAudience.get(matchId);
    const before = instances.get(from)?.watching ?? 0;
    instances.set(from, { watching, at: this.now() });
    this.updateAudience(matchId);
    // Lets the AI commentary catch up when fans arrive on another instance, as it does for local ones.
    if (watching > before) this.events.emit('fan_joined', { matchId });
  }

  updateAudience(matchId) {
    const instances = this.remoteAudience.get(matchId);
    if (!instances) return;
    for (const [id, { at }] of instances) {
      if (this.now() - at > AUDIENCE_EXPIRES_MS) instances.delete(id);
    }
    const watching = [...instances.values()].reduce((sum, instance) => sum + instance.watching, 0);
    this.events.emit('remote_audience', { matchId, watching }); // the hub ignores an unchanged number
  }

  // Matches whose fans here have had no ball for longer than limitMs, from Redis or MongoDB.
  silentMatches(limitMs) {
    return this.matchIds.filter((matchId) => this.now() - (this.lastArrivalAt.get(matchId) ?? 0) > limitMs);
  }

  // For /api/status.
  status() {
    return {
      instanceId: this.instanceId,
      redis: this.subscribed ? 'connected' : 'disconnected',
      otherInstances: new Set([...this.remoteAudience.values()].flatMap((instances) => [...instances.keys()])).size,
      lastSeq: Object.fromEntries(this.lastSeq),
      ...this.counts,
    };
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.checkTimer);
    clearInterval(this.audienceTimer);
    this.events.off('ball', this.onBall);
    this.events.off('broadcast', this.onBroadcast);
    this.events.off('audience', this.onAudience);
    this.subscriber.off('ready', this.onReady);
    this.subscriber.off('close', this.onClose);
    this.subscriber.off('message', this.onMessage);
    await Promise.all(this.queues.values());
    this.publisher.disconnect();
    this.subscriber.disconnect();
  }
}
