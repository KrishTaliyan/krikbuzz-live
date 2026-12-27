import mongoose from 'mongoose';

// Summaries are only shown for the current and the previous game; MongoDB deletes them after two days.
export const SUMMARY_RETENTION_SECONDS = 2 * 24 * 60 * 60;

const factSchema = new mongoose.Schema({ label: String, value: String }, { _id: false });
const highlightSchema = new mongoose.Schema(
  { text: { type: String, required: true }, facts: { type: [factSchema], default: [] } }, // the facts it was built from
  { _id: false },
);

// The summary of one finished innings: a headline and exactly three highlights.
const inningsSummarySchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    game: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, enum: [1, 2] },
    battingTeam: { type: String, required: true },
    score: { type: String, required: true }, // "145/6 (20.0 overs)"
    headline: { type: String, required: true },
    highlights: { type: [highlightSchema], validate: (list) => list.length === 3 },
    // template: written by our code · ai: written by the AI and checked. Shown with an "AI" tag only for 'ai'.
    source: { type: String, enum: ['ai', 'template'], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// One summary per innings, enforced by the database.
inningsSummarySchema.index({ matchId: 1, game: 1, innings: 1 }, { unique: true });
inningsSummarySchema.index({ createdAt: 1 }, { expireAfterSeconds: SUMMARY_RETENTION_SECONDS });

export const InningsSummary = mongoose.model('InningsSummary', inningsSummarySchema);

export function toSummaryDto(document) {
  const { matchId, game, innings, battingTeam, score, headline, highlights, source, createdAt } = document;
  return {
    matchId,
    game,
    innings,
    battingTeam,
    score,
    headline,
    highlights: highlights.map(({ text, facts }) => ({ text, facts: facts.map(({ label, value }) => ({ label, value })) })),
    source,
    createdAt,
  };
}
