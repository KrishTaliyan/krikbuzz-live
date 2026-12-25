import { Ball, toBallDto } from '../models/Ball.js';
import { DEMO_MATCH } from '../simulator/demoMatch.js';
import { HttpError } from '../utils/HttpError.js';
import { buildScoreboard, createScoreboard } from './scoreboard.service.js';

// Matches the server knows about. Today that is only the always-live demo match.
const MATCHES = new Map([[DEMO_MATCH.id, DEMO_MATCH]]);

export function findMatch(matchId) {
  return MATCHES.get(matchId) ?? null;
}

export function getMatchOrThrow(matchId) {
  const match = findMatch(matchId);
  if (!match) throw new HttpError(404, `Match not found: ${matchId}`);
  return match;
}

function toMatchSummary(match) {
  return {
    id: match.id,
    title: match.title,
    format: match.format,
    oversPerInnings: match.oversPerInnings,
    status: 'live',
    teams: match.teams.map(({ code, name }) => ({ code, name })),
  };
}

export async function listMatches() {
  return Promise.all(
    [...MATCHES.values()].map(async (match) => {
      const lastBall = await Ball.findOne({ matchId: match.id }).sort({ seq: -1 }).lean();
      return {
        ...toMatchSummary(match),
        latest: lastBall
          ? {
              seq: lastBall.seq,
              game: lastBall.game,
              innings: lastBall.innings,
              battingTeam: lastBall.battingTeam,
              score: lastBall.scoreAfter,
            }
          : null,
      };
    }),
  );
}

// The balls of the game currently being played (the latest game in the database), in order.
export async function loadCurrentGame(matchId) {
  const lastBall = await Ball.findOne({ matchId }).sort({ seq: -1 }).select('game').lean();
  if (!lastBall) return { game: 1, balls: [] };
  const balls = await Ball.find({ matchId, game: lastBall.game }).sort({ seq: 1 }).lean();
  return { game: lastBall.game, balls };
}

// Every page load needs the same scoreboard until the next ball, and building it means reading the
// whole current game (up to ~260 balls) from MongoDB. So it is built once per newest ball and shared:
// requests that arrive while it is being built wait for that same build. It is still calculated
// only from the stored balls, never from running totals. The key is the newest ball's _id, not its
// seq, so a database that was emptied and refilled (seq starting again) never gets an old scoreboard.
const scoreboards = new Map(); // matchId -> { key, promise }

function scoreboardUpTo(match, newest) {
  const key = String(newest._id);
  const cached = scoreboards.get(match.id);
  if (cached?.key === key) return cached.promise;

  const promise = Ball.find({ matchId: match.id, game: newest.game, seq: { $lte: newest.seq } })
    .sort({ seq: 1 })
    .lean()
    .then((balls) => buildScoreboard(match, newest.game, balls));
  scoreboards.set(match.id, { key, promise });
  // A failed read is not kept: the next request tries again.
  promise.catch(() => {
    if (scoreboards.get(match.id)?.promise === promise) scoreboards.delete(match.id);
  });
  return promise;
}

// The match, its scoreboard and the last 12 balls of the current game. The 12 balls are read on
// every request (one small indexed query) so a commentary line saved after the scoreboard was
// built shows straight away; the scoreboard stops at the same newest ball, so the two always agree.
export async function getMatchWithScoreboard(matchId) {
  const match = getMatchOrThrow(matchId);
  const recent = await Ball.find({ matchId: match.id }).sort({ seq: -1 }).limit(12).lean();
  const newest = recent[0];
  if (!newest) return { match: toMatchSummary(match), scoreboard: createScoreboard(match, 1), recentBalls: [] };
  return {
    match: toMatchSummary(match),
    scoreboard: await scoreboardUpTo(match, newest),
    recentBalls: recent
      .filter((ball) => ball.game === newest.game)
      .reverse()
      .map(toBallDto),
  };
}

// Every stored ball with seq greater than `since`, oldest first.
export async function getBallsSince(matchId, since) {
  getMatchOrThrow(matchId);
  const balls = await Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean();
  return dropDeletedGameFragment(balls).map(toBallDto);
}

// Stored seqs are always contiguous, so a gap inside one read means an old game was deleted
// while the read was in progress (MongoDB returns large results in batches). The balls before the
// gap belong to that deleted game: return only the unbroken run up to the newest ball, exactly
// what the same request a moment later would get, so a replay never jumps inside its own results.
export function dropDeletedGameFragment(balls) {
  for (let i = balls.length - 1; i > 0; i -= 1) {
    if (balls[i].seq !== balls[i - 1].seq + 1) return balls.slice(i);
  }
  return balls;
}

// Admin: bowl `count` deliveries immediately (in addition to the automatic ones).
export async function simulateBalls(simulators, matchId, count) {
  const match = getMatchOrThrow(matchId);
  const simulator = simulators.get(match.id);
  if (!simulator) throw new HttpError(503, 'The simulator is not running for this match');

  const balls = [];
  for (let i = 0; i < count; i += 1) {
    balls.push(await simulator.simulateNextBall());
  }
  return balls;
}
