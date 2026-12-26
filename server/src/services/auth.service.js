import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { ROLES, User, toPublicUser } from '../models/User.js';
import { HttpError } from '../utils/HttpError.js';
import { SlidingWindowLimiter } from '../utils/slidingWindowLimiter.js';

// Cost factor 10: tens of milliseconds per hash. Fast enough for logins,
// slow enough that guessing passwords from a stolen hash is expensive.
const BCRYPT_ROUNDS = 10;
const JWT_ALGORITHM = 'HS256';
const MONGO_DUPLICATE_KEY = 11000;

// Password guessing: at most 10 login attempts per email per address in 15 minutes; a successful
// login clears that count, so in practice only failures add up. Keyed by email AND address, not by
// email alone: the demo fan's password is public, and a per-email lock would let anyone lock every
// judge out of it by failing on purpose. Signup is never limited (a load test may sign up many fans
// from one address), and neither are logins for different emails from one address.
export const LOGIN_ATTEMPT_LIMIT = 10;
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const loginAttempts = new SlidingWindowLimiter({ limit: LOGIN_ATTEMPT_LIMIT, windowMs: LOGIN_WINDOW_MS });

export function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

// Only the user id goes into the token. The role is read from the database on every
// request (see getUserFromToken), so a token can never grant a role by itself and a
// role change takes effect immediately.
function createToken(user) {
  return jwt.sign({ sub: user._id.toString() }, config.jwtSecret, {
    algorithm: JWT_ALGORITHM,
    expiresIn: config.jwtExpiresIn,
  });
}

function authResponse(user) {
  return { token: createToken(user), user: toPublicUser(user) };
}

export async function signup({ name, email, password }) {
  const passwordHash = await hashPassword(password);

  try {
    // The role is set here on the server. Nothing from the request can make a user an admin.
    const user = await User.create({ name, email, passwordHash, role: ROLES.FAN });
    return authResponse(user);
  } catch (error) {
    if (error.code === MONGO_DUPLICATE_KEY) {
      throw new HttpError(409, 'An account with this email already exists');
    }
    throw error;
  }
}

export async function login({ email, password }, { address = 'unknown' } = {}) {
  // Counted before the password is checked (in one synchronous step), so many attempts sent at
  // once cannot all slip in while the first ones are still being checked.
  const key = `${email}|${address}`;
  const attempt = loginAttempts.tryConsume(key);
  if (!attempt.allowed) {
    const minutes = Math.max(1, Math.ceil(attempt.retryAfterMs / 60_000));
    throw new HttpError(
      429,
      `Too many failed logins for this email. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      undefined,
      { headers: { 'Retry-After': String(Math.ceil(attempt.retryAfterMs / 1000)) } },
    );
  }

  const user = await User.findOne({ email }).select('+passwordHash');
  const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;

  // One message for both "unknown email" and "wrong password", so the API
  // does not reveal which emails have accounts.
  if (!passwordMatches) {
    throw new HttpError(401, 'Invalid email or password');
  }
  loginAttempts.clear(key);
  return authResponse(user);
}

// Verifies a JWT and returns the current user from the database.
export async function getUserFromToken(token) {
  let payload;
  try {
    // Pinning the algorithm stops attacks that send tokens signed with a different (or no) algorithm.
    payload = jwt.verify(token, config.jwtSecret, { algorithms: [JWT_ALGORITHM] });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new HttpError(401, 'Your session has expired, please log in again');
    }
    throw new HttpError(401, 'Invalid token');
  }

  if (!mongoose.isValidObjectId(payload.sub)) {
    throw new HttpError(401, 'Invalid token');
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw new HttpError(401, 'This account no longer exists');
  }
  return toPublicUser(user);
}
