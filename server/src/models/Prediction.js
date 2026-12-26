import mongoose from 'mongoose';

// Runs scored in one over (all runs, including extras), in order. Neighbouring buckets are "adjacent".
export const BUCKETS = ['0-5', '6-10', '11+'];
export const PREDICTION_STATUSES = ['pending', 'scored', 'void'];

// Predictions are kept for a week, then MongoDB deletes them by itself (TTL index), so the demo
// match, which runs forever, cannot fill the free 512 MB database. The leaderboard therefore
// covers the last 7 days of play.
export const PREDICTION_RETENTION_SECONDS = 7 * 24 * 60 * 60;

// One fan's guess for the runs in one over.
const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Set by the server: the demo match loops, so "innings 1, over 4" exists once per game.
    game: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, enum: [1, 2] },
    over: { type: Number, required: true, min: 0 }, // 0-based, the same numbering as balls
    bucket: { type: String, required: true, enum: BUCKETS },
    // pending → scored when the over is complete; void if the innings ended before the over began.
    status: { type: String, enum: PREDICTION_STATUSES, default: 'pending' },
    // Everything below is written only by the server's scorer, from the stored balls.
    points: { type: Number, default: null },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, enum: [...BUCKETS, null], default: null },
    scoredAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// One prediction per fan per over, enforced by the database itself: when the same fan sends
// two requests at the same moment, both can pass the application's checks, but only one insert
// can succeed. The other fails with a duplicate-key error, which the API turns into 409.
predictionSchema.index({ matchId: 1, userId: 1, game: 1, innings: 1, over: 1 }, { unique: true });
// The scorer looks for pending predictions; the leaderboard adds up scored ones.
predictionSchema.index({ matchId: 1, status: 1 });
predictionSchema.index({ createdAt: 1 }, { expireAfterSeconds: PREDICTION_RETENTION_SECONDS });

// A wicket pick ran on the live site for about an hour on 26 Dec and was then removed: the brief
// allows one runs-bucket prediction per fan per over. Its picks, and the index that allowed two
// picks per over, are removed at startup, before the one-per-over index is built again (that
// unique index could not be built while a fan still had two picks for one over).
const REMOVED_INDEXES = ['matchId_1_userId_1_game_1_innings_1_over_1_market_1'];
predictionSchema.statics.cleanUpRemovedFeatures = async function cleanUpRemovedFeatures() {
  await this.collection.deleteMany({ market: 'wicket' });
  const existing = await this.collection.indexes().catch(() => []); // no collection yet: nothing to drop
  for (const name of REMOVED_INDEXES) {
    if (existing.some((index) => index.name === name)) await this.collection.dropIndex(name);
  }
};

export const Prediction = mongoose.model('Prediction', predictionSchema);

export function toPredictionDto(document) {
  const prediction = typeof document.toObject === 'function' ? document.toObject() : document;
  return {
    id: prediction._id.toString(),
    matchId: prediction.matchId,
    game: prediction.game,
    innings: prediction.innings,
    over: prediction.over,
    bucket: prediction.bucket,
    status: prediction.status,
    points: prediction.points,
    actualRuns: prediction.actualRuns,
    actualBucket: prediction.actualBucket,
    createdAt: prediction.createdAt,
    scoredAt: prediction.scoredAt,
  };
}
