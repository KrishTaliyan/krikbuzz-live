import { parseOrThrow } from '../middleware/validate.js';
import { chatQuerySchema } from '../validators/match.validators.js';

// The ChatService instance lives in app.locals (created in app.js), so tests can give it a fake AI.
export async function postMessage(req, res) {
  const { status, message } = await req.app.locals.chat.post(req.params.id, req.user, req.body.text);
  // 201: published to every fan. 202: accepted but held until moderation can check it.
  res.status(status === 'visible' ? 201 : 202).json({ status, message });
}

export async function listMessages(req, res) {
  const { limit } = parseOrThrow(chatQuerySchema, req.query);
  res.json({ messages: await req.app.locals.chat.list(req.params.id, { limit }) });
}
