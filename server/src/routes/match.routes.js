import { Router } from 'express';
import { getBalls, getMatch, listMatches, simulate } from '../controllers/match.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { ROLES } from '../models/User.js';
import { simulateSchema } from '../validators/match.validators.js';

const router = Router();

router.get('/', listMatches);
router.get('/:id', getMatch);
router.get('/:id/balls', getBalls);
router.post('/:id/simulate', requireAuth, requireRole(ROLES.ADMIN), validateBody(simulateSchema), simulate);

export default router;
