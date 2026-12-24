import { parseOrThrow } from '../middleware/validate.js';
import * as predictionService from '../services/prediction.service.js';
import { leaderboardQuerySchema } from '../validators/match.validators.js';

export async function createPrediction(req, res) {
  const prediction = await predictionService.createPrediction(req.params.id, req.user.id, req.body);
  res.status(201).json({ prediction });
}

export async function listMyPredictions(req, res) {
  res.json(await predictionService.listMyPredictions(req.params.id, req.user.id));
}

export async function getLeaderboard(req, res) {
  const { limit } = parseOrThrow(leaderboardQuerySchema, req.query);
  res.json(await predictionService.getLeaderboard(req.params.id, { limit, userId: req.user?.id ?? null }));
}
