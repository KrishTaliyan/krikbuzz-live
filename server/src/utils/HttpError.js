// An error that already knows which HTTP status it should produce.
// Services throw it (e.g. `throw new HttpError(409, 'Email already registered')`)
// and the central error handler turns it into a JSON response.
// `headers` are added to the response (e.g. Retry-After) and `extra` fields to its body.
export class HttpError extends Error {
  constructor(status, message, details, { headers, extra } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
    this.headers = headers;
    this.extra = extra;
  }
}
