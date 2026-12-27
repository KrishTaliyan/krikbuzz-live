import mongoose from 'mongoose';

export const EXTRA_TYPES = ['wide', 'noball', 'bye', 'legbye'];
export const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'run out', 'stumped'];

// _id: false → these nested objects are plain values, not separate sub-documents.
const batterFiguresSchema = new mongoose.Schema(
  { name: String, runs: Number, balls: Number, fours: Number, sixes: Number, out: Boolean },
  { _id: false },
);
const bowlerFiguresSchema = new mongoose.Schema(
  { name: String, overs: String, runs: Number, wickets: Number },
  { _id: false },
);
const scoreAfterSchema = new mongoose.Schema(
  {
    runs: Number,
    wickets: Number,
    legalBalls: Number,
    overs: String,
    runRate: Number,
    target: { type: Number, default: null },
    batters: [batterFiguresSchema], // at the crease after this ball, striker first
    bowler: { type: bowlerFiguresSchema, default: null }, // this ball's bowler
  },
  { _id: false },
);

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
    // Innings state right after this ball, so a client can show the score from any single ball.
    scoreAfter: { type: scoreAfterSchema, required: true },
    // One line of commentary. 'template' = written by our code from the ball's facts, stored with the
    // ball; 'ai' = written by the AI a few seconds later, checked against the same facts, and put in
    // place of the template line without blocking the feed (see services/commentary.service.js).
    commentary: { type: String, default: null },
    commentarySource: { type: String, enum: ['ai', 'template', null], default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// The database itself refuses two balls with the same seq in a match.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
// Loading one game's balls in order (scoreboard rebuilds).
ballSchema.index({ matchId: 1, game: 1, seq: 1 });

export const Ball = mongoose.model('Ball', ballSchema);

// The shape of a ball in API responses and WebSocket messages.
// Accepts a Mongoose document or a plain object from .lean().
export function toBallDto(document) {
  const ball = typeof document.toObject === 'function' ? document.toObject() : document;
  const { scoreAfter } = ball;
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
      runs: scoreAfter.runs,
      wickets: scoreAfter.wickets,
      legalBalls: scoreAfter.legalBalls,
      overs: scoreAfter.overs,
      runRate: scoreAfter.runRate,
      target: scoreAfter.target ?? null,
      batters: (scoreAfter.batters ?? []).map(({ name, runs, balls, fours, sixes, out }) => ({
        name,
        runs,
        balls,
        fours,
        sixes,
        out,
      })),
      bowler: scoreAfter.bowler
        ? {
            name: scoreAfter.bowler.name,
            overs: scoreAfter.bowler.overs,
            runs: scoreAfter.bowler.runs,
            wickets: scoreAfter.bowler.wickets,
          }
        : null,
    },
    commentary: ball.commentary,
    // Lines stored before sources were recorded were all written by the AI.
    commentarySource: ball.commentarySource ?? (ball.commentary ? 'ai' : null),
    createdAt: ball.createdAt,
  };
}
