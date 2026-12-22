import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { ROLES, User, toPublicUser } from '../models/User.js';
import { HttpError } from '../utils/HttpError.js';

// Cost factor 10: tens of milliseconds per hash. Fast enough for logins,
// slow enough that guessing passwords from a stolen hash is expensive.
const BCRYPT_ROUNDS = 10;
const JWT_ALGORITHM = 'HS256';
const MONGO_DUPLICATE_KEY = 11000;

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

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;

  // One message for both "unknown email" and "wrong password", so the API
  // does not reveal which emails have accounts.
  if (!passwordMatches) {
    throw new HttpError(401, 'Invalid email or password');
  }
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
