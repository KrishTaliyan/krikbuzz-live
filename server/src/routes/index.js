import { Router } from 'express';
import healthRoutes from './health.routes.js';

// Every API route is mounted under /api in app.js. This file lists them all in one place.
const apiRouter = Router();

apiRouter.use('/health', healthRoutes);

export default apiRouter;
