import { EventEmitter } from 'node:events';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ensureDemoUsers } from '../src/services/demoUsers.service.js';
import { Ball } from '../src/models/Ball.js';
import { dropDeletedGameFragment } from '../src/services/match.service.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';
import { createSeededRandom } from './helpers/seededRandom.js';

let simulator;
let app;

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);

beforeEach(async () => {
  await clearTestDatabase();
  // Not started: tests bowl deliveries explicitly so they know exactly what exists.
  simulator = new MatchSimulator({ match: DEMO_MATCH, random: createSeededRandom(99), events: new EventEmitter() });
  await simulator.init();
  app = createApp({ simulators: new Map([['demo', simulator]]) });
});

async function bowl(count) {
  for (let i = 0; i < count; i += 1) await simulator.simulateNextBall();
}

describe('GET /api/matches', () => {
  it('lists the demo match with its latest score', async () => {
    await bowl(8);
    const response = await request(app).get('/api/matches');

    expect(response.status).toBe(200);
    expect(response.body.matches).toHaveLength(1);
    expect(response.body.matches[0]).toMatchObject({
      id: 'demo',
      status: 'live',
      teams: [
        { code: 'BLZ', name: 'Bengaluru Blazers' },
        { code: 'KOC', name: 'Kolkata Comets' },
      ],
      latest: { seq: 8, game: 1, innings: 1 },
    });
  });

  it('works before the first ball is bowled', async () => {
    const response = await request(app).get('/api/matches');
    expect(response.status).toBe(200);
    expect(response.body.matches[0].latest).toBeNull();
  });
});

describe('GET /api/matches/:id', () => {
  it('returns a scoreboard calculated from the stored balls', async () => {
    await bowl(14);
    const response = await request(app).get('/api/matches/demo');

    expect(response.status).toBe(200);
    expect(response.body.match.id).toBe('demo');
    expect(response.body.scoreboard).toEqual(JSON.parse(JSON.stringify(simulator.scoreboard)));
    expect(response.body.recentBalls.map((b) => b.seq)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  });

  it('returns 404 for an unknown match', async () => {
    const response = await request(app).get('/api/matches/not-a-match');
    expect(response.status).toBe(404);
  });

  it('reads the whole game once per ball, however many fans load the page at the same time', async () => {
    await bowl(14);
    const find = vi.spyOn(Ball, 'find');
    const responses = await Promise.all(Array.from({ length: 20 }, () => request(app).get('/api/matches/demo')));
    const wholeGameReads = find.mock.calls.filter(([filter]) => filter.game !== undefined).length;
    find.mockRestore();

    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(wholeGameReads).toBe(1);
    expect(new Set(responses.map((response) => JSON.stringify(response.body))).size).toBe(1);
    expect(responses[0].body.scoreboard).toEqual(JSON.parse(JSON.stringify(simulator.scoreboard)));
  });

  it('shows a new ball straight away', async () => {
    await bowl(5);
    await request(app).get('/api/matches/demo');
    await bowl(1);
    const response = await request(app).get('/api/matches/demo');
    expect(response.body.scoreboard).toEqual(JSON.parse(JSON.stringify(simulator.scoreboard)));
    expect(response.body.scoreboard.lastSeq).toBe(6);
    expect(response.body.recentBalls.at(-1).seq).toBe(6);
  });

  it('shows a commentary line saved after the scoreboard was built', async () => {
    await bowl(3);
    await request(app).get('/api/matches/demo');
    await Ball.updateOne({ seq: 3 }, { $set: { commentary: 'A late line', commentarySource: 'template' } });
    const response = await request(app).get('/api/matches/demo');
    expect(response.body.recentBalls.at(-1)).toMatchObject({ seq: 3, commentary: 'A late line', commentarySource: 'template' });
  });

  it('never serves an old scoreboard after the database is emptied and refilled with the same seqs', async () => {
    await bowl(6);
    const before = await request(app).get('/api/matches/demo');
    await clearTestDatabase();
    const other = new MatchSimulator({ match: DEMO_MATCH, random: createSeededRandom(7), events: new EventEmitter() });
    await other.init();
    for (let i = 0; i < 6; i += 1) await other.simulateNextBall();

    const after = await request(app).get('/api/matches/demo');
    expect(after.body.scoreboard).toEqual(JSON.parse(JSON.stringify(other.scoreboard)));
    expect(after.body.scoreboard).not.toEqual(before.body.scoreboard);
  });

  it('does not keep a failed read: the next page load tries again', async () => {
    await bowl(4);
    const realFind = Ball.find.bind(Ball);
    const find = vi.spyOn(Ball, 'find').mockImplementation((filter, ...rest) =>
      filter.game !== undefined ? { sort: () => ({ lean: () => Promise.reject(new Error('database unreachable')) }) } : realFind(filter, ...rest),
    );
    expect((await request(app).get('/api/matches/demo')).status).toBe(500);
    find.mockRestore();

    const response = await request(app).get('/api/matches/demo');
    expect(response.status).toBe(200);
    expect(response.body.scoreboard).toEqual(JSON.parse(JSON.stringify(simulator.scoreboard)));
  });
});

describe('GET /api/matches/:id/balls?since=<seq>', () => {
  beforeEach(() => bowl(10));

  it('returns every ball after `since`, in ascending seq order', async () => {
    const response = await request(app).get('/api/matches/demo/balls?since=4');

    expect(response.status).toBe(200);
    expect(response.body.balls.map((b) => b.seq)).toEqual([5, 6, 7, 8, 9, 10]);
  });

  it('returns all balls when `since` is 0 or missing', async () => {
    const withZero = await request(app).get('/api/matches/demo/balls?since=0');
    const withoutSince = await request(app).get('/api/matches/demo/balls');

    expect(withZero.body.balls).toHaveLength(10);
    expect(withoutSince.body.balls).toEqual(withZero.body.balls);
  });

  it('never returns a list with a gap inside it, even if an old game is deleted mid-read', async () => {
    // Simulates what a read sees when the balls before seq 7 are deleted while it is in progress:
    // only the unbroken run up to the newest ball is returned.
    await Ball.deleteMany({ matchId: 'demo', seq: { $gte: 3, $lte: 6 } });

    const response = await request(app).get('/api/matches/demo/balls?since=0');

    expect(response.body.balls.map((b) => b.seq)).toEqual([7, 8, 9, 10]);
  });

  it('returns an empty list when the client is already up to date', async () => {
    const response = await request(app).get('/api/matches/demo/balls?since=10');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ balls: [] });
  });

  it('includes everything needed to rebuild the scoreboard in each ball', async () => {
    const response = await request(app).get('/api/matches/demo/balls?since=0');
    expect(Object.keys(response.body.balls[0]).sort()).toEqual(
      [
        'ball',
        'batter',
        'battingTeam',
        'bowler',
        'bowlingTeam',
        'commentary',
        'commentarySource',
        'createdAt',
        'dismissedBatter',
        'extraType',
        'extras',
        'freeHit',
        'game',
        'innings',
        'matchId',
        'nonStriker',
        'over',
        'runs',
        'scoreAfter',
        'seq',
        'wicket',
        'wicketType',
      ].sort(),
    );
  });

  it.each(['-1', 'abc', '1.5'])('rejects since=%s with 400', async (since) => {
    const response = await request(app).get(`/api/matches/demo/balls?since=${since}`);
    expect(response.status).toBe(400);
  });

  it('returns 404 for an unknown match', async () => {
    const response = await request(app).get('/api/matches/nope/balls?since=0');
    expect(response.status).toBe(404);
  });
});

describe('POST /api/matches/:id/simulate (admin only)', () => {
  const admin = { name: 'Demo Admin', email: 'admin@example.com', password: 'admin-pass-123', role: 'admin' };

  async function tokenFor(email, password) {
    const response = await request(app).post('/api/auth/login').send({ email, password });
    return response.body.token;
  }

  it('lets an admin bowl extra deliveries immediately', async () => {
    await ensureDemoUsers([admin]);
    const token = await tokenFor(admin.email, admin.password);

    const response = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ count: 3 });

    expect(response.status).toBe(201);
    expect(response.body.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
  });

  it('bowls one delivery when no body is sent', async () => {
    await ensureDemoUsers([admin]);
    const token = await tokenFor(admin.email, admin.password);

    const response = await request(app).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(201);
    expect(response.body.balls).toHaveLength(1);
  });

  it('forbids fans (403) and anonymous users (401)', async () => {
    const signup = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'Fan', email: 'fan@example.com', password: 'fan-pass-123' });

    const asFan = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send({});
    const anonymous = await request(app).post('/api/matches/demo/simulate').send({});

    expect(asFan.status).toBe(403);
    expect(anonymous.status).toBe(401);
  });

  it.each([0, 13, 'three'])('rejects count=%s with 400', async (count) => {
    await ensureDemoUsers([admin]);
    const token = await tokenFor(admin.email, admin.password);

    const response = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ count });

    expect(response.status).toBe(400);
  });

  it('returns 404 for an unknown match', async () => {
    await ensureDemoUsers([admin]);
    const token = await tokenFor(admin.email, admin.password);

    const response = await request(app)
      .post('/api/matches/nope/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(response.status).toBe(404);
  });
});

describe('dropDeletedGameFragment', () => {
  const seqs = (list) => list.map((seq) => ({ seq }));

  it('keeps an unbroken run as it is', () => {
    expect(dropDeletedGameFragment(seqs([4, 5, 6]))).toEqual(seqs([4, 5, 6]));
    expect(dropDeletedGameFragment([])).toEqual([]);
    expect(dropDeletedGameFragment(seqs([9]))).toEqual(seqs([9]));
  });

  it('keeps only the run after the last gap', () => {
    expect(dropDeletedGameFragment(seqs([1, 2, 5, 6, 9, 10, 11]))).toEqual(seqs([9, 10, 11]));
  });
});
