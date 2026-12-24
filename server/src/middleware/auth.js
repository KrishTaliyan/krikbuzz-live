import { getUserFromToken } from '../services/auth.service.js';
import { HttpError } from '../utils/HttpError.js';

// Requires a valid "Authorization: Bearer <token>" header and sets req.user = { id, name, email, role }.
export async function requireAuth(req, res, next) {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get('Authorization') ?? '');
  if (!match) {
    throw new HttpError(401, 'Authentication required');
  }

  req.user = await getUserFromToken(match[1]);
  next();
}

// For public routes that show a little more to a signed-in fan (e.g. "your rank" on the
// leaderboard). Without a header the request is anonymous; a bad or expired token is also
// treated as anonymous, so a stale token in the browser never breaks a public page.
export async function optionalAuth(req, res, next) {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get('Authorization') ?? '');
  req.user = null;
  if (match) {
    try {
      req.user = await getUserFromToken(match[1]);
    } catch {
      req.user = null;
    }
  }
  next();
}

// Use after requireAuth, e.g. router.post('/simulate', requireAuth, requireRole('admin'), handler).
// req.user.role was loaded from the database by requireAuth, so the client cannot influence it.
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }
    if (!allowedRoles.includes(req.user.role)) {
      throw new HttpError(403, 'You do not have permission to do this');
    }
    next();
  };
}
