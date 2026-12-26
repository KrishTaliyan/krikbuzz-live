import { EventEmitter } from 'node:events';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Ball } from '../src/models/Ball.js';
import { Prediction } from '../src/models/Prediction.js';
import {
  bucketForRuns,
  decideOver,
  getLeaderboard,
  nextPredictableOver,
  pointsFor,
  wicketPointsFor,
  predictionWindow,
  scorePendingPredictions,
} from '../src/services/prediction.service.js';
import { ballSettlesAnOver, PredictionScorer } from '../src/services/predictionScorer.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { ensureIndexes } from '../src/config/database.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';
import { createSeededRandom } from './helpers/seededRandom.js';

const OVERS = DEMO_MATCH.oversPerInnings;
let events;
let simulator;
let app;

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);

beforeEach(async () => {
  await clearTestDatabase();
  events = new EventEmitter();
  // Not started: tests bowl deliveries explicitly so they know exactly what exists.
  simulator = new MatchSimulator({ match: DEMO_MATCH, random: createSeededRandom(21), events });
  await simulator.init();
  app = createApp({ simulators: new Map([['demo', simulator]]) });
});

let fanNumber = 0;
async function signupFan(name) {
  fanNumber += 1;
  const response = await request(app)
    .post('/api/auth/signup')
    .send({ name, email: `fan${fanNumber}@example.com`, password: 'fan-pass-123' });
  expect(response.status).toBe(201);
  return { token: response.body.token, id: response.body.user.id, name };
}

const predict = (token, body) =>
  request(app).post('/api/matches/demo/predictions').set('Authorization', `Bearer ${token}`).send(body);

const currentInnings = () => simulator.scoreboard.innings[simulator.scoreboard.currentInnings - 1];

async function bowlUntil(condition, maxBalls = 600) {
  for (let i = 0; i < maxBalls && !condition(); i += 1) await simulator.simulateNextBall();
  if (!condition()) throw new Error('Condition never became true');
}

// True once over `over` of `innings` (game 1) can no longer receive balls.
const overIsFinished = (innings, over) => () =>
  simulator.scoreboard.game > 1 ||
  simulator.scoreboard.currentInnings > innings ||
  Boolean(simulator.scoreboard.result) ||
  currentInnings().legalBalls >= (over + 1) * 6;

// Runs in one over, added up from the public ball feed (independently of the scorer's query).
async function runsInOver(innings, over) {
  const { body } = await request(app).get('/api/matches/demo/balls?since=0');
  return body.balls
    .filter((ball) => ball.game === 1 && ball.innings === innings && ball.over === over)
    .reduce((total, ball) => total + ball.runs + ball.extras, 0);
}

// A minimal stored ball for the pure-function tests.
function storedBall({ game = 1, innings = 1, over = 0, runs = 0, wickets = 0, legalBalls = 0, target = null }) {
  return { game, innings, over, scoreAfter: { runs, wickets, legalBalls, target } };
}

describe('prediction rules', () => {
  it('puts the runs of an over into the right bucket', () => {
    expect([0, 5, 6, 10, 11, 24].map(bucketForRuns)).toEqual(['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
  });

  it('gives 10 for the right bucket, 3 when the over misses it by 1 or 2 runs, and 0 otherwise', () => {
    for (const [bucket, runs] of [['0-5', 0], ['0-5', 5], ['6-10', 6], ['6-10', 10], ['11+', 11], ['11+', 30]]) {
      expect(pointsFor(bucket, runs)).toBe(10);
    }
    expect(pointsFor('0-5', 6)).toBe(3);
    expect(pointsFor('0-5', 7)).toBe(3);
    expect(pointsFor('0-5', 8)).toBe(0);
    expect(pointsFor('6-10', 4)).toBe(3);
    expect(pointsFor('6-10', 12)).toBe(3);
    expect(pointsFor('11+', 9)).toBe(3);
    expect(pointsFor('11+', 8)).toBe(0);
  });

  it('never pays the middle bucket for a far miss (always picking 6–10 can score 0)', () => {
    expect(pointsFor('6-10', 0)).toBe(0);
    expect(pointsFor('6-10', 3)).toBe(0);
    expect(pointsFor('6-10', 13)).toBe(0);
    expect(pointsFor('6-10', 20)).toBe(0);
  });

  it('pays a wicket call: 8 for a right "yes", 2 for a right "no", 0 when wrong', () => {
    expect(wicketPointsFor('yes', 1)).toBe(8);
    expect(wicketPointsFor('yes', 2)).toBe(8);
    expect(wicketPointsFor('yes', 0)).toBe(0);
    expect(wicketPointsFor('no', 0)).toBe(2);
    expect(wicketPointsFor('no', 1)).toBe(0);
  });

  it('locks an over from its first delivery', () => {
    expect(predictionWindow(null, OVERS)).toEqual({ game: 1, innings: 1, lastStartedOver: -1 });
    // Over 7 in progress (7.3): overs 0-7 are locked.
    expect(predictionWindow(storedBall({ game: 3, over: 7, legalBalls: 45 }), OVERS)).toEqual({
      game: 3,
      innings: 1,
      lastStartedOver: 7,
    });
    // Over 7 just finished (8.0): over 8 is still open.
    expect(predictionWindow(storedBall({ game: 3, over: 7, legalBalls: 48 }), OVERS).lastStartedOver).toBe(7);
    // A wide opened over 8 (still 48 legal balls): over 8 has started, so it is locked.
    expect(predictionWindow(storedBall({ game: 3, over: 8, legalBalls: 48 }), OVERS).lastStartedOver).toBe(8);
  });

  it('moves to the second innings and then to the next game when an innings ends', () => {
    const allOut = storedBall({ game: 2, over: 15, wickets: 10, legalBalls: 93, runs: 120 });
    const oversUsed = storedBall({ game: 2, over: 19, legalBalls: 120, runs: 170 });
    const chaseWon = storedBall({ game: 2, innings: 2, over: 17, legalBalls: 105, runs: 171, target: 171 });
    expect(predictionWindow(allOut, OVERS)).toEqual({ game: 2, innings: 2, lastStartedOver: -1 });
    expect(predictionWindow(oversUsed, OVERS)).toEqual({ game: 2, innings: 2, lastStartedOver: -1 });
    expect(predictionWindow(chaseWon, OVERS)).toEqual({ game: 3, innings: 1, lastStartedOver: -1 });
  });

  it('offers the over after the one being bowled', () => {
    expect(nextPredictableOver(null, OVERS)).toEqual({ game: 1, innings: 1, over: 0 });
    expect(nextPredictableOver(storedBall({ over: 7, legalBalls: 45 }), OVERS)).toEqual({ game: 1, innings: 1, over: 8 });
    // During the last over of the first innings, the second innings' first over is next.
    expect(nextPredictableOver(storedBall({ over: 19, legalBalls: 115 }), OVERS)).toEqual({ game: 1, innings: 2, over: 0 });
    // During the last over of the game there is nothing left to predict until the next game.
    expect(nextPredictableOver(storedBall({ innings: 2, over: 19, legalBalls: 115, target: 300 }), OVERS)).toBeNull();
  });

  it('decides an over from its stored balls', () => {
    const target = { game: 1, innings: 1, over: 4 };
    const legal = (runs, extras = 0) => ({ runs, extras, extraType: extras ? 'bye' : null });
    const sixBalls = [legal(4), legal(0), { runs: 0, extras: 1, extraType: 'wide' }, legal(1), legal(0, 2), legal(6), { ...legal(0), wicket: true }];
    const during = storedBall({ over: 4, legalBalls: 28 });

    // 6 legal balls (the wide does not count) → complete; all runs count, including extras.
    expect(decideOver(target, sixBalls, storedBall({ over: 4, legalBalls: 30 }), OVERS)).toEqual({
      status: 'complete',
      runs: 14,
      bucket: '11+',
      wickets: 1,
    });
    expect(decideOver(target, sixBalls.slice(0, 5), during, OVERS)).toEqual({ status: 'pending' });
    // All out part-way through the over: the over ends there and is scored on its runs.
    const allOut = storedBall({ over: 4, legalBalls: 27, wickets: 10 });
    expect(decideOver(target, [legal(1), legal(2), legal(0)], allOut, OVERS)).toEqual({
      status: 'complete',
      runs: 3,
      bucket: '0-5',
      wickets: 0,
    });
    // The innings ended before the over began: nobody can be right or wrong.
    expect(decideOver({ ...target, over: 9 }, [], allOut, OVERS)).toEqual({ status: 'void' });
    // Not bowled yet and the innings is still going: wait.
    expect(decideOver({ ...target, over: 9 }, [], during, OVERS)).toEqual({ status: 'pending' });
  });

  it('recognises the balls that finish an over or an innings', () => {
    const ball = (extraType, legalBalls, extra = {}) => ({ extraType, scoreAfter: { runs: 0, wickets: 0, legalBalls, target: null, ...extra } });
    expect(ballSettlesAnOver(ball(null, 12), OVERS)).toBe(true);
    expect(ballSettlesAnOver(ball(null, 13), OVERS)).toBe(false);
    // A wide straight after the sixth legal ball belongs to the next over.
    expect(ballSettlesAnOver(ball('wide', 12), OVERS)).toBe(false);
    expect(ballSettlesAnOver(ball(null, 15, { wickets: 10 }), OVERS)).toBe(true);
  });
});

describe('POST /api/matches/:id/predictions', () => {
  it('requires a logged-in fan', async () => {
    const response = await request(app).post('/api/matches/demo/predictions').send({ innings: 1, over: 0, bucket: '0-5' });
    expect(response.status).toBe(401);
  });

  it.each([
    ['an unknown bucket', { innings: 1, over: 2, bucket: '7-9' }],
    ['innings 3', { innings: 3, over: 2, bucket: '0-5' }],
    ['a negative over', { innings: 1, over: -1, bucket: '0-5' }],
    ['a fractional over', { innings: 1, over: 1.5, bucket: '0-5' }],
    ['an over past the 20th', { innings: 1, over: 20, bucket: '0-5' }],
    ['a missing bucket', { innings: 1, over: 2 }],
  ])('rejects %s with 400', async (_label, body) => {
    const fan = await signupFan('Validator');
    const response = await predict(fan.token, body);
    expect(response.status).toBe(400);
    expect(await Prediction.countDocuments()).toBe(0);
  });

  it('returns 404 for an unknown match', async () => {
    const fan = await signupFan('Lost Fan');
    const response = await request(app)
      .post('/api/matches/nope/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(response.status).toBe(404);
  });

  it('accepts a prediction for the next over and ties it to the current game', async () => {
    await simulator.simulateNextBall(); // over 0 has started
    const fan = await signupFan('Early Bird');
    const response = await predict(fan.token, { innings: 1, over: 1, bucket: '6-10' });

    expect(response.status).toBe(201);
    expect(response.body.prediction).toMatchObject({
      matchId: 'demo',
      game: 1,
      innings: 1,
      over: 1,
      bucket: '6-10',
      status: 'pending',
      points: null,
    });
  });

  it('locks an over once its first ball has been bowled', async () => {
    const fan = await signupFan('Late Larry');
    await bowlUntil(() => currentInnings().legalBalls > 6); // over 1 is in progress

    const current = await predict(fan.token, { innings: 1, over: 1, bucket: '0-5' });
    expect(current.status).toBe(409);
    expect(current.body.error).toMatch(/locked/);
    expect((await predict(fan.token, { innings: 1, over: 0, bucket: '0-5' })).status).toBe(409);
    expect((await predict(fan.token, { innings: 1, over: 2, bucket: '0-5' })).status).toBe(201);
  });

  it('refuses overs of an innings that is already over', async () => {
    const fan = await signupFan('Too Late');
    await bowlUntil(() => simulator.scoreboard.currentInnings === 2);
    const response = await predict(fan.token, { innings: 1, over: 19, bucket: '0-5' });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/already over/);
  });

  it('allows one prediction per fan per over', async () => {
    const fan = await signupFan('Twice Tina');
    const other = await signupFan('Other Fan');

    expect((await predict(fan.token, { innings: 1, over: 3, bucket: '0-5' })).status).toBe(201);
    const again = await predict(fan.token, { innings: 1, over: 3, bucket: '11+' });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already predicted/);
    // Another fan, or another over, is fine.
    expect((await predict(other.token, { innings: 1, over: 3, bucket: '11+' })).status).toBe(201);
    expect((await predict(fan.token, { innings: 1, over: 4, bucket: '11+' })).status).toBe(201);
  });

  it('stores exactly one prediction when the same fan sends many requests at once', async () => {
    const fan = await signupFan('Spammy Sam');
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) => predict(fan.token, { innings: 1, over: 5, bucket: ['0-5', '6-10', '11+'][i % 3] })),
    );

    expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.status === 409)).toHaveLength(9);
    expect(await Prediction.countDocuments({ userId: fan.id, over: 5 })).toBe(1);
  });

  it('ignores points or status sent by the client', async () => {
    const fan = await signupFan('Cheeky Chen');
    const response = await predict(fan.token, { innings: 1, over: 2, bucket: '0-5', points: 999, status: 'scored' });

    expect(response.status).toBe(201);
    const stored = await Prediction.findOne({ userId: fan.id }).lean();
    expect(stored).toMatchObject({ status: 'pending', points: null });
  });
});

describe('scoring and the leaderboard', () => {
  it('scores every prediction from the stored balls once the over is complete', async () => {
    const fans = await Promise.all(['Asha', 'Bilal', 'Chitra'].map(signupFan));
    const buckets = ['0-5', '6-10', '11+'];
    for (const [i, fan] of fans.entries()) {
      expect((await predict(fan.token, { innings: 1, over: 2, bucket: buckets[i] })).status).toBe(201);
    }

    // Five legal balls into over 2: not decided yet.
    await bowlUntil(() => currentInnings().legalBalls >= 17);
    expect(await scorePendingPredictions('demo')).toEqual([]);
    expect(await Prediction.countDocuments({ status: 'pending' })).toBe(3);

    await bowlUntil(overIsFinished(1, 2));
    const runs = await runsInOver(1, 2);
    const actual = bucketForRuns(runs);
    const settled = await scorePendingPredictions('demo');
    expect(settled).toEqual([{ game: 1, innings: 1, over: 2, status: 'complete', runs, bucket: actual, wickets: expect.any(Number) }]);

    for (const [i, fan] of fans.entries()) {
      const stored = await Prediction.findOne({ userId: fan.id }).lean();
      expect(stored).toMatchObject({ status: 'scored', actualRuns: runs, actualBucket: actual, points: pointsFor(buckets[i], runs) });
    }

    // Running the scorer again changes nothing.
    expect(await scorePendingPredictions('demo')).toEqual([]);
    const { leaderboard } = await getLeaderboard('demo');
    expect(leaderboard.map((entry) => entry.points).sort((a, b) => b - a)).toEqual(
      buckets.map((bucket) => pointsFor(bucket, runs)).sort((a, b) => b - a),
    );
  });

  it('ranks fans by total points, sharing a rank on a tie, and shows a signed-in fan their own place', async () => {
    const [a, b, c] = await Promise.all(['Ravi', 'Sana', 'Tom'].map(signupFan));
    // Ravi and Sana predict the same, so they must tie; Tom differs on over 0.
    await bowlUntil(overIsFinished(1, 1));
    const runsOver0 = await runsInOver(1, 0);
    const runsOver1 = await runsInOver(1, 1);
    // Overs 0 and 1 are already bowled, so the scores are written straight to the database
    // (exactly what the scorer would have stored) to set up a known leaderboard.
    const exact0 = bucketForRuns(runsOver0);
    const wrong0 = exact0 === '11+' ? '0-5' : '11+';
    const rows = [
      [a, 0, exact0],
      [b, 0, exact0],
      [c, 0, wrong0],
      [a, 1, bucketForRuns(runsOver1)],
      [b, 1, bucketForRuns(runsOver1)],
    ];
    await Prediction.insertMany(
      rows.map(([fan, over, bucket]) => ({ matchId: 'demo', userId: fan.id, game: 1, innings: 1, over, bucket })),
    );
    await scorePendingPredictions('demo');

    const response = await request(app).get('/api/matches/demo/leaderboard').set('Authorization', `Bearer ${c.token}`);
    expect(response.status).toBe(200);
    const { leaderboard, me, players } = response.body;
    expect(players).toBe(3);
    expect(leaderboard.map(({ name, rank, points }) => ({ name, rank, points }))).toEqual([
      { name: 'Ravi', rank: 1, points: 20 },
      { name: 'Sana', rank: 1, points: 20 },
      { name: 'Tom', rank: 3, points: pointsFor(wrong0, runsOver0) },
    ]);
    expect(leaderboard[0]).toMatchObject({ predictions: 2, exact: 2, close: 0 });
    expect(me).toMatchObject({ name: 'Tom', rank: 3 });
  });

  it('is public: works without a token, and treats a bad token as anonymous', async () => {
    const anonymous = await request(app).get('/api/matches/demo/leaderboard');
    expect(anonymous.status).toBe(200);
    expect(anonymous.body).toEqual({ matchId: 'demo', players: 0, leaderboard: [], me: null });

    const stale = await request(app).get('/api/matches/demo/leaderboard').set('Authorization', 'Bearer not-a-real-token');
    expect(stale.status).toBe(200);
    expect(stale.body.me).toBeNull();
  });

  it('settles a prediction that reached the database after its over was scored', async () => {
    const fan = await signupFan('Slow Network');
    await bowlUntil(overIsFinished(1, 0));
    await scorePendingPredictions('demo');
    // As if the insert had been delayed: accepted before over 0 began, stored after it ended.
    await Prediction.create({ matchId: 'demo', userId: fan.id, game: 1, innings: 1, over: 0, bucket: '6-10' });

    await scorePendingPredictions('demo');
    const stored = await Prediction.findOne({ userId: fan.id }).lean();
    expect(stored.status).toBe('scored');
    expect(stored.actualRuns).toBe(await runsInOver(1, 0));
  });

  it('voids predictions for overs that were never bowled', async () => {
    const fan = await signupFan('Optimist');
    // Over 19 of the second innings is predicted during the first innings…
    expect((await predict(fan.token, { innings: 2, over: 19, bucket: '11+' })).status).toBe(201);
    // …and becomes void if the game ends without it (or is scored if it was bowled).
    await bowlUntil(() => Boolean(simulator.scoreboard.result), 1000);
    await scorePendingPredictions('demo');

    const stored = await Prediction.findOne({ userId: fan.id }).lean();
    const lastOverBowled = (await Ball.countDocuments({ game: 1, innings: 2, over: 19 })) > 0;
    expect(stored.status).toBe(lastOverBowled ? 'scored' : 'void');
    if (!lastOverBowled) expect(stored.points).toBe(0);
  });

  it('scores automatically after each over and broadcasts the leaderboard', async () => {
    const scorer = new PredictionScorer({ events });
    scorer.start();
    const broadcasts = [];
    events.on('broadcast', (event) => broadcasts.push(event));

    const fan = await signupFan('Live Lata');
    await simulator.simulateNextBall();
    expect((await predict(fan.token, { innings: 1, over: 1, bucket: '6-10' })).status).toBe(201);
    await bowlUntil(overIsFinished(1, 1));
    await scorer.idle();
    await scorer.stop();

    const stored = await Prediction.findOne({ userId: fan.id }).lean();
    expect(stored.status).toBe('scored');
    const message = broadcasts.find((b) => b.message.settledOvers.some((o) => o.over === 1))?.message;
    expect(message).toMatchObject({ type: 'leaderboard', players: 1 });
    expect(message).not.toHaveProperty('seq'); // only ball messages carry seq
    expect(message.leaderboard[0]).toMatchObject({ name: 'Live Lata', points: stored.points });
  });
});

describe('the wicket pick', () => {
  // Wickets in one over, counted from the public ball feed (independently of the scorer).
  async function wicketsInOver(innings, over) {
    const { body } = await request(app).get('/api/matches/demo/balls?since=0');
    return body.balls.filter((ball) => ball.game === 1 && ball.innings === innings && ball.over === over && ball.wicket).length;
  }

  it('takes a runs pick and a wicket call for the same over, but only one of each', async () => {
    const fan = await signupFan('Wicket Fan');
    expect((await predict(fan.token, { innings: 1, over: 3, bucket: '6-10' })).status).toBe(201);
    const call = await predict(fan.token, { innings: 1, over: 3, market: 'wicket', call: 'yes' });
    expect(call.status).toBe(201);
    expect(call.body.prediction).toMatchObject({ over: 3, market: 'wicket', call: 'yes', bucket: null, status: 'pending' });
    const again = await predict(fan.token, { innings: 1, over: 3, market: 'wicket', call: 'no' });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already made a wicket call for over 3/);
    expect((await predict(fan.token, { innings: 1, over: 3, bucket: '0-5' })).status).toBe(409);
  });

  it('rejects a wicket pick without a valid call, and keeps the runs contract unchanged', async () => {
    const fan = await signupFan('Strict Fan');
    const noCall = await predict(fan.token, { innings: 1, over: 3, market: 'wicket' });
    expect(noCall.status).toBe(400);
    expect(JSON.stringify(noCall.body)).toMatch(/call must be one of: yes, no/);
    expect((await predict(fan.token, { innings: 1, over: 3, market: 'wicket', call: 'maybe' })).status).toBe(400);
    expect((await predict(fan.token, { innings: 1, over: 3, market: 'toss', bucket: '0-5' })).status).toBe(400);
    const noBucket = await predict(fan.token, { innings: 1, over: 3 });
    expect(noBucket.status).toBe(400);
    expect(JSON.stringify(noBucket.body)).toMatch(/bucket must be one of: 0-5, 6-10, 11\+/);
    // The original request shape still works and is stored as a runs pick.
    const runs = await predict(fan.token, { innings: 1, over: 3, bucket: '11+' });
    expect(runs.status).toBe(201);
    expect(runs.body.prediction).toMatchObject({ market: 'runs', bucket: '11+', call: null });
  });

  it('locks the wicket pick at the first ball of the over, like the runs pick', async () => {
    const fan = await signupFan('Late Fan');
    await bowlUntil(() => currentInnings().legalBalls > 0);
    const late = await predict(fan.token, { innings: 1, over: 0, market: 'wicket', call: 'no' });
    expect(late.status).toBe(409);
  });

  it('scores both calls from the stored balls once the over is complete', async () => {
    const [bold, safe] = await Promise.all(['Bold Fan', 'Safe Fan'].map(signupFan));
    await predict(bold.token, { innings: 1, over: 2, market: 'wicket', call: 'yes' });
    await predict(safe.token, { innings: 1, over: 2, market: 'wicket', call: 'no' });
    await bowlUntil(overIsFinished(1, 2));
    const wickets = await wicketsInOver(1, 2);
    await scorePendingPredictions('demo');

    const boldPick = await Prediction.findOne({ userId: bold.id }).lean();
    const safePick = await Prediction.findOne({ userId: safe.id }).lean();
    expect(boldPick).toMatchObject({ status: 'scored', actualWickets: wickets, points: wickets > 0 ? 8 : 0 });
    expect(safePick).toMatchObject({ status: 'scored', actualWickets: wickets, points: wickets > 0 ? 0 : 2 });
  });

  it('scores a wicket over and a quiet over correctly (overs found by bowling)', async () => {
    // Bowl a whole innings, then predict nothing but check the scorer against overs with and without wickets.
    const fan = await signupFan('Every Over Fan');
    for (let over = 1; over < 8; over += 1) await predict(fan.token, { innings: 1, over, market: 'wicket', call: 'yes' });
    await bowlUntil(overIsFinished(1, 7));
    await scorePendingPredictions('demo');
    for (let over = 1; over < 8; over += 1) {
      const pick = await Prediction.findOne({ userId: fan.id, over }).lean();
      expect(pick.points).toBe((await wicketsInOver(1, over)) > 0 ? 8 : 0);
    }
  });

  it('drops the old one-pick-per-over index at startup so both picks fit', async () => {
    await Prediction.collection.createIndex({ matchId: 1, userId: 1, game: 1, innings: 1, over: 1 }, { unique: true });
    await ensureIndexes();
    const names = (await Prediction.collection.indexes()).map((index) => index.name);
    expect(names).not.toContain('matchId_1_userId_1_game_1_innings_1_over_1');
    expect(names).toContain('matchId_1_userId_1_game_1_innings_1_over_1_market_1');
  });
});

describe('GET /api/matches/:id/predictions', () => {
  it("returns only the signed-in fan's predictions and the over to predict next", async () => {
    const [me, someoneElse] = await Promise.all(['Me Myself', 'Someone Else'].map(signupFan));
    await predict(me.token, { innings: 1, over: 2, bucket: '0-5' });
    await predict(someoneElse.token, { innings: 1, over: 2, bucket: '11+' });
    await bowlUntil(() => currentInnings().legalBalls > 0);

    const response = await request(app).get('/api/matches/demo/predictions').set('Authorization', `Bearer ${me.token}`);
    expect(response.status).toBe(200);
    expect(response.body.predictions).toHaveLength(1);
    expect(response.body.predictions[0]).toMatchObject({ over: 2, bucket: '0-5' });
    expect(response.body.next).toEqual({ game: 1, innings: 1, over: 1 });
  });

  it('requires a logged-in fan', async () => {
    expect((await request(app).get('/api/matches/demo/predictions')).status).toBe(401);
  });
});
