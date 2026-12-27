import { Router } from 'express';
import { getAlertSettings, subscribeToAlerts, unsubscribeFromAlerts } from '../controllers/alerts.controller.js';
import { askQuestion } from '../controllers/ask.controller.js';
import { listMessages, postMessage } from '../controllers/chat.controller.js';
import { getBalls, getMatch, getSummaries, listMatches, simulate } from '../controllers/match.controller.js';
import { createPrediction, getLeaderboard, listMyPredictions } from '../controllers/prediction.controller.js';
import { postReaction } from '../controllers/reaction.controller.js';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { ROLES } from '../models/User.js';
import {
  alertSubscribeSchema,
  alertUnsubscribeSchema,
  askSchema,
  chatMessageSchema,
  predictionSchema,
  reactionSchema,
  simulateSchema,
} from '../validators/match.validators.js';

const router = Router();

router.get('/', listMatches);
router.get('/:id', getMatch);
router.get('/:id/balls', getBalls);
// G2: headline and three highlights of the last two finished innings.
router.get('/:id/summaries', getSummaries);
router.post('/:id/simulate', requireAuth, requireRole(ROLES.ADMIN), validateBody(simulateSchema), simulate);

// M4: over predictions and the leaderboard.
router.post('/:id/predictions', requireAuth, validateBody(predictionSchema), createPrediction);
router.get('/:id/predictions', requireAuth, listMyPredictions);
router.get('/:id/leaderboard', optionalAuth, getLeaderboard);

// M5: match chat. Reading is public like the scoreboard; posting needs a logged-in fan.
router.post('/:id/chat', requireAuth, validateBody(chatMessageSchema), postMessage);
router.get('/:id/chat', listMessages);

// Live reactions (🔥 👏 😮 😢): logged-in fans; sent to every fan in one batch a second.
router.post('/:id/reactions', requireAuth, validateBody(reactionSchema), postReaction);

// M6: "Ask the match". Works without logging in (the contract does not require a token); fans
// who are logged in get their own quota, everyone else shares a small one.
router.post('/:id/ask', optionalAuth, validateBody(askSchema), askQuestion);

// Bonus: wicket alerts (Web Push). Settings are public; turning alerts on or off needs a login.
router.get('/:id/alerts', getAlertSettings);
router.post('/:id/alerts', requireAuth, validateBody(alertSubscribeSchema), subscribeToAlerts);
router.delete('/:id/alerts', requireAuth, validateBody(alertUnsubscribeSchema), unsubscribeFromAlerts);

export default router;
