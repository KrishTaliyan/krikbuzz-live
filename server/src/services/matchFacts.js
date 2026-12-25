// The statistics layer for the AI features. Pure functions: stored balls and the scoreboard
// rebuilt from them go in, plain-text facts come out. No AI and no database here, so every
// number a fan is ever told is calculated by this code and covered by tests.
//
// Facts are labelled without digits (e.g. "First innings: score") and carry all numbers in their
// values ("145/6 after 20.0 overs"), so an answer can be checked for numbers the AI wrote itself.

import { BALLS_PER_OVER, calculateRunRate, isLegalDelivery } from './scoreboard.service.js';

const INNINGS_NAMES = { 1: 'First innings', 2: 'Second innings' };
const MIN_BALLS_FOR_STRIKE_RATE = 10;

export function plural(count, word, pluralWord = `${word}s`) {
  return `${count} ${count === 1 ? word : pluralWord}`;
}

// 1 → "1st", 12 → "12th", 23 → "23rd"
export function ordinal(number) {
  const lastTwo = number % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${number}th`;
  return `${number}${{ 1: 'st', 2: 'nd', 3: 'rd' }[number % 10] ?? 'th'}`;
}

export function strikeRate(runs, balls) {
  return balls === 0 ? '0.00' : ((runs / balls) * 100).toFixed(2);
}

// How a batter got out, naming only what the simulator records (it has no fielders).
function dismissalText(ball) {
  switch (ball.wicketType) {
    case 'bowled':
      return `bowled by ${ball.bowler}`;
    case 'lbw':
      return `lbw to ${ball.bowler}`;
    case 'caught':
      return `caught off ${ball.bowler}`;
    case 'stumped':
      return `stumped off ${ball.bowler}`;
    default:
      return 'run out';
  }
}

// One factual line about a delivery, e.g. "Farhan Ali to Aarav Menon: FOUR".
export function describeDelivery(ball) {
  let outcome;
  if (ball.extraType === 'wide') outcome = ball.extras === 1 ? 'wide' : `wide, ${ball.extras} runs in extras`;
  else if (ball.extraType === 'noball') outcome = ball.runs > 0 ? `no-ball, ${plural(ball.runs, 'run')} off the bat` : 'no-ball';
  else if (ball.extraType === 'bye') outcome = plural(ball.extras, 'bye');
  else if (ball.extraType === 'legbye') outcome = plural(ball.extras, 'leg bye');
  else if (ball.runs === 6) outcome = 'SIX';
  else if (ball.runs === 4) outcome = 'FOUR';
  else if (ball.runs === 0) outcome = 'no run';
  else outcome = plural(ball.runs, 'run');

  if (ball.wicket) {
    const out = `OUT, ${ball.dismissedBatter} ${dismissalText(ball)}`;
    outcome = outcome === 'no run' ? out : `${outcome}, ${out}`;
  }
  return `${ball.bowler} to ${ball.batter}: ${outcome}`;
}

// Short label per delivery for "this over": "1", "4", "W", "wd", "nb+2", "2lb".
function deliveryLabel(ball) {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return ball.extras > 1 ? `${ball.extras}wd` : 'wd';
  if (ball.extraType === 'noball') return ball.runs > 0 ? `nb+${ball.runs}` : 'nb';
  if (ball.extraType === 'bye') return `${ball.extras}b`;
  if (ball.extraType === 'legbye') return `${ball.extras}lb`;
  return String(ball.runs);
}

// Runs added by each pair of batters while they were together (a pair only bats together once).
function partnerships(inningsBalls) {
  const byPair = new Map();
  for (const ball of inningsBalls) {
    const pair = [ball.batter, ball.nonStriker].sort();
    const key = pair.join('|');
    const entry = byPair.get(key) ?? { batters: pair, runs: 0, balls: 0 };
    entry.runs += ball.runs + ball.extras;
    if (isLegalDelivery(ball.extraType)) entry.balls += 1;
    byPair.set(key, entry);
  }
  return byPair;
}

// Runs, wickets and bowler of each over (0-based over number → totals).
function overTotals(inningsBalls) {
  const byOver = new Map();
  for (const ball of inningsBalls) {
    const entry = byOver.get(ball.over) ?? { over: ball.over, runs: 0, wickets: 0, legalBalls: 0, bowler: ball.bowler };
    entry.runs += ball.runs + ball.extras;
    if (ball.wicket) entry.wickets += 1;
    if (isLegalDelivery(ball.extraType)) entry.legalBalls += 1;
    byOver.set(ball.over, entry);
  }
  return [...byOver.values()];
}

// All entries sharing the best value of `rank` (ties are all listed, never broken at random),
// in `order` (e.g. equal runs: the batter who needed fewer balls first).
function leaders(entries, rank, order = rank) {
  if (entries.length === 0) return [];
  const best = [...entries].sort(rank)[0];
  return entries.filter((entry) => rank(entry, best) === 0).sort(order);
}

const byRuns = (a, b) => b.runs - a.runs;
const byRunsThenBalls = (a, b) => b.runs - a.runs || a.balls - b.balls;
const byBowling = (a, b) => b.wickets - a.wickets || a.runs - b.runs;

// "Top scorer" and "best bowling" only mean something once someone has scored or taken a wicket.
function topScorers(batters, describe) {
  const top = leaders(batters, byRuns, byRunsThenBalls);
  return top[0].runs === 0 ? 'nobody has scored a run off the bat yet' : top.map(describe).join('; ');
}
function bestBowlers(bowlers, describe) {
  const best = leaders(bowlers, byBowling);
  return best[0].wickets === 0 ? 'no bowler has taken a wicket yet' : best.map(describe).join('; ');
}

function batterSummary(batter) {
  return `${batter.runs} off ${plural(batter.balls, 'ball')}`;
}

function bowlingSummary(bowler) {
  return `${plural(bowler.wickets, 'wicket')} for ${plural(bowler.runs, 'run')} in ${bowler.overs} overs`;
}

// Builds the fact sheet for a game: `scoreboard` is buildScoreboard(match, game, balls) and
// `balls` are that game's stored balls in seq order.
// Returns { facts: [{ id: 'F1', label, value }], asOf, names } where `names` lists every player
// and team of the match (the only names an answer may contain).
export function buildMatchFacts(match, scoreboard, balls) {
  const facts = [];
  // `player` marks a fact about one player, sent to the AI only when the question names them.
  const add = (label, value, player = null) => facts.push({ id: `F${facts.length + 1}`, label, value: String(value), player });
  const teamOf = new Map(match.teams.flatMap((team) => team.players.map((player) => [player, team.name])));
  const lastBall = balls.at(-1) ?? null;
  const live = scoreboard.status !== 'completed';
  const current = scoreboard.innings[scoreboard.currentInnings - 1];

  add('Match', `${match.title}, ${match.format}, ${match.oversPerInnings} overs per side`);
  if (!lastBall) add('Game state', 'not started: no ball has been bowled yet');
  else if (!live) add('Game state', 'finished');
  else add('Game state', `${INNINGS_NAMES[scoreboard.currentInnings].toLowerCase()} in progress`);
  if (scoreboard.result) add('Result', scoreboard.result.summary);

  const allBatters = [];
  const allBowlers = [];
  let latestWicket = null;

  for (const innings of scoreboard.innings) {
    const name = INNINGS_NAMES[innings.number];
    const inningsBalls = balls.filter((ball) => ball.innings === innings.number);
    add(`${name}: batting team`, innings.battingTeam);
    add(`${name}: bowling team`, innings.bowlingTeam);
    if (inningsBalls.length === 0) {
      add(`${name}: score`, 'not started yet');
      continue;
    }

    add(`${name}: score`, `${innings.runs}/${innings.wickets} after ${innings.overs} overs`);
    add(`${name}: wickets fallen`, plural(innings.wickets, 'wicket'));
    add(`${name}: run rate`, `${innings.runRate.toFixed(2)} runs per over`);
    const { extras } = innings;
    add(
      `${name}: extras`,
      `${extras.total} (${plural(extras.wides, 'wide')}, ${plural(extras.noBalls, 'no-ball')}, ` +
        `${plural(extras.byes, 'bye')}, ${plural(extras.legByes, 'leg bye')})`,
    );
    const fours = innings.batters.reduce((sum, batter) => sum + batter.fours, 0);
    const sixes = innings.batters.reduce((sum, batter) => sum + batter.sixes, 0);
    add(`${name}: boundaries`, `${plural(fours, 'four')} and ${plural(sixes, 'six', 'sixes')}`);
    const dots = inningsBalls.filter((ball) => isLegalDelivery(ball.extraType) && ball.runs === 0 && ball.extras === 0).length;
    add(`${name}: dot balls`, dots);
    add(
      `${name}: fall of wickets`,
      innings.fallOfWickets.length === 0
        ? 'no wickets yet'
        : innings.fallOfWickets.map((w) => `${w.runs}/${w.wicket} (${w.batter}, ${w.overs} overs)`).join('; '),
    );

    add(
      `${name}: top scorer`,
      topScorers(innings.batters, (batter) => `${batter.name}, ${batterSummary(batter)}`),
    );
    const bowled = innings.bowlers.filter((bowler) => bowler.legalBalls > 0 || bowler.runs > 0);
    if (bowled.length > 0) {
      add(
        `${name}: best bowling`,
        bestBowlers(bowled, (bowler) => `${bowler.name}, ${bowlingSummary(bowler)}`),
      );
    }

    const pairs = partnerships(inningsBalls);
    const best = leaders([...pairs.values()], (a, b) => b.runs - a.runs)[0];
    add(`${name}: highest partnership`, `${plural(best.runs, 'run')} off ${plural(best.balls, 'ball')}, ${best.batters.join(' and ')}`);

    const overs = overTotals(inningsBalls);
    const costliest = leaders(overs, (a, b) => b.runs - a.runs)
      .map((over) => `the ${ordinal(over.over + 1)} over, ${plural(over.runs, 'run')}, bowled by ${over.bowler}`)
      .join('; ');
    add(`${name}: most expensive over`, costliest);

    if (innings === current && live) {
      add('Current run rate', `${innings.runRate.toFixed(2)} runs per over`);
      const overNow = Math.floor(innings.legalBalls / BALLS_PER_OVER);
      const thisOver = inningsBalls.filter((ball) => ball.over === overNow);
      add(
        'This over so far',
        thisOver.length === 0
          ? `the ${ordinal(overNow + 1)} over has not started`
          : `the ${ordinal(overNow + 1)} over: ${thisOver.map(deliveryLabel).join(', ')}`,
      );

      const pairNow = [innings.striker, innings.nonStriker].sort();
      const partnership = pairs.get(pairNow.join('|')) ?? { runs: 0, balls: 0 };
      add('Current partnership', `${plural(partnership.runs, 'run')} off ${plural(partnership.balls, 'ball')}, ${pairNow.join(' and ')}`);
      for (const [label, batterName] of [
        ['Batter on strike', innings.striker],
        ['Non-striker', innings.nonStriker],
      ]) {
        const batter = innings.batters.find((entry) => entry.name === batterName);
        add(label, `${batter.name}, ${batterSummary(batter)}`);
      }
    }

    const notBatted = innings.battingOrder.slice(innings.nextBatterIndex);
    add(`${innings.battingTeam}: ${innings.completed ? 'did not bat' : 'yet to bat'}`, notBatted.length > 0 ? notBatted.join(', ') : 'nobody');

    for (const batter of innings.batters) allBatters.push({ ...batter, team: innings.battingTeam });
    for (const bowler of innings.bowlers) allBowlers.push({ ...bowler, team: innings.bowlingTeam });
    const lastFall = innings.fallOfWickets.at(-1);
    if (lastFall) latestWicket = lastFall;
  }

  if (scoreboard.target !== null) {
    const chasing = scoreboard.innings[1];
    add('Target', `${scoreboard.target} runs for ${chasing.battingTeam} to win`);
    if (live && scoreboard.chase && scoreboard.currentInnings === 2) {
      const { requiredRuns, ballsRemaining, requiredRunRate } = scoreboard.chase;
      add('Runs needed to win', `${plural(requiredRuns, 'run')} from ${plural(ballsRemaining, 'ball')}`);
      if (requiredRunRate !== null) add('Required run rate', `${requiredRunRate.toFixed(2)} runs per over`);
    }
  }

  // "What happened in the last over?": the latest over that was completed, ball by ball.
  const overEnd = [...balls]
    .reverse()
    .find((ball) => isLegalDelivery(ball.extraType) && ball.scoreAfter.legalBalls > 0 && ball.scoreAfter.legalBalls % BALLS_PER_OVER === 0);
  if (overEnd) {
    const overBalls = balls.filter((ball) => ball.innings === overEnd.innings && ball.over === overEnd.over);
    const runs = overBalls.reduce((sum, ball) => sum + ball.runs + ball.extras, 0);
    const wickets = overBalls.filter((ball) => ball.wicket).length;
    add(
      'Last completed over',
      `the ${ordinal(overEnd.over + 1)} over of the ${INNINGS_NAMES[overEnd.innings].toLowerCase()}, bowled by ${overEnd.bowler}: ` +
        `${overBalls.map(deliveryLabel).join(', ')} (${plural(runs, 'run')}, ${plural(wickets, 'wicket')}), ` +
        `${overEnd.battingTeam} ${overEnd.scoreAfter.runs}/${overEnd.scoreAfter.wickets} at the end of it`,
    );
  }

  if (lastBall) {
    add('Last ball', `${lastBall.over}.${lastBall.ball} overs, ${describeDelivery(lastBall)}`);
    add('Bowler of the last ball', lastBall.bowler);
  }
  if (latestWicket) {
    add('Last wicket', `${latestWicket.batter}, at ${latestWicket.runs}/${latestWicket.wicket} after ${latestWicket.overs} overs`);
  }

  // Leaders across both innings of this game.
  if (allBatters.length > 0) {
    add(
      'Top scorer of the game so far',
      topScorers(allBatters, (batter) => `${batter.name} (${batter.team}), ${batterSummary(batter)}`),
    );
    const sixes = allBatters.reduce((sum, batter) => sum + batter.sixes, 0);
    const fours = allBatters.reduce((sum, batter) => sum + batter.fours, 0);
    add('Sixes hit in this game so far', plural(sixes, 'six', 'sixes'));
    add('Fours hit in this game so far', plural(fours, 'four'));
    for (const [label, key, word, pluralWord] of [
      ['Most sixes by one batter', 'sixes', 'six', 'sixes'],
      ['Most fours by one batter', 'fours', 'four', 'fours'],
    ]) {
      const top = leaders(allBatters, (a, b) => b[key] - a[key]);
      add(label, top[0][key] === 0 ? `nobody has hit a ${word} yet` : top.map((b) => `${b.name}, ${plural(b[key], word, pluralWord)}`).join('; '));
    }
  }
  const qualified = allBatters.filter((batter) => batter.balls >= MIN_BALLS_FOR_STRIKE_RATE);
  if (qualified.length > 0) {
    add(
      'Highest strike rate',
      leaders(qualified, (a, b) => b.runs / b.balls - a.runs / a.balls)
        .map((b) => `${b.name}, ${strikeRate(b.runs, b.balls)} (${batterSummary(b)})`)
        .join('; ') + ` (among batters who faced at least ${MIN_BALLS_FOR_STRIKE_RATE} balls)`,
    );
  }
  const allBowled = allBowlers.filter((bowler) => bowler.legalBalls > 0 || bowler.runs > 0);
  if (allBowled.length > 0) {
    add(
      'Best bowling of the game so far',
      bestBowlers(allBowled, (bowler) => `${bowler.name} (${bowler.team}), ${bowlingSummary(bowler)}`),
    );
    const overBowlers = allBowled.filter((bowler) => bowler.legalBalls >= BALLS_PER_OVER);
    if (overBowlers.length > 0) {
      const economy = (bowler) => calculateRunRate(bowler.runs, bowler.legalBalls);
      add(
        'Best economy rate',
        leaders(overBowlers, (a, b) => economy(a) - economy(b))
          .map((bowler) => `${bowler.name}, ${economy(bowler).toFixed(2)} runs per over (${bowlingSummary(bowler)})`)
          .join('; ') + ' (among bowlers who bowled at least one over)',
      );
    }
  }

  // Every player's figures in this game.
  for (const batter of allBatters) {
    add(
      `${batter.name} batting for ${batter.team}`,
      `${batterSummary(batter)}, ${plural(batter.fours, 'four')}, ${plural(batter.sixes, 'six', 'sixes')}, ` +
        `strike rate ${strikeRate(batter.runs, batter.balls)}, ${batter.out ? `out (${batter.dismissal})` : 'not out'}`,
      batter.name,
    );
  }
  for (const bowler of allBowled) {
    add(
      `${bowler.name} bowling for ${bowler.team}`,
      `${bowlingSummary(bowler)}, economy ${calculateRunRate(bowler.runs, bowler.legalBalls).toFixed(2)}, ` +
        `${plural(bowler.wides, 'wide')}, ${plural(bowler.noBalls, 'no-ball')}`,
      bowler.name,
    );
  }
  for (const team of match.teams) add(`${team.name} squad`, team.players.join(', '));

  return {
    facts,
    asOf: {
      game: scoreboard.game,
      seq: lastBall?.seq ?? 0,
      innings: scoreboard.currentInnings,
      score: lastBall
        ? `${lastBall.battingTeam} ${lastBall.scoreAfter.runs}/${lastBall.scoreAfter.wickets} (${lastBall.scoreAfter.overs} overs)`
        : null,
    },
    names: [...match.teams.map((team) => team.name), ...teamOf.keys()],
  };
}
