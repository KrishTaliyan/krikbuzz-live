import { getMatchOrThrow } from '../services/match.service.js';

// The AlertService instance lives in app.locals (created in app.js), so tests can give it a fake sender.

// Public: whether wicket alerts are offered and the key the browser subscribes with.
export function getAlertSettings(req, res) {
  getMatchOrThrow(req.params.id);
  res.json(req.app.locals.alerts.describe());
}

export async function subscribeToAlerts(req, res) {
  const match = getMatchOrThrow(req.params.id);
  await req.app.locals.alerts.subscribe(match.id, req.user, req.body.subscription);
  res.status(201).json({ subscribed: true });
}

export async function unsubscribeFromAlerts(req, res) {
  const match = getMatchOrThrow(req.params.id);
  await req.app.locals.alerts.unsubscribe(match.id, req.user, req.body.endpoint);
  res.status(204).end();
}
