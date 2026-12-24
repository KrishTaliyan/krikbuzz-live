import { Router } from 'express';
import { askQuestion } from '../controllers/ask.controller.js';
import { listMessages, postMessage } from '../controllers/chat.controller.js';
import { getBalls, getMatch, listMatches, simulate } from '../controllers/match.controller.js';
import { createPrediction, getLeaderboard, listMyPredictions } from '../controllers/prediction.controller.js';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { ROLES } from '../models/User.js';
import { askSchema, chatMessageSchema, predictionSchema, simulateSchema } from '../validators/match.validators.js';

const router = Router();

router.get('/', listMatches);
router.get('/:id', getMatch);
router.get('/:id/balls', getBalls);
router.post('/:id/simulate', requireAuth, requireRole(ROLES.ADMIN), validateBody(simulateSchema), simulate);

// M4: over predictions and the leaderboard.
router.post('/:id/predictions', requireAuth, validateBody(predictionSchema), createPrediction);
router.get('/:id/predictions', requireAuth, listMyPredictions);
router.get('/:id/leaderboard', optionalAuth, getLeaderboard);

// M5: match chat. Reading is public like the scoreboard; posting needs a logged-in fan.
router.post('/:id/chat', requireAuth, validateBody(chatMessageSchema), postMessage);
router.get('/:id/chat', listMessages);

// M6: "Ask the match". Works without logging in (the contract does not require a token); fans
// who are logged in get their own quota, everyone else shares a small one.
router.post('/:id/ask', optionalAuth, validateBody(askSchema), askQuestion);

export default router;
