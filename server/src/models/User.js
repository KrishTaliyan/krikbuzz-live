import mongoose from 'mongoose';

export const ROLES = Object.freeze({ FAN: 'fan', ADMIN: 'admin' });

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    // The unique index is what really prevents duplicate accounts, even when two signups race.
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // select: false → queries never return the hash unless they explicitly ask for '+passwordHash'.
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: Object.values(ROLES), default: ROLES.FAN },
  },
  { timestamps: true },
);

export const User = mongoose.model('User', userSchema);

// The only user fields that are ever sent to a client.
export function toPublicUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}
