import { endsInnings } from './cricket.js';

export const BUCKETS = [
  { id: '0-5', label: '0–5', spoken: '0 to 5 runs' },
  { id: '6-10', label: '6–10', spoken: '6 to 10 runs' },
  { id: '11+', label: '11+', spoken: '11 or more runs' },
];

// The over the app offers next: the one after the over being bowled. Mirrors the server's
// nextPredictableOver(), which is what actually accepts or refuses a prediction (an over locks
// at its first ball). Null during the last over of a game.
export function nextOverToPredict(latestBall, oversPerInnings) {
  if (!latestBall) return { game: 1, innings: 1, over: 0 };

  let { game, innings } = latestBall;
  let lastStartedOver = latestBall.over;
  if (endsInnings(latestBall, oversPerInnings)) {
    if (innings === 1) innings = 2;
    else {
      game += 1;
      innings = 1;
    }
    lastStartedOver = -1;
  }

  if (lastStartedOver + 1 < oversPerInnings) return { game, innings, over: lastStartedOver + 1 };
  if (innings === 1) return { game, innings: 2, over: 0 };
  return null;
}

// Legal balls still to come before `target` starts, when it is the next over of the innings
// being bowled (wides and no-balls can add deliveries). Null when the target starts a new innings.
export function legalBallsBeforeOver(latestBall, target) {
  if (!latestBall || latestBall.game !== target.game || latestBall.innings !== target.innings) return null;
  return Math.max(0, target.over * 6 - latestBall.scoreAfter.legalBalls);
}

// The second pick for each over: will a wicket fall? The points are the server's (8 for a right
// "yes", 2 for a right "no"); shown here only as a label.
export const WICKET_CALLS = [
  { id: 'yes', label: 'Yes', points: 8, spoken: 'Yes, a wicket will fall' },
  { id: 'no', label: 'No', points: 2, spoken: 'No wicket' },
];

// Predictions made before the wicket pick existed have no market: they are runs picks.
export const marketOf = (prediction) => prediction.market ?? 'runs';

export function isSameOver(prediction, target) {
  return prediction.game === target.game && prediction.innings === target.innings && prediction.over === target.over;
}

export function bucketLabel(bucketId) {
  return BUCKETS.find((bucket) => bucket.id === bucketId)?.label ?? bucketId;
}
