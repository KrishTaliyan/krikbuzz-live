import { Router } from 'express';
import { getHealth, getStatus } from '../controllers/health.controller.js';

const router = Router();

router.get('/', getHealth);

export default router;

export const statusRouter = Router();

statusRouter.get('/', getStatus);
