import { EventEmitter } from 'node:events';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ball } from '../src/models/Ball.js';
import { templateLine } from '../src/services/commentaryTemplates.js';
import { buildScoreboard } from '../src/services/scoreboard.service.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';
import { generateOutcome } from '../src/simulator/deliveryGenerator.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';
import { createSeededRandom } from './helpers/seededRandom.js';

// One-over innings: a whole game takes ~15 deliveries, so game changes are quick to test.
const ONE_OVER_MATCH = { ...DEMO_MATCH, oversPerInnings: 1 };

function createSimulator(options = {}) {
  return new MatchSimulator({
    match: DEMO_MATCH,
    random: createSeededRandom(42),
    events: new EventEmitter(),
    ...options,
  });
}

async function simulate(simulator, count) {
  const balls = [];
  for (let i = 0; i < count; i += 1) balls.push(await simulator.simulateNextBall());
  return balls;
}

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);
afterEach(() => vi.restoreAllMocks());

describe('MatchSimulator', () => {
  it('stores every ball with seq 1, 2, 3… and announces each one only after it is saved', async () => {
    const simulator = createSimulator();
    await simulator.init();
    const announced = [];
    simulator.events.on('ball', (ball) => {
      // If the ball were announced before saving, this lookup could miss it.
      announced.push(Ball.exists({ matchId: 'demo', seq: ball.seq }).then((found) => ({ seq: ball.seq, found })));
    });

    await simulate(simulator, 30);

    const results = await Promise.all(announced);
    expect(results.map((r) => r.seq)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(results.every((r) => r.found)).toBe(true);
    const stored = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
    expect(stored.map((b) => b.seq)).toEqual(results.map((r) => r.seq));
  });

  it('stores and announces every ball with its template commentary line', async () => {
    const simulator = createSimulator();
    await simulator.init();
    const announced = [];
    simulator.events.on('ball', (ball) => announced.push(ball));

    await simulate(simulator, 40);

    const stored = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
    for (const [index, ball] of stored.entries()) {
      expect(ball.commentary).toBe(templateLine(ball, DEMO_MATCH));
      expect(ball.commentarySource).toBe('template');
      expect(announced[index]).toMatchObject({ seq: ball.seq, commentary: ball.commentary, commentarySource: 'template' });
    }
  });

  it('still stores and announces a ball whose template line cannot be built', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const simulator = createSimulator({
      commentaryLine: () => {
        throw new Error('no line');
      },
    });
    await simulator.init();
    const announced = [];
    simulator.events.on('ball', (ball) => announced.push(ball));

    const [ball] = await simulate(simulator, 1);

    expect(ball).toMatchObject({ seq: 1, commentary: null, commentarySource: null });
    expect(announced).toHaveLength(1);
    expect(await Ball.countDocuments()).toBe(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no template line'), 'no line');
  });

  it('never gives two balls the same seq, even when requests arrive at the same time', async () => {
    const simulator = createSimulator();
    await simulator.init();

    const balls = await Promise.all(Array.from({ length: 20 }, () => simulator.simulateNextBall()));

    expect(balls.map((b) => b.seq).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await Ball.countDocuments()).toBe(20);
  });

  it('is rejected by the database if a seq is ever reused', async () => {
    const simulator = createSimulator();
    await simulator.init();
    const [first] = await simulate(simulator, 1);

    await expect(Ball.create({ ...first, commentary: 'duplicate' })).rejects.toMatchObject({ code: 11000 });
  });

  it('keeps every stored game consistent with the rules engine across a full match and beyond', async () => {
    const simulator = createSimulator();
    await simulator.init();
    await simulate(simulator, 320); // more than one full T20 game

    const games = await Ball.distinct('game', { matchId: 'demo' });
    expect(games).toEqual([1, 2]);
    for (const game of games) {
      const balls = await Ball.find({ matchId: 'demo', game }).sort({ seq: 1 }).lean();
      // Rebuilding throws if any ball breaks the rules (wrong innings, ball after the result, ...).
      const scoreboard = buildScoreboard(DEMO_MATCH, game, balls);
      for (const innings of scoreboard.innings) {
        expect(innings.legalBalls).toBeLessThanOrEqual(120);
        expect(innings.wickets).toBeLessThanOrEqual(10);
      }
      // Each stored snapshot matches the totals rebuilt from the balls before it.
      const last = balls.at(-1);
      expect(last.scoreAfter.runs).toBe(scoreboard.innings[last.innings - 1].runs);
    }
    expect(simulator.scoreboard.game).toBe(2);
  });

  it('continues from the database after a restart, with the same score and the next seq', async () => {
    const first = createSimulator();
    await first.init();
    await simulate(first, 40);

    const restarted = createSimulator({ random: createSeededRandom(7) });
    await restarted.init();
    expect(restarted.lastSeq).toBe(40);
    expect(restarted.scoreboard).toEqual(first.scoreboard);

    const [next] = await simulate(restarted, 1);
    expect(next.seq).toBe(41);
  });

  it('does not advance the match when saving a ball fails, and retries the same seq', async () => {
    const simulator = createSimulator();
    await simulator.init();
    await simulate(simulator, 5);
    const scoreBefore = structuredClone(simulator.scoreboard);

    vi.spyOn(Ball, 'create').mockRejectedValueOnce(new Error('database unavailable'));
    await expect(simulator.simulateNextBall()).rejects.toThrow('database unavailable');
    expect(simulator.lastSeq).toBe(5);
    expect(simulator.scoreboard).toEqual(scoreBefore);

    const [retried] = await simulate(simulator, 1);
    expect(retried.seq).toBe(6);
  });

  it('announces a ball whose save went through but reported an error, so live fans never skip it', async () => {
    const simulator = createSimulator();
    await simulator.init();
    const announced = [];
    simulator.events.on('ball', (ball) => announced.push(ball.seq));
    await simulate(simulator, 5);

    // The database stores ball 6, but the reply is lost (e.g. a network drop during maintenance).
    const realCreate = Ball.create.bind(Ball);
    vi.spyOn(Ball, 'create').mockImplementationOnce(async (doc) => {
      await realCreate(doc);
      throw new Error('connection reset');
    });
    await expect(simulator.simulateNextBall()).rejects.toThrow('connection reset');
    expect(announced).toEqual([1, 2, 3, 4, 5]);

    // The retry collides with the stored ball 6, then announces that stored ball instead.
    const recovered = await simulator.simulateNextBall();
    const stored = await Ball.findOne({ matchId: 'demo', seq: 6 }).lean();
    expect(recovered.seq).toBe(6);
    expect(recovered.runs).toBe(stored.runs);
    expect(announced).toEqual([1, 2, 3, 4, 5, 6]);
    expect(simulator.lastSeq).toBe(6);

    await simulate(simulator, 2);
    expect(announced).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await Ball.countDocuments()).toBe(8);
  });

  it('measures how long the match has gone without progress', async () => {
    const simulator = createSimulator({ intervalMs: 60_000 });
    await simulator.init();
    await simulate(simulator, 1);
    const savedAt = simulator.lastBallAt;
    expect(simulator.msSinceProgress(savedAt + 5000)).toBe(5000);

    // After a restart the last stored ball may be hours old; starting the timer counts as progress,
    // so a freshly started server is never reported as stuck.
    const restarted = createSimulator({ intervalMs: 60_000 });
    await restarted.init();
    restarted.start();
    expect(restarted.msSinceProgress(savedAt + 3_600_000)).toBeLessThan(3_600_000);
    expect(restarted.msSinceProgress()).toBeLessThan(1000);
    await restarted.stop();
  });

  it('loops into new games forever and deletes games older than the previous one', async () => {
    const simulator = createSimulator({ match: ONE_OVER_MATCH });
    await simulator.init();
    while (simulator.scoreboard.game < 4) await simulator.simulateNextBall();

    expect(await Ball.distinct('game', { matchId: 'demo' })).toEqual([3, 4]);
    const seqs = (await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean()).map((b) => b.seq);
    // seq keeps increasing across games, with no gaps in what is kept.
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => seqs[0] + i));
  });

  it('bowls automatically on a timer, keeping each gap close to the interval', async () => {
    const simulator = createSimulator({ intervalMs: 40 });
    await simulator.init();

    simulator.start();
    await new Promise((resolve) => setTimeout(resolve, 600));
    await simulator.stop();

    const balls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
    expect(balls.length).toBeGreaterThanOrEqual(8);
    const gaps = balls.slice(1).map((ball, i) => ball.createdAt - balls[i].createdAt);
    expect(Math.max(...gaps)).toBeLessThan(40 + 120);
  });

  it('uses a default interval under the 3-second limit', () => {
    expect(createSimulator().intervalMs).toBeLessThan(3000);
  });
});

describe('generateOutcome', () => {
  it('produces realistic T20 numbers over many deliveries', () => {
    const random = createSeededRandom(2024);
    let runs = 0;
    let legal = 0;
    let wickets = 0;
    let wides = 0;
    const total = 20_000;
    for (let i = 0; i < total; i += 1) {
      const ball = generateOutcome(random);
      runs += ball.runs + ball.extras;
      if (ball.extraType !== 'wide' && ball.extraType !== 'noball') legal += 1;
      if (ball.wicket) wickets += 1;
      if (ball.extraType === 'wide') wides += 1;
    }
    const runsPerOver = (runs / legal) * 6;
    const wicketsPer120Balls = (wickets / legal) * 120;

    expect(runsPerOver).toBeGreaterThan(7);
    expect(runsPerOver).toBeLessThan(10);
    expect(wicketsPer120Balls).toBeGreaterThan(4);
    expect(wicketsPer120Balls).toBeLessThan(9);
    expect(wides / total).toBeGreaterThan(0.02);
    expect(wides / total).toBeLessThan(0.04);
  });

  it('never produces a wicket on a free hit', () => {
    const random = createSeededRandom(1);
    for (let i = 0; i < 5000; i += 1) {
      expect(generateOutcome(random, { freeHit: true }).wicket).toBe(false);
    }
  });
});
