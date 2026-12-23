import { Router } from 'express';
import authRoutes from './auth.routes.js';
import healthRoutes, { statusRouter } from './health.routes.js';
import matchRoutes from './match.routes.js';

// Every API route is mounted under /api in app.js. This file lists them all in one place.
const apiRouter = Router();

apiRouter.use('/health', healthRoutes);
apiRouter.use('/status', statusRouter);
apiRouter.use('/auth', authRoutes);
apiRouter.use('/matches', matchRoutes);

export default apiRouter;
