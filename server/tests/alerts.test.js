import { EventEmitter } from 'node:events';
import request from 'supertest';
import { generateVAPIDKeys } from 'web-push';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AlertSubscription } from '../src/models/AlertSubscription.js';
import { AlertService, MAX_DEVICES_PER_FAN, isPushServiceUrl, wicketAlert } from '../src/services/alerts.service.js';
import { templateLine } from '../src/services/commentaryTemplates.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';
import { createSeededRandom } from './helpers/seededRandom.js';

const KEYS = generateVAPIDKeys();
const GAP_MS = 10 * 60_000;

let events;
let alerts;
let send;
let clock;
let app;
let simulator;

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);

function createAlerts(overrides = {}) {
  return new AlertService({ publicKey: KEYS.publicKey, privateKey: KEYS.privateKey, subject: 'https://krikbuzz.example', minGapMs: GAP_MS, send, events, now: () => clock, ...overrides });
}

beforeEach(async () => {
  await clearTestDatabase();
  events = new EventEmitter();
  clock = Date.parse('2026-12-25T18:00:00Z');
  send = vi.fn(async () => ({ statusCode: 201 }));
  alerts = createAlerts();
  alerts.start();
  app = createApp({ alerts });
  simulator = new MatchSimulator({ match: DEMO_MATCH, random: createSeededRandom(5), events });
  await simulator.init();
});

let fanNumber = 0;
async function signupFan() {
  fanNumber += 1;
  const response = await request(app).post('/api/auth/signup').send({ name: `Fan ${fanNumber}`, email: `alerts${fanNumber}@example.com`, password: 'fan-pass-123' });
  return { token: response.body.token, id: response.body.user.id };
}

const subscription = (device = 1, host = 'fcm.googleapis.com') => ({
  endpoint: `https://${host}/fcm/send/device-${device}`,
  keys: { p256dh: `B${'x'.repeat(86)}`, auth: 'a'.repeat(22) },
});
const subscribe = (fan, sub) => request(app).post('/api/matches/demo/alerts').set('Authorization', `Bearer ${fan.token}`).send({ subscription: sub });

// Bowls until `count` wickets have fallen; returns every ball bowled.
async function bowlUntilWickets(count) {
  const balls = [];
  while (balls.filter((ball) => ball.wicket).length < count) balls.push(await simulator.simulateNextBall());
  await alerts.idle();
  return balls;
}

describe('GET /api/matches/:id/alerts', () => {
  it('offers alerts with the public key when the server has its keys', async () => {
    const response = await request(app).get('/api/matches/demo/alerts');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ enabled: true, publicKey: KEYS.publicKey, minGapMinutes: 10 });
    expect(JSON.stringify(response.body)).not.toContain(KEYS.privateKey);
  });

  it('says alerts are off without the keys', async () => {
    const off = createApp({ alerts: new AlertService({}) });
    expect((await request(off).get('/api/matches/demo/alerts')).body).toEqual({ enabled: false, publicKey: null, minGapMinutes: 10 });
  });

  it('returns 404 for an unknown match', async () => {
    expect((await request(app).get('/api/matches/nope/alerts')).status).toBe(404);
  });
});

describe('POST /api/matches/:id/alerts', () => {
  it('needs a logged-in fan', async () => {
    const response = await request(app).post('/api/matches/demo/alerts').send({ subscription: subscription() });
    expect(response.status).toBe(401);
  });

  it('stores the subscription, once per browser', async () => {
    const fan = await signupFan();
    expect((await subscribe(fan, subscription(1))).status).toBe(201);
    expect((await subscribe(fan, subscription(1))).status).toBe(201); // the app renews it on each visit
    const stored = await AlertSubscription.find().lean();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ matchId: 'demo', endpoint: subscription(1).endpoint, lastAlertAt: null });
    expect(String(stored[0].userId)).toBe(fan.id);
  });

  it('rejects a malformed subscription (400)', async () => {
    const fan = await signupFan();
    expect((await subscribe(fan, { endpoint: 'http://fcm.googleapis.com/x', keys: subscription().keys })).status).toBe(400);
    expect((await subscribe(fan, { endpoint: subscription().endpoint, keys: { p256dh: 'short', auth: 'a'.repeat(22) } })).status).toBe(400);
    expect((await subscribe(fan, undefined)).status).toBe(400);
  });

  it('only accepts real browser push services, so the server cannot be pointed at other addresses', async () => {
    const fan = await signupFan();
    const response = await subscribe(fan, subscription(1, 'internal.example.com'));
    expect(response.status).toBe(400);
    expect(await AlertSubscription.countDocuments()).toBe(0);
    expect(isPushServiceUrl('https://fcm.googleapis.com/fcm/send/x')).toBe(true);
    expect(isPushServiceUrl('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushServiceUrl('https://web.push.apple.com/x')).toBe(true);
    expect(isPushServiceUrl('https://fcm.googleapis.com.evil.example/x')).toBe(false);
  });

  it(`allows ${MAX_DEVICES_PER_FAN} devices per fan`, async () => {
    const fan = await signupFan();
    for (let device = 1; device <= MAX_DEVICES_PER_FAN; device += 1) expect((await subscribe(fan, subscription(device))).status).toBe(201);
    expect((await subscribe(fan, subscription(99))).status).toBe(409);
    expect((await subscribe(fan, subscription(1))).status).toBe(201); // renewing an existing one is fine
  });

  it('answers 503 when alerts are off', async () => {
    const off = createApp({ alerts: new AlertService({}) });
    const fan = await signupFan();
    const response = await request(off).post('/api/matches/demo/alerts').set('Authorization', `Bearer ${fan.token}`).send({ subscription: subscription() });
    expect(response.status).toBe(503);
  });
});

describe('DELETE /api/matches/:id/alerts', () => {
  it("removes the fan's own subscription, and nobody else's", async () => {
    const owner = await signupFan();
    const other = await signupFan();
    await subscribe(owner, subscription(1));
    const endpoint = subscription(1).endpoint;

    const byOther = await request(app).delete('/api/matches/demo/alerts').set('Authorization', `Bearer ${other.token}`).send({ endpoint });
    expect(byOther.status).toBe(204);
    expect(await AlertSubscription.countDocuments()).toBe(1);

    const byOwner = await request(app).delete('/api/matches/demo/alerts').set('Authorization', `Bearer ${owner.token}`).send({ endpoint });
    expect(byOwner.status).toBe(204);
    expect(await AlertSubscription.countDocuments()).toBe(0);
  });
});

describe('sending wicket alerts', () => {
  it('sends one alert per subscribed device for a wicket, built only from the stored ball', async () => {
    const fan = await signupFan();
    await subscribe(fan, subscription(1));
    await subscribe(fan, subscription(2));

    const balls = await bowlUntilWickets(1);
    const wicket = balls.at(-1);
    expect(send).toHaveBeenCalledTimes(2);
    const [target, payload, options] = send.mock.calls[0];
    expect(target).toEqual({ endpoint: subscription(1).endpoint, keys: subscription(1).keys });
    const { runs, wickets, overs } = wicket.scoreAfter;
    expect(JSON.parse(payload)).toEqual({
      title: `WICKET · ${wicket.battingTeam} ${runs}/${wickets} (${overs} ov)`,
      body: templateLine(wicket, DEMO_MATCH),
      url: '/match/demo',
      tag: 'wicket-demo',
    });
    expect(JSON.parse(payload)).toEqual(wicketAlert(wicket, DEMO_MATCH));
    expect(options).toMatchObject({ vapidDetails: { publicKey: KEYS.publicKey, privateKey: KEYS.privateKey }, TTL: 300, urgency: 'high' });
    expect(alerts.status()).toMatchObject({ enabled: true, wickets: 1, sent: 2 });
  });

  it('sends nothing for balls without a wicket', async () => {
    const fan = await signupFan();
    await subscribe(fan, subscription(1));
    let ball;
    do {
      ball = await simulator.simulateNextBall();
      await alerts.idle();
      if (!ball.wicket) expect(send).not.toHaveBeenCalled();
    } while (!ball.wicket);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('alerts each device at most once every 10 minutes', async () => {
    const fan = await signupFan();
    await subscribe(fan, subscription(1));
    await bowlUntilWickets(1);
    expect(send).toHaveBeenCalledTimes(1);

    clock += GAP_MS - 1;
    await bowlUntilWickets(1);
    expect(send).toHaveBeenCalledTimes(1); // too soon: skipped
    expect(alerts.status().skippedRecentlyAlerted).toBe(1);

    clock += 1;
    await bowlUntilWickets(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('deletes a subscription the push service reports gone, and keeps one that failed for another reason', async () => {
    const fan = await signupFan();
    await subscribe(fan, subscription(1));
    await subscribe(fan, subscription(2));
    send.mockImplementation(async ({ endpoint }) => {
      const error = new Error('push failed');
      error.statusCode = endpoint.endsWith('device-1') ? 410 : 500;
      throw error;
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await bowlUntilWickets(1);
    warn.mockRestore();

    const left = await AlertSubscription.find().lean();
    expect(left.map((sub) => sub.endpoint)).toEqual([subscription(2).endpoint]);
    expect(alerts.status()).toMatchObject({ expired: 1, failed: 1, sent: 0 });
  });

  it('never throws into the ball event, even when sending blows up', async () => {
    const fan = await signupFan();
    await subscribe(fan, subscription(1));
    send.mockImplementation(() => {
      throw new Error('synchronous failure');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(bowlUntilWickets(2)).resolves.toBeDefined();
    warn.mockRestore();
    expect(simulator.lastSeq).toBeGreaterThan(0);
  });

  it('sends nothing when alerts are off', async () => {
    await alerts.stop();
    alerts = createAlerts({ publicKey: '', privateKey: '' });
    alerts.start();
    await AlertSubscription.create({ matchId: 'demo', userId: (await signupFan()).id, ...subscription(1) });
    await bowlUntilWickets(1);
    expect(send).not.toHaveBeenCalled();
  });

  it('shows its counts on /api/status', async () => {
    const fan = await signupFan();
    await subscribe(fan, subscription(1));
    await bowlUntilWickets(1);
    const response = await request(app).get('/api/status');
    expect(response.body.alerts).toMatchObject({ enabled: true, wickets: 1, sent: 1 });
  });
});
