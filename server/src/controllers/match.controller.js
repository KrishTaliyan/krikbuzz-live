import { parseOrThrow } from '../middleware/validate.js';
import { listSummaries } from '../services/inningsSummary.service.js';
import * as matchService from '../services/match.service.js';
import { ballsQuerySchema } from '../validators/match.validators.js';

export async function listMatches(req, res) {
  res.json({ matches: await matchService.listMatches() });
}

export async function getMatch(req, res) {
  res.json(await matchService.getMatchWithScoreboard(req.params.id));
}

export async function getBalls(req, res) {
  // Express 5 makes req.query read-only, so the parsed query is kept in a local variable.
  const { since } = parseOrThrow(ballsQuerySchema, req.query);
  res.json({ balls: await matchService.getBallsSince(req.params.id, since) });
}

export async function getSummaries(req, res) {
  res.json({ summaries: await listSummaries(req.params.id) });
}

export async function simulate(req, res) {
  const balls = await matchService.simulateBalls(req.app.locals.simulators, req.params.id, req.body.count);
  res.status(201).json({ balls });
}
