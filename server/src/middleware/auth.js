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
