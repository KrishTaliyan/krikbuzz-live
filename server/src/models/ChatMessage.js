import mongoose from 'mongoose';

export const CHAT_STATUSES = ['visible', 'held', 'rejected', 'expired'];
export const CHAT_MAX_LENGTH = 280;
// Chat is kept for 3 days, then MongoDB deletes it (TTL index): the demo match runs for weeks
// and the free database has 512 MB.
export const CHAT_RETENTION_SECONDS = 3 * 24 * 60 * 60;

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true }, // the sender's name when they posted
    text: { type: String, required: true, maxlength: CHAT_MAX_LENGTH },
    // visible: approved and published · held: waiting because the AI could not check it yet ·
    // rejected: blocked by moderation (kept as a record, never shown) · expired: held too long
    status: { type: String, enum: CHAT_STATUSES, required: true },
    moderation: {
      source: { type: String, enum: ['blocklist', 'ai', null], default: null },
      category: { type: String, default: null },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// Recent visible messages of a match (chat history).
chatMessageSchema.index({ matchId: 1, status: 1, createdAt: -1 });
// Held messages, oldest first, for the moderation retry.
chatMessageSchema.index({ status: 1, createdAt: 1 });
chatMessageSchema.index({ createdAt: 1 }, { expireAfterSeconds: CHAT_RETENTION_SECONDS });

export const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);

// The public shape of a message (never includes moderation details).
export function toChatDto(document) {
  const message = typeof document.toObject === 'function' ? document.toObject() : document;
  return {
    id: message._id.toString(),
    matchId: message.matchId,
    userId: message.userId.toString(),
    name: message.userName,
    text: message.text,
    createdAt: message.createdAt,
  };
}
