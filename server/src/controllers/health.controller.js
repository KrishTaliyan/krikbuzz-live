import { describeAi, getServiceStatus, isDatabaseConnected } from '../services/status.service.js';

// Used by the challenge tests and by the hosting provider to check the server is up.
// The response shape is part of the required contract: { "status": "ok" }.
export function getHealth(req, res) {
  res.json({ status: 'ok' });
}

// Detailed status for the uptime monitor: 503 when the database is down or the match has stalled.
export function getStatus(req, res) {
  const { healthy, body } = getServiceStatus({
    simulators: req.app.locals.simulators,
    hub: req.app.locals.hub,
    databaseConnected: isDatabaseConnected(),
    ai: describeAi(req.app.locals),
    alerts: req.app.locals.alerts?.status() ?? null,
    relay: req.app.locals.relay?.status() ?? null,
  });
  res.set('Cache-Control', 'no-store');
  res.status(healthy ? 200 : 503).json(body);
}
