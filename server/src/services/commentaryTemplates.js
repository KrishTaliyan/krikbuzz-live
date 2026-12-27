// Commentary written by our own code from the ball data. Every ball is stored and sent with one,
// so fans see a line straight away; the AI line replaces it a few seconds later, and it stays when
// an AI line is not possible (the AI is not configured, down or over its budget, nobody is watching,
// or the AI's line failed its checks). These lines are stored with commentarySource 'template' and
// shown without the "AI" tag, so they are never passed off as AI.
//
// They only use the ball's stored facts, and the tests run every one of them through the same
// checks as AI lines (numbers, names, wickets, boundaries).

import { plural } from './matchFacts.js';
import { BALLS_PER_OVER, inningsIsOver, isLegalDelivery, MAX_WICKETS } from './scoreboard.service.js';

const MAX_LENGTH = 160;

// The result when this ball ended the second innings, e.g. "Kolkata Comets win by 4 wickets".
export function resultAfterBall(ball) {
  const { runs, wickets, target } = ball.scoreAfter;
  if (runs >= target) return `${ball.battingTeam} win by ${plural(MAX_WICKETS - wickets, 'wicket')}`;
  if (runs === target - 1) return 'the match is tied';
  return `${ball.bowlingTeam} win by ${plural(target - 1 - runs, 'run')}`;
}

// Picks a wording from the ball's seq, so a ball always gets the same line.
const pick = (variants, seq) => variants[seq % variants.length];

function mainLine(ball) {
  const { batter, bowler, seq } = ball;
  if (ball.wicket) {
    const out = ball.dismissedBatter;
    switch (ball.wicketType) {
      case 'bowled':
        return pick([`Bowled him! ${bowler} gets through ${out}.`, `Clean bowled! ${out} has to go and ${bowler} has the wicket.`], seq);
      case 'lbw':
        return pick([`Trapped in front! ${out} is lbw to ${bowler}.`, `Given out lbw, ${out} falls to ${bowler}.`], seq);
      case 'caught':
        return pick([`Caught! ${out} falls to ${bowler}.`, `OUT! ${out} is caught off ${bowler}.`], seq);
      case 'stumped':
        return `Stumped! ${out} is out and ${bowler} has the wicket.`;
      default:
        return pick([`Run out! ${out} has to walk back.`, `Run out! ${out} is short of the crease.`], seq);
    }
  }
  if (ball.extraType === 'wide') {
    return ball.extras > 1 ? `Wide from ${bowler}, and ${ball.extras} runs come from it.` : pick([`Wide from ${bowler}.`, `Wide called, an extra run for ${ball.battingTeam}.`], seq);
  }
  if (ball.extraType === 'noball') return `No-ball from ${bowler}${ball.runs > 0 ? ` and ${batter} adds ${plural(ball.runs, 'run')}` : ''}.`;
  if (ball.extraType === 'bye') return `${plural(ball.extras, 'bye')} to ${ball.battingTeam}.`;
  if (ball.extraType === 'legbye') return `${plural(ball.extras, 'leg bye')} to ${ball.battingTeam}.`;
  if (ball.runs === 6) return pick([`SIX! ${batter} clears the rope off ${bowler}.`, `SIX! ${batter} takes ${bowler} for a maximum.`, `That is huge! SIX for ${batter}.`], seq);
  if (ball.runs === 4) return pick([`FOUR! ${batter} finds the boundary off ${bowler}.`, `FOUR! Too good from ${batter}.`, `Cracking shot, FOUR for ${batter}.`], seq);
  if (ball.runs === 0) return pick([`${bowler} keeps it tight, no run.`, `Dot ball. ${batter} can't get it away.`, `No run. ${bowler} keeps ${batter} quiet.`], seq);
  return pick([`${batter} takes ${plural(ball.runs, 'run')}.`, `${plural(ball.runs, 'run')} to ${batter}.`], seq);
}

// One line of commentary for a stored ball, at most 160 characters.
export function templateLine(ball, match) {
  const { scoreAfter } = ball;
  const score = `${ball.battingTeam} ${scoreAfter.runs}/${scoreAfter.wickets}`;
  const striker = scoreAfter.batters.find((entry) => entry.name === ball.batter);
  const inningsOver = inningsIsOver(scoreAfter, match.oversPerInnings);

  // Extra context, most important first; added while the line stays short.
  const context = [];
  if (inningsOver) {
    context.push(ball.innings === 2 ? `That's the match: ${resultAfterBall(ball)}!` : `End of the innings, ${score} after ${scoreAfter.overs} overs.`);
  }
  if (striker) {
    const before = striker.runs - ball.runs;
    if (before < 100 && striker.runs >= 100) context.push(`HUNDRED for ${ball.batter}!`);
    else if (before < 50 && striker.runs >= 50) context.push(`FIFTY for ${ball.batter}!`);
  }
  if (!inningsOver) {
    if (ball.extraType === 'noball') context.push('Free hit coming up!');
    const overEnded = isLegalDelivery(ball.extraType) && scoreAfter.legalBalls % BALLS_PER_OVER === 0;
    if (scoreAfter.target !== null && (overEnded || ball.wicket)) {
      const ballsLeft = match.oversPerInnings * BALLS_PER_OVER - scoreAfter.legalBalls;
      context.push(`${ball.battingTeam} need ${plural(scoreAfter.target - scoreAfter.runs, 'run')} from ${plural(ballsLeft, 'ball')}.`);
    } else if (overEnded || ball.wicket) {
      context.push(`${score} after ${scoreAfter.overs} overs.`);
    }
  }
  const main = mainLine(ball);
  if (striker && ball.runs > 0) {
    const figures = `${striker.runs} off ${plural(striker.balls, 'ball')}`;
    context.push(main.includes(ball.batter) ? `Now on ${figures}.` : `${ball.batter} is on ${figures}.`);
  }

  let line = `${ball.freeHit ? 'Free hit: ' : ''}${main}`;
  for (const part of context) {
    if (line.length + 1 + part.length <= MAX_LENGTH) line += ` ${part}`;
  }
  return line;
}
