// Live reactions: a fan taps 🔥 👏 😮 or 😢 and every fan watching sees it float up.
//
// Fan-out cost grows with taps × fans, so taps are not sent one by one. Each match adds them up and
// sends one { type: 'reactions', counts } message a second at most (and nothing in a quiet second).
// A burst of 1,000 taps in a second is still one message per fan. Nothing is stored: a reaction
// only matters in the moment, so a fan who reconnects does not get old ones replayed.
//
// Logged-in fans only, at most 5 taps per 3 s each (a sliding window, the same as chat).

import { HttpError } from '../utils/HttpError.js';
import { SlidingWindowLimiter } from '../utils/slidingWindowLimiter.js';
import { getMatchOrThrow } from './match.service.js';
import { matchEvents } from './matchEvents.js';

export const REACTIONS = ['fire', 'clap', 'wow', 'sad'];
export const REACTION_RATE_LIMIT = 5;
export const REACTION_RATE_WINDOW_MS = 3_000;
const FLUSH_EVERY_MS = 1_000;

export class ReactionService {
  constructor({ events = matchEvents, flushEveryMs = FLUSH_EVERY_MS, now = Date.now } = {}) {
    this.events = events;
    this.flushEveryMs = flushEveryMs;
    this.limiter = new SlidingWindowLimiter({ limit: REACTION_RATE_LIMIT, windowMs: REACTION_RATE_WINDOW_MS, now });
    this.pending = new Map(); // matchId → { fire: n, … } since the last flush
    this.timer = null;
  }

  react(matchId, user, reaction) {
    const match = getMatchOrThrow(matchId);
    const quota = this.limiter.tryConsume(user.id);
    if (!quota.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(quota.retryAfterMs / 1000));
      throw new HttpError(429, `Easy! ${REACTION_RATE_LIMIT} reactions every ${REACTION_RATE_WINDOW_MS / 1000} seconds.`, undefined, {
        headers: { 'Retry-After': String(retryAfterSeconds) },
        extra: { retryAfterSeconds },
      });
    }
    const counts = this.pending.get(match.id) ?? {};
    counts[reaction] = (counts[reaction] ?? 0) + 1;
    this.pending.set(match.id, counts);
    this.schedule();
  }

  schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.flushEveryMs);
    this.timer.unref?.();
  }

  // Sends each match's taps since the last flush as one message.
  flush() {
    const pending = this.pending;
    this.pending = new Map();
    for (const [matchId, counts] of pending) {
      this.events.emit('broadcast', { matchId, message: { type: 'reactions', matchId, counts } });
    }
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    this.pending = new Map();
  }
}
