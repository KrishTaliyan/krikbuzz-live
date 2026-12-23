import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyBall,
  buildScoreboard,
  calculateRunRate,
  createScoreboard,
  describeNextDelivery,
  formatOvers,
  getCurrentInnings,
} from '../src/services/scoreboard.service.js';
import { DEMO_MATCH } from '../src/simulator/demoMatch.js';

// A short 2-over match makes innings-end scenarios quick to write.
const SHORT_MATCH = { ...DEMO_MATCH, oversPerInnings: 2 };

let seq;
// Bowls the next delivery exactly the way the simulator does: who/where comes from the
// scoreboard, the outcome comes from the test.
function bowl(scoreboard, { runs = 0, extras = 0, extraType = null, wicket = false, wicketType = null } = {}) {
  const delivery = describeNextDelivery(scoreboard);
  seq += 1;
  const ball = {
    seq,
    ...delivery,
    runs,
    extras,
    extraType,
    wicket,
    wicketType,
    dismissedBatter: wicket ? delivery.batter : null,
  };
  applyBall(scoreboard, ball);
  return ball;
}

const dot = {};
const single = { runs: 1 };
const four = { runs: 4 };
const six = { runs: 6 };
const wide = { extras: 1, extraType: 'wide' };
const legBye = { extras: 1, extraType: 'legbye' };
const bowledOut = { wicket: true, wicketType: 'bowled' };

beforeEach(() => {
  seq = 0;
});

describe('helpers', () => {
  it('formats overs from legal balls', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(27)).toBe('4.3');
  });

  it('calculates run rate per over from legal balls', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(17, 6)).toBe(17);
    expect(calculateRunRate(50, 27)).toBe(11.11); // 50 runs in 4.3 overs
  });
});

describe('one over with every kind of delivery', () => {
  // Aarav and Ishaan open for Bengaluru; Dhruv bowls the first over for Kolkata.
  //  0.1  1 run        Aarav → strike moves to Ishaan
  //  0.2  wide         (not a legal ball, re-bowled)
  //  0.2  FOUR         Ishaan
  //  0.3  no-ball + 1  Ishaan, ran 1 → Aarav on strike, next ball is a free hit
  //  0.3  dot          Aarav (free hit)
  //  0.4  SIX          Aarav
  //  0.5  1 leg bye    Aarav, ran 1 → Ishaan on strike
  //  0.6  2 runs       Ishaan, end of over → Aarav faces the next over
  let scoreboard;
  let balls;

  beforeEach(() => {
    scoreboard = createScoreboard(DEMO_MATCH, 1);
    balls = [single, wide, four, { runs: 1, extras: 1, extraType: 'noball' }, dot, six, legBye, { runs: 2 }].map(
      (outcome) => bowl(scoreboard, outcome),
    );
  });

  it('counts only legal balls towards the over', () => {
    const innings = getCurrentInnings(scoreboard);
    expect(innings.legalBalls).toBe(6);
    expect(innings.overs).toBe('1.0');
  });

  it('includes every extra in the team total', () => {
    const innings = getCurrentInnings(scoreboard);
    expect(innings.runs).toBe(17);
    expect(innings.extras).toEqual({ wides: 1, noBalls: 1, byes: 0, legByes: 1, total: 3 });
    expect(innings.runRate).toBe(17);
  });

  it('numbers extras with the legal ball they come before', () => {
    expect(balls.map((b) => `${b.over}.${b.ball}`)).toEqual(['0.1', '0.2', '0.2', '0.3', '0.3', '0.4', '0.5', '0.6']);
  });

  it('credits batters with runs off the bat only; a no-ball is a ball faced, a wide is not', () => {
    const [aarav, ishaan] = getCurrentInnings(scoreboard).batters;
    // Aarav faced 0.1, 0.3, 0.4 and the leg bye at 0.5; Ishaan faced the wide (not counted),
    // 0.2, the no-ball (counted) and 0.6.
    expect(aarav).toMatchObject({ name: 'Aarav Menon', runs: 7, balls: 4, fours: 0, sixes: 1 });
    expect(ishaan).toMatchObject({ name: 'Ishaan Rao', runs: 7, balls: 3, fours: 1, sixes: 0 });
  });

  it('charges the bowler for wides and no-balls but not leg byes', () => {
    const [bowler] = getCurrentInnings(scoreboard).bowlers;
    expect(bowler).toMatchObject({ name: 'Dhruv Chatterjee', overs: '1.0', runs: 16, wides: 1, noBalls: 1 });
  });

  it('gives a free hit after the no-ball and clears it after the next legal ball', () => {
    expect(balls.map((b) => b.freeHit)).toEqual([false, false, false, false, true, false, false, false]);
  });

  it('rotates the strike on odd runs and at the end of the over, and changes the bowler', () => {
    expect(balls.map((b) => b.batter)).toEqual([
      'Aarav Menon',
      'Ishaan Rao',
      'Ishaan Rao',
      'Ishaan Rao',
      'Aarav Menon',
      'Aarav Menon',
      'Aarav Menon',
      'Ishaan Rao',
    ]);
    expect(describeNextDelivery(scoreboard)).toMatchObject({
      over: 1,
      ball: 1,
      batter: 'Aarav Menon',
      nonStriker: 'Ishaan Rao',
      bowler: 'Jai Banerjee',
    });
  });

  it('gives the same result when rebuilt from the stored balls', () => {
    expect(buildScoreboard(DEMO_MATCH, 1, balls)).toEqual(scoreboard);
  });
});

describe('free hits and wickets', () => {
  it('keeps the free hit through a wide', () => {
    const scoreboard = createScoreboard(DEMO_MATCH, 1);
    bowl(scoreboard, { extras: 1, extraType: 'noball' });
    const wideBall = bowl(scoreboard, wide);
    const nextBall = bowl(scoreboard, dot);
    expect(wideBall.freeHit).toBe(true);
    expect(nextBall.freeHit).toBe(true);
    expect(getCurrentInnings(scoreboard).freeHit).toBe(false);
  });

  it('brings the next batter in on strike and records the fall of wicket', () => {
    const scoreboard = createScoreboard(DEMO_MATCH, 1);
    bowl(scoreboard, four);
    bowl(scoreboard, bowledOut);
    const innings = getCurrentInnings(scoreboard);

    expect(innings.wickets).toBe(1);
    expect(innings.batters[0]).toMatchObject({ name: 'Aarav Menon', out: true, dismissal: 'b Dhruv Chatterjee' });
    expect(innings.striker).toBe('Vikram Desai');
    expect(innings.fallOfWickets).toEqual([{ wicket: 1, runs: 4, overs: '0.2', batter: 'Aarav Menon' }]);
    expect(innings.bowlers[0].wickets).toBe(1);
  });

  it('does not credit the bowler with a run out', () => {
    const scoreboard = createScoreboard(DEMO_MATCH, 1);
    bowl(scoreboard, { wicket: true, wicketType: 'run out' });
    const innings = getCurrentInnings(scoreboard);
    expect(innings.wickets).toBe(1);
    expect(innings.bowlers[0].wickets).toBe(0);
  });
});

describe('innings and results', () => {
  it('ends the innings at 10 wickets and sets the target', () => {
    const scoreboard = createScoreboard(DEMO_MATCH, 1);
    bowl(scoreboard, six);
    for (let i = 0; i < 10; i += 1) bowl(scoreboard, bowledOut);

    const [first, second] = scoreboard.innings;
    expect(first).toMatchObject({ runs: 6, wickets: 10, completed: true });
    expect(scoreboard.currentInnings).toBe(2);
    expect(scoreboard.target).toBe(7);
    expect(second).toMatchObject({ battingTeam: 'Kolkata Comets', bowlingTeam: 'Bengaluru Blazers', runs: 0 });
    expect(scoreboard.chase).toEqual({ target: 7, requiredRuns: 7, ballsRemaining: 120, requiredRunRate: 0.35 });
  });

  it('ends the innings when the overs run out, but not because of wides', () => {
    const scoreboard = createScoreboard(SHORT_MATCH, 1);
    for (let i = 0; i < 11; i += 1) bowl(scoreboard, single);
    bowl(scoreboard, wide);
    bowl(scoreboard, wide);
    expect(scoreboard.currentInnings).toBe(1);

    bowl(scoreboard, single); // 12th legal ball = 2 overs
    expect(scoreboard.innings[0]).toMatchObject({ runs: 14, overs: '2.0', completed: true });
    expect(scoreboard.currentInnings).toBe(2);
  });

  it('declares the chasing team the winner as soon as the target is reached', () => {
    const scoreboard = createScoreboard(SHORT_MATCH, 1);
    for (let i = 0; i < 12; i += 1) bowl(scoreboard, single); // 12 runs, target 13
    bowl(scoreboard, bowledOut);
    bowl(scoreboard, six);
    bowl(scoreboard, six);
    bowl(scoreboard, single);

    expect(scoreboard.status).toBe('completed');
    expect(scoreboard.result).toEqual({ winner: 'Kolkata Comets', summary: 'Kolkata Comets won by 9 wickets' });
    expect(() => bowl(scoreboard, dot)).toThrow(/already over/);
  });

  it('declares the defending team the winner by runs, and handles a tie', () => {
    const defended = createScoreboard(SHORT_MATCH, 1);
    for (let i = 0; i < 12; i += 1) bowl(defended, single); // 12
    for (let i = 0; i < 12; i += 1) bowl(defended, dot); // 0
    expect(defended.result).toEqual({ winner: 'Bengaluru Blazers', summary: 'Bengaluru Blazers won by 12 runs' });

    const tied = createScoreboard(SHORT_MATCH, 1);
    for (let i = 0; i < 12; i += 1) bowl(tied, single);
    for (let i = 0; i < 12; i += 1) bowl(tied, single);
    expect(tied.result).toEqual({ winner: null, summary: 'Match tied' });
  });

  it('alternates which team bats first from game to game', () => {
    expect(createScoreboard(DEMO_MATCH, 1).innings[0].battingTeam).toBe('Bengaluru Blazers');
    expect(createScoreboard(DEMO_MATCH, 2).innings[0].battingTeam).toBe('Kolkata Comets');
  });

  it('gives five bowlers four overs each, never two overs in a row', () => {
    const scoreboard = createScoreboard(DEMO_MATCH, 1);
    const bowlerPerOver = [];
    for (let over = 0; over < 20; over += 1) {
      bowlerPerOver.push(describeNextDelivery(scoreboard).bowler);
      for (let ball = 0; ball < 6; ball += 1) bowl(scoreboard, dot);
    }

    for (let over = 1; over < 20; over += 1) expect(bowlerPerOver[over]).not.toBe(bowlerPerOver[over - 1]);
    const oversByBowler = scoreboard.innings[0].bowlers.map((b) => b.overs);
    expect(oversByBowler).toEqual(['4.0', '4.0', '4.0', '4.0', '4.0']);
  });
});
