import * as authService from '../services/auth.service.js';

// Controllers only translate between HTTP and the service. The request body has
// already been validated by validateBody() in the route.

export async function signup(req, res) {
  const result = await authService.signup(req.body);
  res.status(201).json(result);
}

export async function login(req, res) {
  const result = await authService.login(req.body, { address: req.ip });
  res.json(result);
}

export function getCurrentUser(req, res) {
  res.json({ user: req.user });
}
