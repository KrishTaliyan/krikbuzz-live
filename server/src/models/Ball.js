import mongoose from 'mongoose';

export const EXTRA_TYPES = ['wide', 'noball', 'bye', 'legbye'];
export const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'run out', 'stumped'];

// One delivery. Each ball holds enough facts to rebuild the whole scoreboard
// (see services/scoreboard.service.js).
const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    // Increases by 1 for every delivery of the match, forever (across innings and games).
    seq: { type: Number, required: true, min: 1 },
    // The demo match loops: game 1, game 2, ... each a full two-innings T20.
    game: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, enum: [1, 2] },
    over: { type: Number, required: true, min: 0 }, // 0-based
    ball: { type: Number, required: true, min: 1, max: 6 }, // legal ball number within the over
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    batter: { type: String, required: true }, // the striker who faced this delivery
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    runs: { type: Number, required: true, min: 0 }, // runs off the bat
    extras: { type: Number, required: true, min: 0 }, // wide/no-ball penalty, byes, leg byes
    extraType: { type: String, enum: EXTRA_TYPES, default: null },
    wicket: { type: Boolean, required: true },
    wicketType: { type: String, enum: WICKET_TYPES, default: null },
    dismissedBatter: { type: String, default: null },
    freeHit: { type: Boolean, default: false },
    // Innings totals right after this ball, so a client can show the score from any single ball.
    scoreAfter: {
      runs: Number,
      wickets: Number,
      legalBalls: Number,
      overs: String,
      runRate: Number,
    },
    commentary: { type: String, default: null }, // AI line, filled in later without blocking the feed
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// The database itself refuses two balls with the same seq in a match.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
// Loading one game's balls in order (scoreboard rebuilds).
ballSchema.index({ matchId: 1, game: 1, seq: 1 });

export const Ball = mongoose.model('Ball', ballSchema);

// The shape of a ball in API responses and WebSocket messages.
export function toBallDto(ball) {
  return {
    matchId: ball.matchId,
    seq: ball.seq,
    game: ball.game,
    innings: ball.innings,
    over: ball.over,
    ball: ball.ball,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runs: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    freeHit: ball.freeHit,
    scoreAfter: {
      runs: ball.scoreAfter.runs,
      wickets: ball.scoreAfter.wickets,
      legalBalls: ball.scoreAfter.legalBalls,
      overs: ball.scoreAfter.overs,
      runRate: ball.scoreAfter.runRate,
    },
    commentary: ball.commentary,
    createdAt: ball.createdAt,
  };
}
