import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config/env.js';
import apiRouter from './routes/index.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

// Builds the Express app without starting a server or connecting to the database.
// Keeping this separate from index.js lets tests call the routes with Supertest.
export function createApp() {
  const app = express();

  // Standard security headers. The API is called from a different origin (the Vercel
  // frontend), so responses must be readable cross-origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.clientOrigins }));
  app.use(express.json({ limit: '10kb' })); // our request bodies are tiny; reject anything large

  app.use('/api', apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
