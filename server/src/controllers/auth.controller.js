import * as authService from '../services/auth.service.js';

// Controllers only translate between HTTP and the service. The request body has
// already been validated by validateBody() in the route.

export async function signup(req, res) {
  const result = await authService.signup(req.body);
  res.status(201).json(result);
}

// The client's address for the failed-login limit. Render's traffic comes through Cloudflare,
// which sets CF-Connecting-IP to the real client address and overwrites any value a client sends.
// Render's own proxies in between vary from request to request, so X-Forwarded-For alone does not
// give a stable address there. Without Cloudflare (locally, in tests) Express's req.ip is used.
function clientAddress(req) {
  return req.get('cf-connecting-ip') || req.ip;
}

export async function login(req, res) {
  const result = await authService.login(req.body, { address: clientAddress(req) });
  res.json(result);
}

export function getCurrentUser(req, res) {
  res.json({ user: req.user });
}
