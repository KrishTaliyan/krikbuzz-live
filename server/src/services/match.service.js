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

// The match plus a scoreboard calculated from the stored balls (never from cached totals).
export async function getMatchWithScoreboard(matchId) {
  const match = getMatchOrThrow(matchId);
  const { game, balls } = await loadCurrentGame(match.id);
  const scoreboard = balls.length > 0 ? buildScoreboard(match, game, balls) : createScoreboard(match, game);
  return {
    match: toMatchSummary(match),
    scoreboard,
    recentBalls: balls.slice(-12).map(toBallDto),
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
