// Display helpers for balls and scores. They only format data the server sent; no cricket
// rules are calculated here (the server's scoreboard is the single source of truth).

export function overBall(ball) {
  return `${ball.over}.${ball.ball}`;
}

// What kind of delivery this was, used for colours and animations.
export function ballKind(ball) {
  if (ball.wicket) return 'wicket';
  if (ball.extraType === 'wide' || ball.extraType === 'noball') return 'extra';
  if (ball.runs === 6) return 'six';
  if (ball.runs === 4) return 'four';
  if (ball.runs === 0 && ball.extras === 0) return 'dot';
  return 'run';
}

// Short label for a ball chip: "W", "4", "6", "•", "wd", "1nb", "lb"…
export function ballChipLabel(ball) {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return ball.extras > 1 ? `${ball.extras}wd` : 'wd';
  if (ball.extraType === 'noball') return ball.runs > 0 ? `${ball.runs}nb` : 'nb';
  if (ball.extraType === 'bye') return `${ball.extras}b`;
  if (ball.extraType === 'legbye') return `${ball.extras}lb`;
  return ball.runs === 0 ? '•' : String(ball.runs);
}

const WICKET_TEXT = {
  caught: 'caught',
  bowled: 'bowled',
  lbw: 'lbw',
  'run out': 'run out',
  stumped: 'stumped',
};

// One factual line about a delivery, e.g. "Neel Mukherjee to Ishaan Rao, FOUR".
export function describeBall(ball) {
  const who = `${ball.bowler} to ${ball.batter}`;
  if (ball.wicket) return `${who}, OUT! ${ball.dismissedBatter} ${WICKET_TEXT[ball.wicketType] ?? ball.wicketType}`;
  if (ball.extraType === 'wide') return `${who}, wide`;
  if (ball.extraType === 'noball') return `${who}, no-ball${ball.runs > 0 ? ` and ${plural(ball.runs, 'run')} off the bat` : ''}`;
  if (ball.extraType === 'bye') return `${who}, ${plural(ball.extras, 'bye')}`;
  if (ball.extraType === 'legbye') return `${who}, ${plural(ball.extras, 'leg bye')}`;
  if (ball.runs === 6) return `${who}, SIX`;
  if (ball.runs === 4) return `${who}, FOUR`;
  if (ball.runs === 0) return `${who}, no run`;
  return `${who}, ${plural(ball.runs, 'run')}`;
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function strikeRate(runs, balls) {
  return balls === 0 ? '0.0' : ((runs / balls) * 100).toFixed(1);
}

export function ordinalInnings(number) {
  return number === 1 ? '1st innings' : '2nd innings';
}

// True when this ball finished its innings (so the full scorecard should be refreshed).
export function endsInnings(ball, oversPerInnings) {
  const { scoreAfter } = ball;
  return (
    scoreAfter.wickets >= 10 ||
    scoreAfter.legalBalls >= oversPerInnings * 6 ||
    (scoreAfter.target !== null && scoreAfter.runs >= scoreAfter.target)
  );
}
