import mongoose from 'mongoose';

// One device that asked for wicket alerts for one match (a browser push subscription).
// `endpoint` is the push service URL for that browser; `keys` encrypt the message so only that
// browser can read it. Subscriptions not renewed for 30 days are deleted (the app renews its
// subscription each time it opens), and ones the push service reports gone are deleted at once.
const alertSubscriptionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    endpoint: { type: String, required: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    lastAlertAt: { type: Date, default: null },
  },
  { timestamps: true },
);

alertSubscriptionSchema.index({ matchId: 1, endpoint: 1 }, { unique: true });
alertSubscriptionSchema.index({ matchId: 1, lastAlertAt: 1 });
alertSubscriptionSchema.index({ userId: 1 });
alertSubscriptionSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const AlertSubscription = mongoose.model('AlertSubscription', alertSubscriptionSchema);
