import { z } from 'zod';

// GET /api/matches/:id/balls?since=<seq>. Query values arrive as strings, so they are coerced.
export const ballsQuerySchema = z.object({
  since: z.coerce
    .number({ error: 'since must be a whole number' })
    .int('since must be a whole number')
    .min(0, 'since cannot be negative')
    .default(0),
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
