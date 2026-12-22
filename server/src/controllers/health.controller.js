// Used by the challenge tests and by the hosting provider to check the server is up.
// The response shape is part of the required contract: { "status": "ok" }.
export function getHealth(req, res) {
  res.json({ status: 'ok' });
}
