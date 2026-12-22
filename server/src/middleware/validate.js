import { HttpError } from '../utils/HttpError.js';

// Checks req.body against a Zod schema before the controller runs.
// On success req.body is replaced with the parsed result: trimmed, normalised, and with
// unknown fields removed. On failure the client gets a 400 listing every problem.
export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});

    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      throw new HttpError(400, details[0]?.message ?? 'Invalid request body', details);
    }

    req.body = result.data;
    next();
  };
}
