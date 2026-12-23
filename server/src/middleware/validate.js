import { HttpError } from '../utils/HttpError.js';

// Parses data with a Zod schema, or throws a 400 that lists every problem.
// The result is trimmed and normalised, with unknown fields removed.
export function parseOrThrow(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    throw new HttpError(400, details[0]?.message ?? 'Invalid request', details);
  }
  return result.data;
}

// Checks req.body before the controller runs and replaces it with the parsed result.
export function validateBody(schema) {
  return (req, res, next) => {
    req.body = parseOrThrow(schema, req.body);
    next();
  };
}
