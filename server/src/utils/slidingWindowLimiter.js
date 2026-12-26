// "At most `limit` actions per `windowMs` per key", e.g. 5 chat messages per user per 10 s.
//
// A sliding window: each key keeps the times of its recent actions, and an action is allowed only
// if fewer than `limit` of them are younger than the window. Unlike fixed buckets ("per calendar
// 10 s"), this cannot be beaten by sending 5 messages at the end of one bucket and 5 more at the
// start of the next.
//
// tryConsume() checks and records in one synchronous step, so in a single Node.js process two
// simultaneous requests can never both take the last slot. The state lives in memory: with
// several server instances (G1) it would move to Redis so the limit is shared.
export class SlidingWindowLimiter {
  constructor({ limit, windowMs, now = Date.now }) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.hits = new Map(); // key → times of recent actions, oldest first
    this.lastSweep = now();
  }

  tryConsume(key) {
    const now = this.now();
    this.sweep(now);
    const recent = (this.hits.get(key) ?? []).filter((time) => now - time < this.windowMs);

    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return { allowed: false, retryAfterMs: this.windowMs - (now - recent[0]) };
    }
    recent.push(now);
    this.hits.set(key, recent);
    return { allowed: true, remaining: this.limit - recent.length };
  }

  // Forgets one key's actions (e.g. a successful login clears that login's failed attempts).
  clear(key) {
    this.hits.delete(key);
  }

  // Forgets keys with no recent actions, at most once a minute, so memory does not grow with
  // every user who ever chatted.
  sweep(now) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [key, times] of this.hits) {
      if (times.every((time) => now - time >= this.windowMs)) this.hits.delete(key);
    }
  }
}
