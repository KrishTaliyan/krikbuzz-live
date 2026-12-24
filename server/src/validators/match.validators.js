import { z } from 'zod';
import { BUCKETS } from '../models/Prediction.js';

// GET /api/matches/:id/balls?since=<seq>. Query values arrive as strings, so they are coerced.
export const ballsQuerySchema = z.object({
  since: z.coerce
    .number({ error: 'since must be a whole number' })
    .int('since must be a whole number')
    .min(0, 'since cannot be negative')
    .default(0),
});

// POST /api/matches/:id/predictions { innings, over, bucket }
// `over` uses the same 0-based numbering as balls (over 0 = balls 0.1 to 0.6); the upper limit
// depends on the match format and is checked by the service. Any other field (e.g. "points")
// is dropped: points are only ever calculated by the server.
export const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)], { error: 'innings must be 1 or 2' }),
  over: z
    .number({ error: 'over must be a whole number' })
    .int('over must be a whole number')
    .min(0, 'over cannot be negative'),
  bucket: z.enum(BUCKETS, { error: `bucket must be one of: ${BUCKETS.join(', ')}` }),
});

// GET /api/matches/:id/leaderboard?limit=<n>
export const leaderboardQuerySchema = z.object({
  limit: z.coerce
    .number({ error: 'limit must be a whole number' })
    .int('limit must be a whole number')
    .min(1, 'limit must be at least 1')
    .max(100, 'limit can be at most 100')
    .default(20),
});

// POST /api/matches/:id/simulate: an admin can bowl extra deliveries right now.
export const simulateSchema = z.object({
  count: z
    .number({ error: 'count must be a number' })
    .int('count must be a whole number')
    .min(1, 'count must be at least 1')
    .max(12, 'count can be at most 12')
    .default(1),
});
