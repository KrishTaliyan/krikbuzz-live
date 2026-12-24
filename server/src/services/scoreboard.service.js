// The cricket rules engine.
//
// A scoreboard is never stored. It is rebuilt by replaying the stored balls of a game,
// in seq order, through applyBall(). The simulator uses the same functions to decide who
// bats and bowls next, so the live feed and the API can never disagree about the score.

export const BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;
const BOWLERS_IN_ATTACK = 5;

// Wides and no-balls must be bowled again, so they do not count towards the over.
export function isLegalDelivery(extraType) {
  return extraType !== 'wide' && extraType !== 'noball';
}

// 27 legal balls → "4.3" (4 overs and 3 balls).
export function formatOvers(legalBalls) {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

// An innings ends when the batting side is all out, its overs are used up, or (second innings)
// it passes the target. Takes innings totals, e.g. a stored ball's scoreAfter
// (`target` is null in the first innings).
export function inningsIsOver({ runs, wickets, legalBalls, target }, oversPerInnings) {
  const allOut = wickets >= MAX_WICKETS;
  const oversUsed = legalBalls >= oversPerInnings * BALLS_PER_OVER;
  const targetReached = target !== null && target !== undefined && runs >= target;
  return allOut || oversUsed || targetReached;
}

// Runs per over, from legal balls only, rounded to 2 decimals.
export function calculateRunRate(runs, legalBalls) {
  if (legalBalls === 0) return 0;
  return Math.round(((runs * BALLS_PER_OVER) / legalBalls) * 100) / 100;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function newBatter(name) {
  return { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null };
}

function newBowler(name) {
  return { name, legalBalls: 0, overs: '0.0', runs: 0, wickets: 0, wides: 0, noBalls: 0 };
}

function createInnings(number, battingTeam, bowlingTeam) {
  const [opener, partner] = battingTeam.players;
  return {
    number,
    battingTeam: battingTeam.name,
    bowlingTeam: bowlingTeam.name,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
    battingOrder: [...battingTeam.players],
    bowlingAttack: bowlingTeam.players.slice(-BOWLERS_IN_ATTACK),
    batters: [newBatter(opener), newBatter(partner)],
    bowlers: [],
    striker: opener,
    nonStriker: partner,
    nextBatterIndex: 2,
    freeHit: false,
    fallOfWickets: [],
    completed: false,
  };
}

// The empty scoreboard of a new game. Teams take turns to bat first, game by game.
export function createScoreboard(match, game) {
  const battingFirst = match.teams[(game - 1) % 2];
  const fieldingFirst = match.teams[game % 2];
  return {
    matchId: match.id,
    game,
    oversPerInnings: match.oversPerInnings,
    status: 'live',
    teams: { battingFirst, fieldingFirst },
    currentInnings: 1,
    innings: [createInnings(1, battingFirst, fieldingFirst)],
    target: null,
    chase: null,
    result: null,
    lastSeq: 0,
  };
}

export function getCurrentInnings(scoreboard) {
  return scoreboard.innings[scoreboard.currentInnings - 1];
}

// Everything about the next delivery that does not depend on luck: where it sits in the
// innings, who faces it and who bowls it.
export function describeNextDelivery(scoreboard) {
  const innings = getCurrentInnings(scoreboard);
  const over = Math.floor(innings.legalBalls / BALLS_PER_OVER);
  return {
    game: scoreboard.game,
    innings: innings.number,
    over, // 0-based: the first over is over 0, so ball 0.1 is the first ball of the innings
    // Extras are numbered with the legal ball they come before (a wide before 3.2 is "3.2 wd").
    ball: (innings.legalBalls % BALLS_PER_OVER) + 1,
    battingTeam: innings.battingTeam,
    bowlingTeam: innings.bowlingTeam,
    batter: innings.striker,
    nonStriker: innings.nonStriker,
    // Five bowlers in rotation: each bowls 4 of the 20 overs and never two overs in a row.
    bowler: innings.bowlingAttack[over % innings.bowlingAttack.length],
    freeHit: innings.freeHit,
  };
}

// Runs the batters actually ran, which decides whether they swap ends.
function runsRunByBatters(ball) {
  if (ball.extraType === 'wide') return ball.extras - 1; // the 1-run wide penalty is not run
  if (ball.extraType === 'noball') return ball.runs; // the 1-run no-ball penalty is not run
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') return ball.extras;
  return ball.runs;
}

function swapStrike(innings) {
  [innings.striker, innings.nonStriker] = [innings.nonStriker, innings.striker];
}

function findOrAddBowler(innings, name) {
  let bowler = innings.bowlers.find((entry) => entry.name === name);
  if (!bowler) {
    bowler = newBowler(name);
    innings.bowlers.push(bowler);
  }
  return bowler;
}

// Scorecard text for a dismissal. The simulator does not model fielders, so only the
// bowler is named (never an invented catcher).
function describeDismissal(ball) {
  switch (ball.wicketType) {
    case 'bowled':
      return `b ${ball.bowler}`;
    case 'lbw':
      return `lbw b ${ball.bowler}`;
    case 'run out':
      return 'run out';
    default:
      return `${ball.wicketType} b ${ball.bowler}`; // "caught b X", "stumped b X"
  }
}

function describeResult(scoreboard) {
  const [first, second] = scoreboard.innings;
  if (second.runs >= scoreboard.target) {
    const wicketsInHand = MAX_WICKETS - second.wickets;
    return { winner: second.battingTeam, summary: `${second.battingTeam} won by ${plural(wicketsInHand, 'wicket')}` };
  }
  if (second.runs === first.runs) {
    return { winner: null, summary: 'Match tied' };
  }
  return { winner: first.battingTeam, summary: `${first.battingTeam} won by ${plural(first.runs - second.runs, 'run')}` };
}

function updateChase(scoreboard) {
  const innings = getCurrentInnings(scoreboard);
  if (innings.number !== 2) return;
  const ballsRemaining = scoreboard.oversPerInnings * BALLS_PER_OVER - innings.legalBalls;
  const requiredRuns = Math.max(0, scoreboard.target - innings.runs);
  scoreboard.chase = {
    target: scoreboard.target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate: ballsRemaining > 0 ? calculateRunRate(requiredRuns, ballsRemaining) : null,
  };
}

function endInnings(scoreboard) {
  const innings = getCurrentInnings(scoreboard);
  innings.completed = true;

  if (innings.number === 1) {
    scoreboard.target = innings.runs + 1;
    scoreboard.innings.push(createInnings(2, scoreboard.teams.fieldingFirst, scoreboard.teams.battingFirst));
    scoreboard.currentInnings = 2;
    updateChase(scoreboard);
  } else {
    scoreboard.result = describeResult(scoreboard);
    scoreboard.status = 'completed';
  }
}

// Applies one stored delivery to the scoreboard (mutates it and returns it).
export function applyBall(scoreboard, ball) {
  if (scoreboard.result) {
    throw new Error(`Game ${scoreboard.game} is already over; ball ${ball.seq} cannot be applied`);
  }
  if (ball.innings !== scoreboard.currentInnings) {
    throw new Error(`Ball ${ball.seq} is for innings ${ball.innings} but innings ${scoreboard.currentInnings} is in progress`);
  }

  const innings = getCurrentInnings(scoreboard);
  const legal = isLegalDelivery(ball.extraType);

  // Team total: every run counts, including all extras.
  innings.runs += ball.runs + ball.extras;
  if (legal) innings.legalBalls += 1;

  const extrasKey = { wide: 'wides', noball: 'noBalls', bye: 'byes', legbye: 'legByes' }[ball.extraType];
  if (extrasKey) {
    innings.extras[extrasKey] += ball.extras;
    innings.extras.total += ball.extras;
  }

  // Batter: only runs off the bat. A no-ball counts as a ball faced; a wide does not.
  const batter = innings.batters.find((entry) => entry.name === ball.batter);
  batter.runs += ball.runs;
  if (ball.extraType !== 'wide') batter.balls += 1;
  if (ball.runs === 4) batter.fours += 1;
  if (ball.runs === 6) batter.sixes += 1;

  // Bowler: charged for runs off the bat, wides and no-balls, but not byes or leg byes.
  const bowler = findOrAddBowler(innings, ball.bowler);
  if (legal) bowler.legalBalls += 1;
  bowler.overs = formatOvers(bowler.legalBalls);
  bowler.runs += ball.runs + (legal ? 0 : ball.extras);
  if (ball.extraType === 'wide') bowler.wides += 1;
  if (ball.extraType === 'noball') bowler.noBalls += 1;

  if (ball.wicket) {
    innings.wickets += 1;
    const dismissed = innings.batters.find((entry) => entry.name === ball.dismissedBatter);
    dismissed.out = true;
    dismissed.dismissal = describeDismissal(ball);
    if (ball.wicketType !== 'run out') bowler.wickets += 1; // run outs are not credited to the bowler
    innings.fallOfWickets.push({
      wicket: innings.wickets,
      runs: innings.runs,
      overs: formatOvers(innings.legalBalls),
      batter: dismissed.name,
    });

    // The next batter in the order walks in at the dismissed batter's end.
    if (innings.wickets < MAX_WICKETS) {
      const incoming = innings.battingOrder[innings.nextBatterIndex];
      innings.nextBatterIndex += 1;
      innings.batters.push(newBatter(incoming));
      if (ball.dismissedBatter === innings.striker) innings.striker = incoming;
      else innings.nonStriker = incoming;
    }
  }

  if (runsRunByBatters(ball) % 2 === 1) swapStrike(innings);

  // Free hit: the delivery after a no-ball. A wide in between keeps the free hit for the next ball.
  if (ball.extraType === 'noball') innings.freeHit = true;
  else if (ball.extraType !== 'wide') innings.freeHit = false;

  // End of the over: the batters stay where they are, so the other one faces the new bowler.
  if (legal && innings.legalBalls % BALLS_PER_OVER === 0) swapStrike(innings);

  innings.overs = formatOvers(innings.legalBalls);
  innings.runRate = calculateRunRate(innings.runs, innings.legalBalls);
  scoreboard.lastSeq = ball.seq;
  updateChase(scoreboard);

  const totals = {
    runs: innings.runs,
    wickets: innings.wickets,
    legalBalls: innings.legalBalls,
    target: innings.number === 2 ? scoreboard.target : null,
  };
  if (inningsIsOver(totals, scoreboard.oversPerInnings)) endInnings(scoreboard);

  return scoreboard;
}

// Rebuilds a game's scoreboard from its stored balls (sorted by seq).
export function buildScoreboard(match, game, balls) {
  return balls.reduce(applyBall, createScoreboard(match, game));
}

// The state of one innings right after a ball: totals, the two batters at the crease
// (striker first) and the bowler's figures. Stored with the ball, so any client that receives a
// single ball (live or replayed) can redraw the live screen without the full history.
export function inningsSnapshot(scoreboard, inningsNumber, bowlerName) {
  const innings = scoreboard.innings[inningsNumber - 1];

  const batterFigures = (name) => {
    const { runs, balls, fours, sixes, out } = innings.batters.find((batter) => batter.name === name);
    return { name, runs, balls, fours, sixes, out };
  };
  const bowler = innings.bowlers.find((entry) => entry.name === bowlerName);

  return {
    runs: innings.runs,
    wickets: innings.wickets,
    legalBalls: innings.legalBalls,
    overs: innings.overs,
    runRate: innings.runRate,
    target: inningsNumber === 2 ? scoreboard.target : null,
    batters: [batterFigures(innings.striker), batterFigures(innings.nonStriker)],
    bowler: bowler ? { name: bowler.name, overs: bowler.overs, runs: bowler.runs, wickets: bowler.wickets } : null,
  };
}
