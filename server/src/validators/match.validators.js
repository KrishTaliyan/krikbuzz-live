import { z } from 'zod';
import { CHAT_MAX_LENGTH } from '../models/ChatMessage.js';
import { BUCKETS, MARKETS, WICKET_CALLS } from '../models/Prediction.js';

// GET /api/matches/:id/balls?since=<seq>. Query values arrive as strings, so they are coerced.
export const ballsQuerySchema = z.object({
  since: z.coerce
    .number({ error: 'since must be a whole number' })
    .int('since must be a whole number')
    .min(0, 'since cannot be negative')
    .default(0),
});

// POST /api/matches/:id/predictions
//   { innings, over, bucket }                     the runs pick (the original contract, unchanged)
//   { innings, over, market: "wicket", call }     will a wicket fall in that over? call "yes" | "no"
// `over` uses the same 0-based numbering as balls (over 0 = balls 0.1 to 0.6); the upper limit
// depends on the match format and is checked by the service. Any other field (e.g. "points")
// is dropped: points are only ever calculated by the server.
const overFields = {
  innings: z.union([z.literal(1), z.literal(2)], { error: 'innings must be 1 or 2' }),
  over: z
    .number({ error: 'over must be a whole number' })
    .int('over must be a whole number')
    .min(0, 'over cannot be negative'),
};
const bucketError = `bucket must be one of: ${BUCKETS.join(', ')}`;
const callError = `call must be one of: ${WICKET_CALLS.join(', ')}`;
export const predictionSchema = z
  .object({
    ...overFields,
    market: z.enum(MARKETS, { error: `market must be one of: ${MARKETS.join(', ')}` }).default('runs'),
    bucket: z.enum(BUCKETS, { error: bucketError }).optional(),
    call: z.enum(WICKET_CALLS, { error: callError }).optional(),
  })
  .superRefine((pick, context) => {
    if (pick.market === 'runs' && !pick.bucket) context.addIssue({ code: 'custom', path: ['bucket'], message: bucketError });
    if (pick.market === 'wicket' && !pick.call) context.addIssue({ code: 'custom', path: ['call'], message: callError });
  })
  // Keep only the field that belongs to the pick type.
  .transform(({ market, bucket, call, ...over }) => (market === 'wicket' ? { ...over, market, call } : { ...over, market, bucket }));

// GET /api/matches/:id/leaderboard?limit=<n>
export const leaderboardQuerySchema = z.object({
  limit: z.coerce
    .number({ error: 'limit must be a whole number' })
    .int('limit must be a whole number')
    .min(1, 'limit must be at least 1')
    .max(100, 'limit can be at most 100')
    .default(20),
});

// POST /api/matches/:id/chat { text }. Whitespace runs become single spaces (one-line chat).
export const chatMessageSchema = z.object({
  text: z
    .string({ error: 'text is required' })
    .transform((text) => text.replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(1, 'Write a message first')
        .max(CHAT_MAX_LENGTH, `Messages can be at most ${CHAT_MAX_LENGTH} characters`)
        // Control characters are never part of a normal chat message.
        .refine((text) => !/[\u0000-\u001f\u007f]/.test(text), 'The message contains invalid characters'),
    ),
});

export const QUESTION_MAX_LENGTH = 200;

// POST /api/matches/:id/ask
export const askSchema = z.object({
  question: z
    .string({ error: 'question is required' })
    .transform((question) => question.replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(1, 'Ask a question first')
        .max(QUESTION_MAX_LENGTH, `Questions can be at most ${QUESTION_MAX_LENGTH} characters`)
        .refine((question) => !/[\u0000-\u001f\u007f]/.test(question), 'The question contains invalid characters'),
    ),
});

// GET /api/matches/:id/chat?limit=<n>
export const chatQuerySchema = z.object({
  limit: z.coerce
    .number({ error: 'limit must be a whole number' })
    .int('limit must be a whole number')
    .min(1, 'limit must be at least 1')
    .max(100, 'limit can be at most 100')
    .default(50),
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

// POST /api/matches/:id/alerts { subscription } with the browser's PushSubscription.toJSON().
// The keys are base64url strings of fixed sizes (a 65-byte public key, a 16-byte secret).
const base64url = (name, min, max) =>
  z
    .string({ error: `${name} is required` })
    .regex(/^[A-Za-z0-9_-]+={0,2}$/, `${name} must be base64url`)
    .min(min, `${name} is too short`)
    .max(max, `${name} is too long`);

export const alertSubscribeSchema = z.object({
  subscription: z.object(
    {
      endpoint: z.url({ protocol: /^https$/, error: 'endpoint must be an https URL' }).max(1000, 'endpoint is too long'),
      keys: z.object({ p256dh: base64url('keys.p256dh', 80, 100), auth: base64url('keys.auth', 16, 30) }, { error: 'keys are required' }),
    },
    { error: 'subscription is required' },
  ),
});

// DELETE /api/matches/:id/alerts { endpoint }
export const alertUnsubscribeSchema = z.object({
  endpoint: z.url({ protocol: /^https$/, error: 'endpoint must be an https URL' }).max(1000, 'endpoint is too long'),
});
