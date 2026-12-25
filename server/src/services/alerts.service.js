// Wicket alerts: a push notification to fans who asked for one, even when the app is closed.
//
// - Opt-in only, and only for logged-in fans (at most MAX_DEVICES_PER_FAN devices each).
// - The demo match loses a wicket about every minute, so each device gets at most one alert per
//   `minGapMs` (10 minutes by default); wickets in between are skipped for that device.
// - Sent in the background from the simulator's 'ball' event, after the ball is stored, so it never
//   delays the live feed; a push service that is slow or down only affects the alerts.
// - Only push services of real browsers are accepted as endpoints, so the server cannot be used to
//   send requests to any other address.
// - A subscription the push service reports gone (404/410) is deleted.

import { sendNotification } from 'web-push';
import { AlertSubscription } from '../models/AlertSubscription.js';
import { HttpError } from '../utils/HttpError.js';
import { templateLine } from './commentaryTemplates.js';
import { matchEvents } from './matchEvents.js';
import { findMatch } from './match.service.js';

export const MAX_DEVICES_PER_FAN = 5;
const SEND_IN_PARALLEL = 20;
const MAX_PER_WICKET = 2000; // a bound for one wicket's sending; the rest wait for the next wicket
const ALERT_TTL_SECONDS = 300; // an alert that cannot be delivered within 5 minutes is old news

// Chrome/Edge/Android (FCM), Firefox (Mozilla), Windows (WNS) and Safari/iOS (Apple).
const PUSH_SERVICE_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/];

export function isPushServiceUrl(endpoint) {
  const { hostname, protocol } = new URL(endpoint);
  return protocol === 'https:' && PUSH_SERVICE_HOSTS.some((pattern) => pattern.test(hostname));
}

// The notification for a wicket ball, e.g. title "WICKET · Kolkata Comets 50/3 (4.5 ov)" and the
// ball's line ("Bowled him! Yash Malhotra gets through Farhan Ali. …"). Only stored ball data.
export function wicketAlert(ball, match) {
  const { runs, wickets, overs } = ball.scoreAfter;
  return {
    title: `WICKET · ${ball.battingTeam} ${runs}/${wickets} (${overs} ov)`,
    body: templateLine(ball, match),
    url: `/match/${ball.matchId}`,
    tag: `wicket-${ball.matchId}`,
  };
}

export class AlertService {
  constructor({ publicKey = '', privateKey = '', subject = '', minGapMs = 10 * 60_000, send = sendNotification, events = matchEvents, now = Date.now } = {}) {
    this.vapid = { publicKey, privateKey, subject };
    this.minGapMs = minGapMs;
    this.send = send;
    this.events = events;
    this.now = now;
    this.queue = Promise.resolve();
    this.counts = { wickets: 0, sent: 0, skippedRecentlyAlerted: 0, expired: 0, failed: 0 };
    this.onBall = (ball) => this.handleBall(ball);
  }

  get enabled() {
    return Boolean(this.vapid.publicKey && this.vapid.privateKey && this.vapid.subject);
  }

  // What the app needs to offer alerts (the public key is public by design).
  describe() {
    return { enabled: this.enabled, publicKey: this.enabled ? this.vapid.publicKey : null, minGapMinutes: Math.round(this.minGapMs / 60_000) };
  }

  start() {
    this.events.on('ball', this.onBall);
  }

  async stop() {
    this.events.off('ball', this.onBall);
    await this.idle();
  }

  idle() {
    return this.queue;
  }

  status() {
    return { enabled: this.enabled, ...this.counts };
  }

  async subscribe(matchId, user, { endpoint, keys }) {
    if (!this.enabled) throw new HttpError(503, 'Wicket alerts are not available right now');
    if (!isPushServiceUrl(endpoint)) throw new HttpError(400, 'This is not a browser push address');

    const otherDevices = await AlertSubscription.countDocuments({ matchId, userId: user.id, endpoint: { $ne: endpoint } });
    if (otherDevices >= MAX_DEVICES_PER_FAN) {
      throw new HttpError(409, `Wicket alerts are already on for ${MAX_DEVICES_PER_FAN} of your devices; turn them off on one first`);
    }
    // Same browser again (the app renews its subscription on each visit): update it, keep its timing.
    await AlertSubscription.updateOne(
      { matchId, endpoint },
      { $set: { userId: user.id, keys: { p256dh: keys.p256dh, auth: keys.auth } }, $setOnInsert: { lastAlertAt: null } },
      { upsert: true },
    );
  }

  async unsubscribe(matchId, user, endpoint) {
    await AlertSubscription.deleteOne({ matchId, endpoint, userId: user.id });
  }

  handleBall(ball) {
    if (!this.enabled || !ball.wicket) return;
    // One wicket at a time, in order; a failure is logged and never reaches the simulator.
    this.queue = this.queue
      .then(() => this.alertWicket(ball))
      .catch((error) => console.warn('[alerts] wicket alert failed:', error.message));
  }

  async alertWicket(ball) {
    const match = findMatch(ball.matchId);
    if (!match) return;
    this.counts.wickets += 1;
    const sentAt = new Date(this.now());
    const cutoff = new Date(sentAt.getTime() - this.minGapMs);
    const due = await AlertSubscription.find({ matchId: ball.matchId, $or: [{ lastAlertAt: null }, { lastAlertAt: { $lte: cutoff } }] })
      .limit(MAX_PER_WICKET)
      .lean();
    const total = await AlertSubscription.countDocuments({ matchId: ball.matchId });
    this.counts.skippedRecentlyAlerted += total - due.length;
    if (due.length === 0) return;

    // Marked before sending, so a device is never alerted twice for the same gap.
    await AlertSubscription.updateMany({ _id: { $in: due.map((sub) => sub._id) } }, { $set: { lastAlertAt: sentAt } });

    const payload = JSON.stringify(wicketAlert(ball, match));
    const options = { vapidDetails: this.vapid, TTL: ALERT_TTL_SECONDS, urgency: 'high', topic: 'wicket', timeout: 10_000 };
    const gone = [];
    for (let i = 0; i < due.length; i += SEND_IN_PARALLEL) {
      const batch = due.slice(i, i + SEND_IN_PARALLEL);
      const results = await Promise.allSettled(batch.map((sub) => this.send({ endpoint: sub.endpoint, keys: sub.keys }, payload, options)));
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') this.counts.sent += 1;
        else if ([404, 410].includes(result.reason?.statusCode)) gone.push(batch[index]._id);
        else {
          this.counts.failed += 1;
          console.warn(`[alerts] push failed (${result.reason?.statusCode ?? result.reason?.message ?? 'unknown'})`);
        }
      });
    }
    if (gone.length > 0) {
      await AlertSubscription.deleteMany({ _id: { $in: gone } });
      this.counts.expired += gone.length;
    }
  }
}
