// Small wrapper around fetch so every API call handles JSON, auth headers and errors the same way.

// Empty in development (Vite proxies /api to the backend); the backend URL in production.
export const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

// The servers a fan's live connection can use. Normally just the API's own; with several backend
// instances (they share events through Redis) VITE_WS_URLS lists them all, comma separated.
const listedServers = (import.meta.env.VITE_WS_URLS ?? '').split(',').map((url) => url.trim().replace(/\/+$/, '')).filter(Boolean);
export const SOCKET_SERVERS = listedServers.length > 0 ? listedServers : [API_BASE_URL || window.location.origin];

// ws://… or wss://… for /ws?matchId=…&since=…, on the chosen server
export function matchSocketUrl(matchId, since, server = 0) {
  const base = SOCKET_SERVERS[server].replace(/^http/, 'ws');
  const params = new URLSearchParams({ matchId });
  if (since !== null && since !== undefined) params.set('since', String(since));
  return `${base}/ws?${params}`;
}

export class ApiError extends Error {
  constructor(message, status, details, body = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status; // 0 means the server could not be reached at all
    this.details = details;
    this.body = body; // the full error response, e.g. { retryAfterSeconds } on a 429
  }
}

// Responses the service worker served from this device's saved copy (no connection), with when it
// was saved. Kept beside the data rather than in it, so every response keeps the server's shape.
const savedCopies = new WeakMap();

// The time a response was saved, if it is a saved copy rather than live data; otherwise null.
export function savedAt(data) {
  return (data && savedCopies.get(data)) ?? null;
}

export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error; // the caller cancelled; not a real failure
    throw new ApiError('Cannot reach the Krikbuzz server. Check your connection and try again.', 0);
  }

  // Every server response is JSON, but guard against proxies returning HTML error pages.
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(data?.error ?? `Request failed (${response.status})`, response.status, data?.details, data);
  }
  const saved = response.headers.get('X-Krikbuzz-Saved-At');
  if (saved && data && typeof data === 'object') savedCopies.set(data, new Date(saved));
  return data;
}
