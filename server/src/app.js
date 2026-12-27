import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config/env.js';
import apiRouter from './routes/index.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { AlertService } from './services/alerts.service.js';
import { AskService } from './services/ask.service.js';
import { ChatService } from './services/chat.service.js';
import { LlmClient } from './services/llmClient.js';
import { Moderator } from './services/moderation.service.js';
import { ReactionService } from './services/reaction.service.js';

// Builds the Express app without starting a server or connecting to the database.
// Keeping this separate from index.js lets tests call the routes with Supertest.
// `simulators` maps matchId → running MatchSimulator (used by the admin /simulate route).
// `hub` is the WebSocket hub; index.js sets it once the HTTP server exists (used by /api/status).
// `llm` is the one AI client every AI feature shares, so a provider outage pauses them all at
// once. `chat` and `ask` use it by default (tests pass ones with a fake AI). `alerts` sends wicket
// alerts (index.js starts it; tests pass one with a fake sender). `reactions` batches live reactions. index.js also sets
// `commentator`, `summarizer` and `relay` (used by /api/status).
export function createApp({
  simulators = new Map(),
  hub = null,
  llm = new LlmClient(config.ai),
  chat = new ChatService({ moderator: new Moderator({ llm }) }),
  ask = new AskService({ llm, aiPerMinute: config.ai.askPerMinute }),
  alerts = new AlertService(config.push),
  reactions = new ReactionService(),
} = {}) {
  const app = express();
  app.set('trust proxy', config.trustProxyHops);
  app.locals.simulators = simulators;
  app.locals.hub = hub;
  app.locals.llm = llm;
  app.locals.chat = chat;
  app.locals.ask = ask;
  app.locals.alerts = alerts;
  app.locals.reactions = reactions;
  app.locals.commentator = null;
  app.locals.summarizer = null;
  app.locals.relay = null;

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
