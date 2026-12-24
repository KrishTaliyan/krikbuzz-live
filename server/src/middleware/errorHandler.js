import { config } from '../config/env.js';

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

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  }

  const body = {
    // Never leak internal error messages (database errors, stack traces) to clients.
    error: status >= 500 ? 'Internal server error' : err.message,
  };
  if (err.details) body.details = err.details;
  if (status < 500 && err.extra) Object.assign(body, err.extra);
  if (status < 500 && err.headers) res.set(err.headers);
  if (status >= 500 && config.nodeEnv === 'development') body.debug = err.message;

  res.status(status).json(body);
}
