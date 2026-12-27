import { WebSocket, WebSocketServer } from 'ws';
import { matchEvents } from '../services/matchEvents.js';
import { findMatch, getBallsSince } from '../services/match.service.js';

const WS_PATH = '/ws';
const MAX_UNSENT_BYTES = 1024 * 1024; // 1 MB waiting in a fan's socket = that fan cannot keep up
const MAX_BUFFERED_DURING_REPLAY = 2000; // live balls held for one fan while their replay loads
const HEARTBEAT_INTERVAL_MS = 30_000;
const PRESENCE_THROTTLE_MS = 2000;

// The WebSocket hub: /ws?matchId=<id>&since=<seq>
//
// Every ball is sent as { "type": "ball", "seq": <n>, ... }. Only ball messages carry `seq`.
// Other messages (replay_complete, presence, leaderboard, chat, commentary) have no seq,
// so a client that orders messages by `seq` is never confused by them.
//
// Reconnect replay without gaps or duplicates (see handleConnection):
//   1. register the fan first, so live balls start collecting in their buffer;
//   2. load every stored ball with seq > since from MongoDB;
//   3. send those in ascending order;
//   4. drain the buffer, skipping any seq that was already sent;
//   5. switch to live: from then on broadcast() writes straight to the socket.
// This works because the simulator saves a ball BEFORE announcing it: a ball announced before
// step 1 is already in the database for step 2, and one announced after step 1 is in the buffer.
export class MatchHub {
  constructor({
    events = matchEvents,
    loadBallsSince = getBallsSince,
    maxUnsentBytes = MAX_UNSENT_BYTES,
    heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS,
    presenceThrottleMs = PRESENCE_THROTTLE_MS,
  } = {}) {
    this.events = events;
    this.loadBallsSince = loadBallsSince;
    this.maxUnsentBytes = maxUnsentBytes;
    this.presenceThrottleMs = presenceThrottleMs;
    this.rooms = new Map(); // matchId → Set of connections
    this.latestSeq = new Map(); // matchId → newest seq announced by the simulator
    this.presenceTimers = new Map();
    this.elsewhere = new Map(); // matchId → fans connected to the other instances (see services/matchRelay.js)
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });

    this.onBall = (ball) => {
      this.latestSeq.set(ball.matchId, ball.seq);
      this.broadcast(ball.matchId, { type: 'ball', ...ball }, ball.seq);
    };
    this.events.on('ball', this.onBall);
    // Other match events (e.g. the leaderboard after an over is scored) go to every fan as they are.
    this.onBroadcast = ({ matchId, message }) => this.broadcast(matchId, message);
    this.events.on('broadcast', this.onBroadcast);
    // The same two events from another server instance, passed on by the Redis relay. They have their
    // own names because only the hub may act on them (services/matchRelay.js explains why).
    this.events.on('remote_ball', this.onBall);
    this.events.on('remote_broadcast', this.onBroadcast);
    this.onRemoteAudience = ({ matchId, watching }) => {
      if ((this.elsewhere.get(matchId) ?? 0) === watching) return;
      this.elsewhere.set(matchId, watching);
      this.schedulePresence(matchId);
    };
    this.events.on('remote_audience', this.onRemoteAudience);

    // Find connections that died without closing (e.g. a phone losing signal) and free them.
    this.heartbeatTimer = setInterval(() => this.checkHeartbeats(), heartbeatIntervalMs);
    this.heartbeatTimer.unref();
  }

  // Shares the HTTP server's port: requests asking to upgrade to WebSocket arrive here.
  attach(httpServer) {
    httpServer.on('upgrade', (req, socket, head) => this.handleUpgrade(req, socket, head));
  }

  handleUpgrade(req, socket, head) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== WS_PATH) return rejectUpgrade(socket, 404, 'Not Found');

    const matchId = url.searchParams.get('matchId');
    if (!matchId) return rejectUpgrade(socket, 400, 'matchId is required');
    if (!findMatch(matchId)) return rejectUpgrade(socket, 404, `Match not found: ${matchId}`);

    // since is optional: without it the fan only gets live balls from now on.
    const sinceParam = url.searchParams.get('since');
    let since = null;
    if (sinceParam !== null && sinceParam !== '') {
      since = Number(sinceParam);
      if (!Number.isInteger(since) || since < 0) return rejectUpgrade(socket, 400, 'since must be a whole number ≥ 0');
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => this.handleConnection(ws, matchId, since));
  }

  handleConnection(ws, matchId, since) {
    const connection = {
      ws,
      matchId,
      lastSentSeq: since ?? 0, // the newest ball this fan has; nothing at or below it is sent again
      replaying: since !== null,
      buffer: [],
      isAlive: true,
    };

    // Step 1: register before reading the database, so no live ball can slip past.
    this.join(connection);
    ws.on('pong', () => {
      connection.isAlive = true;
    });
    ws.on('close', () => this.leave(connection));
    ws.on('error', () => this.leave(connection));

    if (since === null) return;

    // A client asking for a seq newer than anything announced (e.g. it kept a seq from before a
    // database reset) would otherwise wait forever: start it from the newest known ball instead.
    const latest = this.latestSeq.get(matchId);
    if (latest !== undefined && since > latest) connection.lastSentSeq = latest;

    this.replay(connection).catch((error) => {
      console.error(`[ws] replay failed for ${matchId} since ${since}:`, error.message);
      // Never switch to live with a hole in the feed. Closing makes the client reconnect and retry.
      this.leave(connection);
      ws.close(1011, 'Replay failed, please reconnect');
    });
  }

  async replay(connection) {
    // Step 2: meanwhile, broadcast() keeps adding live balls to connection.buffer.
    const missedBalls = await this.loadBallsSince(connection.matchId, connection.lastSentSeq);

    // Step 3: stored balls, oldest first.
    for (const ball of missedBalls) {
      this.deliver(connection, ball.seq, JSON.stringify({ type: 'ball', ...ball }));
    }

    // Steps 4 and 5 run without any `await`, so no ball can arrive between draining and going live.
    const buffered = connection.buffer;
    connection.buffer = [];
    connection.replaying = false;
    for (const { seq, message } of buffered) this.deliver(connection, seq, message);

    this.sendJson(connection, {
      type: 'replay_complete',
      replayed: missedBalls.length,
      lastSeq: connection.lastSentSeq,
    });
  }

  // Sends one message to every fan of a match. The JSON is built once, not once per fan.
  // `seq` is set for balls (ordered, deduplicated) and undefined for other events.
  broadcast(matchId, payload, seq) {
    const room = this.rooms.get(matchId);
    if (!room) return;
    const message = JSON.stringify(payload);

    for (const connection of room) {
      if (seq === undefined) {
        this.send(connection, message);
      } else if (connection.replaying) {
        connection.buffer.push({ seq, message });
        if (connection.buffer.length > MAX_BUFFERED_DURING_REPLAY) this.drop(connection, 'Replay took too long');
      } else {
        this.deliver(connection, seq, message);
      }
    }
  }

  // Sends a ball unless this fan already has it, which is what prevents duplicates.
  deliver(connection, seq, message) {
    if (seq <= connection.lastSentSeq) return;
    if (this.send(connection, message)) connection.lastSentSeq = seq;
  }

  sendJson(connection, payload) {
    this.send(connection, JSON.stringify(payload));
  }

  send(connection, message) {
    const { ws } = connection;
    if (ws.readyState !== WebSocket.OPEN) return false;
    // A fan whose network cannot keep up makes the server hold more and more unsent data.
    // Disconnect them instead: their app reconnects with its last seq and replay fills the gap,
    // so nothing is lost and one slow phone cannot hurt everyone else.
    if (ws.bufferedAmount > this.maxUnsentBytes) {
      this.drop(connection, 'Too slow, please reconnect');
      return false;
    }
    ws.send(message);
    return true;
  }

  drop(connection, reason) {
    this.leave(connection);
    connection.ws.close(1013, reason);
    // If the close handshake never completes, force the socket shut.
    setTimeout(() => connection.ws.terminate(), 5000).unref();
  }

  join(connection) {
    if (!this.rooms.has(connection.matchId)) this.rooms.set(connection.matchId, new Set());
    this.rooms.get(connection.matchId).add(connection);
    this.schedulePresence(connection.matchId);
    // Lets the AI commentator catch up on recent balls when fans arrive (see commentary.service.js).
    this.events.emit('fan_joined', { matchId: connection.matchId });
  }

  leave(connection) {
    const room = this.rooms.get(connection.matchId);
    if (room?.delete(connection)) this.schedulePresence(connection.matchId);
  }

  connectionCount(matchId) {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  // Everyone watching the match, on this instance and the others.
  audience(matchId) {
    return this.connectionCount(matchId) + (this.elsewhere.get(matchId) ?? 0);
  }

  // Tells every fan how many people are watching, at most once every 2 s (not on every join).
  schedulePresence(matchId) {
    if (this.presenceTimers.has(matchId)) return;
    const timer = setTimeout(() => {
      this.presenceTimers.delete(matchId);
      this.broadcast(matchId, { type: 'presence', watching: this.audience(matchId) });
      this.events.emit('audience', { matchId, watching: this.connectionCount(matchId) }); // for the other instances
    }, this.presenceThrottleMs);
    timer.unref();
    this.presenceTimers.set(matchId, timer);
  }

  checkHeartbeats() {
    for (const room of this.rooms.values()) {
      for (const connection of room) {
        if (!connection.isAlive) {
          this.leave(connection);
          connection.ws.terminate();
          continue;
        }
        connection.isAlive = false;
        if (connection.ws.readyState === WebSocket.OPEN) connection.ws.ping();
      }
    }
  }

  close() {
    clearInterval(this.heartbeatTimer);
    for (const timer of this.presenceTimers.values()) clearTimeout(timer);
    this.events.off('ball', this.onBall);
    this.events.off('broadcast', this.onBroadcast);
    this.events.off('remote_ball', this.onBall);
    this.events.off('remote_broadcast', this.onBroadcast);
    this.events.off('remote_audience', this.onRemoteAudience);
    for (const room of this.rooms.values()) {
      for (const connection of room) connection.ws.close(1001, 'Server shutting down');
    }
    this.rooms.clear();
    this.wss.close();
  }
}

// Refuses a WebSocket upgrade with a plain HTTP error.
function rejectUpgrade(socket, status, message) {
  const reason = { 400: 'Bad Request', 404: 'Not Found' }[status];
  socket.write(
    `HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\n` +
      `Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`,
  );
  socket.destroy();
}
