import { ChatMessage, toChatDto } from '../models/ChatMessage.js';
import { HttpError } from '../utils/HttpError.js';
import { SlidingWindowLimiter } from '../utils/slidingWindowLimiter.js';
import { getMatchOrThrow } from './match.service.js';
import { matchEvents } from './matchEvents.js';

export const CHAT_RATE_LIMIT = 5;
export const CHAT_RATE_WINDOW_MS = 10_000;
// A held message that still could not be checked after this long is never published.
export const HOLD_MAX_MS = 10 * 60_000;
const RETRY_BATCH_SIZE = 20;

const REJECTION_REASONS = {
  abuse: 'It contains abusive language.',
  harassment: 'It insults or harasses someone.',
  hate: 'It contains hate speech.',
  sexual: 'It contains sexual content.',
  violence: 'It threatens or encourages violence.',
  spam: 'It looks like spam or advertising.',
  personal_data: 'It shares personal information.',
  other: 'It breaks the chat rules.',
};

// Match chat: who may post, how often, and what gets published.
//
// Order of checks for every message (POST /api/matches/:id/chat):
//   1. logged in (route middleware) and valid text (validator);
//   2. rate limit, BEFORE moderation: every attempt counts, including ones moderation rejects,
//      so moderation can never be used to get around the limit or to flood the AI provider;
//   3. moderation (local word list, then the AI);
//   4. store, then publish to every fan over the WebSocket.
//
// Safe fallback when the AI cannot answer (no key, provider down, out of quota, timeout, an
// unreadable reply): the message is stored as `held` and NOT published. The sender gets 202.
// retryHeld() checks held messages again once the AI is back and publishes only approved ones;
// a message still unchecked after 10 minutes expires. Nothing unmoderated reaches other fans.
export class ChatService {
  constructor({ moderator, events = matchEvents, limiter = null, now = Date.now }) {
    this.moderator = moderator;
    this.events = events;
    this.now = now;
    this.limiter = limiter ?? new SlidingWindowLimiter({ limit: CHAT_RATE_LIMIT, windowMs: CHAT_RATE_WINDOW_MS, now });
    this.retrying = null;
  }

  async post(matchId, user, text) {
    const match = getMatchOrThrow(matchId);

    const quota = this.limiter.tryConsume(user.id);
    if (!quota.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(quota.retryAfterMs / 1000));
      throw new HttpError(
        429,
        `You can send ${CHAT_RATE_LIMIT} messages every ${CHAT_RATE_WINDOW_MS / 1000} seconds. Try again in ${retryAfterSeconds} s.`,
        undefined,
        { headers: { 'Retry-After': String(retryAfterSeconds) }, extra: { retryAfterSeconds } },
      );
    }

    const verdict = await this.moderator.moderate(text);
    const base = { matchId: match.id, userId: user.id, userName: user.name, text };

    if (verdict.verdict === 'blocked') {
      await ChatMessage.create({ ...base, status: 'rejected', moderation: { source: verdict.source, category: verdict.category } });
      throw new HttpError(422, 'Message not posted: it breaks the chat rules', [
        { field: 'text', message: REJECTION_REASONS[verdict.category] ?? REJECTION_REASONS.other },
      ]);
    }

    if (verdict.verdict === 'unavailable') {
      console.warn(`[chat] moderation unavailable (${verdict.reason}); message held`);
      const held = await ChatMessage.create({ ...base, status: 'held', moderation: { source: null, category: null } });
      return { status: 'held', message: toChatDto(held) };
    }

    const saved = await ChatMessage.create({ ...base, status: 'visible', moderation: { source: verdict.source, category: null } });
    const message = toChatDto(saved);
    this.publish(message);
    return { status: 'visible', message };
  }

  // The latest visible messages of a match, oldest first.
  async list(matchId, { limit = 50 } = {}) {
    const match = getMatchOrThrow(matchId);
    const messages = await ChatMessage.find({ matchId: match.id, status: 'visible' }).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
    return messages.reverse().map(toChatDto);
  }

  // Runs on a timer: expires messages held too long, then checks the oldest held messages again
  // if the AI is available. Never runs twice at the same time.
  retryHeld() {
    this.retrying ??= this.runRetry().finally(() => {
      this.retrying = null;
    });
    return this.retrying;
  }

  async runRetry() {
    const result = { expired: 0, published: 0, rejected: 0 };
    const tooOld = new Date(this.now() - HOLD_MAX_MS);
    result.expired = (await ChatMessage.updateMany({ status: 'held', createdAt: { $lt: tooOld } }, { $set: { status: 'expired' } })).modifiedCount;

    if (!this.moderator.canCheckWithAi()) return result;
    const held = await ChatMessage.find({ status: 'held' }).sort({ createdAt: 1 }).limit(RETRY_BATCH_SIZE).lean();
    for (const message of held) {
      const verdict = await this.moderator.moderate(message.text);
      if (verdict.verdict === 'unavailable') break; // still down: try again on the next run

      const status = verdict.verdict === 'allowed' ? 'visible' : 'rejected';
      // Only a message that is still held is changed, so a message can never be published twice.
      const updated = await ChatMessage.findOneAndUpdate(
        { _id: message._id, status: 'held' },
        { $set: { status, moderation: { source: verdict.source, category: verdict.category } } },
        { returnDocument: 'after' },
      ).lean();
      if (!updated) continue;
      if (status === 'visible') {
        this.publish(toChatDto(updated));
        result.published += 1;
      } else {
        result.rejected += 1;
      }
    }
    return result;
  }

  // No `seq`: only ball messages carry seq (see websocket/matchHub.js).
  publish(message) {
    this.events.emit('broadcast', { matchId: message.matchId, message: { type: 'chat', message } });
  }
}
