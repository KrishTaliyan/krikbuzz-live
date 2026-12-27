// Win predictor: the batting side's chance of winning from runs, wickets and balls left. A small
// formula, not AI, so it updates on every ball for free.
//
// Expected runs still to come grow with the balls left and shrink as wickets fall:
//   E = RUNS_PER_BALL × balls left × (1 − e^(−wickets in hand / WICKET_SCALE)) / (1 − e^(−10 / WICKET_SCALE))
// A chase's chance is a logistic curve of (E + CHASE_EDGE − runs needed), with a spread that grows
// with the balls left (more balls, more can still happen). In the first innings, the batting side's
// chance is one minus the chance of chasing its projected total (runs so far + E) with all 20 overs
// and 10 wickets.
//
// The six numbers were fitted to 1,500 games played by the server's own simulator (about 110,000
// match states). Checked on the same games: when it says 70–80%, the batting side won 75% of the
// time in the chase and 74% in the first innings; in the last two overs of a chase it can be up to
// about 8 points too sure.
const RUNS_PER_BALL = 1.377;
const WICKET_SCALE = 1.465;
const CHASE_EDGE = 2.63; // runs: a side chasing also gets the runs it scores off the last ball it needs
const SPREAD_SCALE = 0.971;
const SPREAD_POWER = 0.53;
const SPREAD_BASE = 0.045;
const MAX_WICKETS = 10;

export function expectedRunsLeft(ballsLeft, wicketsInHand) {
  if (ballsLeft <= 0 || wicketsInHand <= 0) return 0;
  const wicketFactor = (1 - Math.exp(-wicketsInHand / WICKET_SCALE)) / (1 - Math.exp(-MAX_WICKETS / WICKET_SCALE));
  return RUNS_PER_BALL * ballsLeft * wicketFactor;
}

function chaseChance(runsNeeded, ballsLeft, wicketsInHand) {
  if (runsNeeded <= 0) return 1;
  if (ballsLeft <= 0 || wicketsInHand <= 0) return 0;
  const margin = expectedRunsLeft(ballsLeft, wicketsInHand) + CHASE_EDGE - runsNeeded;
  return 1 / (1 + Math.exp(-margin / (SPREAD_SCALE * ballsLeft ** SPREAD_POWER + SPREAD_BASE)));
}

// The batting side's chance of winning (0 to 1) after a ball, from its scoreAfter snapshot.
export function battingWinChance(score, innings, oversPerInnings) {
  const totalBalls = oversPerInnings * 6;
  const ballsLeft = Math.max(0, totalBalls - score.legalBalls);
  const wicketsInHand = MAX_WICKETS - score.wickets;
  if (innings === 2 && score.target) return chaseChance(score.target - score.runs, ballsLeft, wicketsInHand);
  const projected = score.runs + expectedRunsLeft(ballsLeft, wicketsInHand);
  return 1 - chaseChance(projected + 1, totalBalls, MAX_WICKETS);
}

// Whole percentages that add up to 100, never showing 0% or 100% while the game is still on.
export function winPercentages(chance) {
  const batting = Math.min(99, Math.max(1, Math.round(chance * 100)));
  return { batting, bowling: 100 - batting };
}
