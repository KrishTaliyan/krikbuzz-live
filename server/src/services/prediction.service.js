import { Ball } from '../models/Ball.js';
import { BUCKETS, Prediction, toPredictionDto } from '../models/Prediction.js';
import { User } from '../models/User.js';
import { HttpError } from '../utils/HttpError.js';
import { getMatchOrThrow } from './match.service.js';
import { buildRecord, levelFor } from './rewards.service.js';
import { BALLS_PER_OVER, inningsIsOver, isLegalDelivery } from './scoreboard.service.js';

const MONGO_DUPLICATE_KEY = 11000;
export const POINTS_EXACT = 10;
export const POINTS_ADJACENT = 3;

// ---------------------------------------------------------------------------------------------
// The rules, as pure functions of stored data.
// ---------------------------------------------------------------------------------------------

// Runs in an over → its bucket. The runs are the team's: off the bat plus every extra.
export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

// 10 for the right bucket, 3 for a neighbouring one, otherwise 0. "0-5" and "11+" are not neighbours.
export function pointsFor(predictedBucket, actualBucket) {
  const distance = Math.abs(BUCKETS.indexOf(predictedBucket) - BUCKETS.indexOf(actualBucket));
  if (distance === 0) return POINTS_EXACT;
  if (distance === 1) return POINTS_ADJACENT;
  return 0;
}

// Where the match stands for predictions, from its newest stored ball:
//   game, innings: the innings fans can currently predict;
//   lastStartedOver: the newest over of that innings with at least one ball bowled (-1 if none).
// An over is locked from its first delivery, even if that delivery is a wide or a no-ball.
export function predictionWindow(latestBall, oversPerInnings) {
  if (!latestBall) return { game: 1, innings: 1, lastStartedOver: -1 };
  if (inningsIsOver(latestBall.scoreAfter, oversPerInnings)) {
    // The innings just ended: the next one (or the next game) has not started yet.
    return latestBall.innings === 1
      ? { game: latestBall.game, innings: 2, lastStartedOver: -1 }
      : { game: latestBall.game + 1, innings: 1, lastStartedOver: -1 };
  }
  return { game: latestBall.game, innings: latestBall.innings, lastStartedOver: latestBall.over };
}

// The over the app offers fans next: the one after the over being bowled. Null during the
// last over of a game (the next game's first over opens as soon as this game ends).
export function nextPredictableOver(latestBall, oversPerInnings) {
  const { game, innings, lastStartedOver } = predictionWindow(latestBall, oversPerInnings);
  if (lastStartedOver + 1 < oversPerInnings) return { game, innings, over: lastStartedOver + 1 };
  if (innings === 1) return { game, innings: 2, over: 0 };
  return null;
}

// Has this innings finished, judging by the newest stored ball?
function inningsHasEnded({ game, innings }, latestBall, oversPerInnings) {
  if (!latestBall || latestBall.game < game) return false;
  if (latestBall.game > game) return true;
  if (latestBall.innings !== innings) return latestBall.innings > innings;
  return inningsIsOver(latestBall.scoreAfter, oversPerInnings);
}

// Decides one over from its stored balls:
//   complete: six legal balls bowled, or the innings ended part-way through it → score it;
//   void: the innings ended before the over began (or its balls were deleted) → nobody scores;
//   pending: still being bowled, or not started yet.
export function decideOver(target, overBalls, latestBall, oversPerInnings) {
  const legalBalls = overBalls.filter((ball) => isLegalDelivery(ball.extraType)).length;
  const runs = overBalls.reduce((total, ball) => total + ball.runs + ball.extras, 0);
  const complete = { status: 'complete', runs, bucket: bucketForRuns(runs) };

  if (legalBalls >= BALLS_PER_OVER) return complete;
  if (inningsHasEnded(target, latestBall, oversPerInnings)) {
    return overBalls.length > 0 ? complete : { status: 'void' };
  }
  return { status: 'pending' };
}

// ---------------------------------------------------------------------------------------------
// Database operations.
// ---------------------------------------------------------------------------------------------

function findLatestBall(matchId) {
  return Ball.findOne({ matchId }).sort({ seq: -1 }).lean();
}

// POST /api/matches/:id/predictions
//
// Timing: the check reads the newest stored ball. A ball is stored before any fan is told
// about it, so if a fan has seen the first ball of an over, this read sees it too and the
// prediction is refused. The database's unique index then guarantees one prediction per fan
// per over, even for simultaneous requests.
export async function createPrediction(matchId, userId, { innings, over, bucket }) {
  const match = getMatchOrThrow(matchId);
  if (over >= match.oversPerInnings) {
    throw new HttpError(400, `over must be between 0 and ${match.oversPerInnings - 1}`, [
      { field: 'over', message: `An innings has ${match.oversPerInnings} overs, numbered from 0` },
    ]);
  }

  const window = predictionWindow(await findLatestBall(match.id), match.oversPerInnings);
  if (innings < window.innings) {
    throw new HttpError(409, `Innings ${innings} is already over, so its overs can no longer be predicted`);
  }
  if (innings === window.innings && over <= window.lastStartedOver) {
    throw new HttpError(409, `Over ${over} of innings ${innings} has already started, so predictions for it are locked`);
  }

  try {
    const prediction = await Prediction.create({ matchId: match.id, userId, game: window.game, innings, over, bucket });
    return toPredictionDto(prediction);
  } catch (error) {
    if (error.code === MONGO_DUPLICATE_KEY) {
      throw new HttpError(409, `You have already predicted over ${over} of innings ${innings}`);
    }
    throw error;
  }
}

// GET /api/matches/:id/predictions: the signed-in fan's own predictions, newest first, the over
// the app should offer next, and the fan's record (points, streak, level, badges) worked out from
// every scored prediction, in the order the overs were bowled.
export async function listMyPredictions(matchId, userId, { limit = 20 } = {}) {
  const match = getMatchOrThrow(matchId);
  const [predictions, latestBall, scored] = await Promise.all([
    Prediction.find({ matchId: match.id, userId }).sort({ createdAt: -1 }).limit(limit).lean(),
    findLatestBall(match.id),
    Prediction.find({ matchId: match.id, userId, status: 'scored' })
      .sort({ game: 1, innings: 1, over: 1, createdAt: 1 })
      .select('points bucket actualBucket actualRuns market call')
      .lean(),
  ]);
  return {
    predictions: predictions.map(toPredictionDto),
    next: nextPredictableOver(latestBall, match.oversPerInnings),
    record: buildRecord(scored),
  };
}

// Scores every pending prediction whose over is now decided. Safe to run at any time and any
// number of times: each update only touches predictions that are still pending, and the result
// depends only on stored balls. Returns the overs it settled.
export async function scorePendingPredictions(matchId) {
  const match = getMatchOrThrow(matchId);
  const pendingOvers = await Prediction.aggregate([
    { $match: { matchId: match.id, status: 'pending' } },
    { $group: { _id: { game: '$game', innings: '$innings', over: '$over' } } },
    { $sort: { '_id.game': 1, '_id.innings': 1, '_id.over': 1 } },
  ]);
  if (pendingOvers.length === 0) return [];

  const latestBall = await findLatestBall(match.id);
  const settled = [];

  for (const { _id: target } of pendingOvers) {
    const overBalls = await Ball.find({ matchId: match.id, ...target }).select('runs extras extraType').lean();
    const outcome = decideOver(target, overBalls, latestBall, match.oversPerInnings);
    if (outcome.status === 'pending') continue;

    const stillPending = { matchId: match.id, ...target, status: 'pending' };
    const scoredAt = new Date();
    if (outcome.status === 'void') {
      await Prediction.updateMany(stillPending, { $set: { status: 'void', points: 0, scoredAt } });
    } else {
      // One update per bucket, all in a single round trip.
      await Prediction.bulkWrite(
        BUCKETS.map((bucket) => ({
          updateMany: {
            filter: { ...stillPending, bucket },
            update: {
              $set: {
                status: 'scored',
                points: pointsFor(bucket, outcome.bucket),
                actualRuns: outcome.runs,
                actualBucket: outcome.bucket,
                scoredAt,
              },
            },
          },
        })),
      );
    }
    settled.push({ ...target, status: outcome.status, runs: outcome.runs ?? null, bucket: outcome.bucket ?? null });
  }
  return settled;
}

// GET /api/matches/:id/leaderboard: totals added up from the stored, server-scored predictions.
// Fans with equal points and exact hits share a rank (1, 2, 2, 4).
export async function getLeaderboard(matchId, { limit = 20, userId = null } = {}) {
  const match = getMatchOrThrow(matchId);
  const totals = await Prediction.aggregate([
    { $match: { matchId: match.id, status: 'scored' } },
    {
      $group: {
        _id: '$userId',
        points: { $sum: '$points' },
        predictions: { $sum: 1 },
        exact: { $sum: { $cond: [{ $eq: ['$points', POINTS_EXACT] }, 1, 0] } },
        close: { $sum: { $cond: [{ $eq: ['$points', POINTS_ADJACENT] }, 1, 0] } },
      },
    },
    { $lookup: { from: User.collection.name, localField: '_id', foreignField: '_id', as: 'user' } },
    { $unwind: '$user' }, // drops fans whose account no longer exists
    { $sort: { points: -1, exact: -1, 'user.name': 1, _id: 1 } },
    { $project: { _id: 1, points: 1, predictions: 1, exact: 1, close: 1, name: '$user.name' } },
  ]);

  let rank = 0;
  const ranked = totals.map((row, index) => {
    const previous = totals[index - 1];
    if (!previous || previous.points !== row.points || previous.exact !== row.exact) rank = index + 1;
    return {
      rank,
      userId: row._id.toString(),
      name: row.name,
      points: row.points,
      predictions: row.predictions,
      exact: row.exact,
      close: row.close,
      level: (({ id, name }) => ({ id, name }))(levelFor(row.points)),
    };
  });

  return {
    matchId: match.id,
    players: ranked.length,
    leaderboard: ranked.slice(0, limit),
    me: userId ? (ranked.find((entry) => entry.userId === userId.toString()) ?? null) : null,
  };
}
