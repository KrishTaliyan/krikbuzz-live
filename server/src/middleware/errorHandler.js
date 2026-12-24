import { config } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';

// Runs when no route matched the request.
export function notFound(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

// Express 5 forwards errors thrown in route handlers (including rejected promises
// from async handlers) to this function, so handlers do not need try/catch.
// Error responses always have the shape: { error: string, details?: array }.
// eslint-disable-next-line no-unused-vars -- Express needs all 4 parameters to treat this as an error handler.
export function errorHandler(err, req, res, next) {
  // HttpError sets `status`; body-parser sets `status` for malformed JSON (400)
  // and for bodies that are too large (413).
  const status = Number.isInteger(err.status) ? err.status : 500;
  // An HttpError is thrown on purpose and its message is written for the client, even for a 5xx
  // like "the AI service is unavailable, try again in a minute". Any other error is unexpected.
  const intended = status < 500 || err instanceof HttpError;

  if (!intended) {
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  }

  const body = {
    // Never leak internal error messages (database errors, stack traces) to clients.
    error: intended ? err.message : 'Internal server error',
  };
  if (err.details) body.details = err.details;
  if (intended && err.extra) Object.assign(body, err.extra);
  if (intended && err.headers) res.set(err.headers);
  if (!intended && config.nodeEnv === 'development') body.debug = err.message;

  res.status(status).json(body);
}
