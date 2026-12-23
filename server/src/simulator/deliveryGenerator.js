// Decides what happens on a delivery: the only part of the simulator that uses randomness.
// `random` is injectable (defaults to Math.random) so tests can replay an exact match.

// Weights are relative: tuned to look like T20 cricket, about 8–9 runs an over
// and 6–7 wickets an innings.
const DELIVERY_KINDS = [
  ['bat', 885], // a legal ball the batter plays
  ['wicket', 50],
  ['wide', 30],
  ['legbye', 15],
  ['noball', 10],
  ['bye', 10],
];
const RUNS_OFF_BAT = [
  [0, 36],
  [1, 34],
  [2, 9],
  [3, 1],
  [4, 13],
  [6, 6],
];
const NO_BALL_RUNS_OFF_BAT = [
  [0, 50],
  [1, 30],
  [4, 12],
  [6, 8],
];
const WICKET_TYPES = [
  ['caught', 50],
  ['bowled', 22],
  ['lbw', 15],
  ['run out', 8],
  ['stumped', 5],
];

export function pickWeighted(random, table) {
  const totalWeight = table.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * totalWeight;
  for (const [value, weight] of table) {
    if (roll < weight) return value;
    roll -= weight;
  }
  return table[table.length - 1][0];
}

function outcome({ runs = 0, extras = 0, extraType = null, wicket = false, wicketType = null }) {
  return { runs, extras, extraType, wicket, wicketType };
}

// `runs` = runs off the bat; `extras` = wide/no-ball penalty or byes. Team total gets both.
export function generateOutcome(random, { freeHit = false } = {}) {
  let kind = pickWeighted(random, DELIVERY_KINDS);
  // The batter cannot be dismissed on a free hit, so that delivery is played normally instead.
  if (kind === 'wicket' && freeHit) kind = 'bat';

  switch (kind) {
    case 'wide':
      return outcome({ extras: 1, extraType: 'wide' });
    case 'noball':
      return outcome({ runs: pickWeighted(random, NO_BALL_RUNS_OFF_BAT), extras: 1, extraType: 'noball' });
    case 'bye':
      return outcome({ extras: 1, extraType: 'bye' });
    case 'legbye':
      return outcome({ extras: 1, extraType: 'legbye' });
    case 'wicket':
      return outcome({ wicket: true, wicketType: pickWeighted(random, WICKET_TYPES) });
    default:
      return outcome({ runs: pickWeighted(random, RUNS_OFF_BAT) });
  }
}
