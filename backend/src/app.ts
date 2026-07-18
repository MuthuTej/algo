import express, { Express, NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { buildRouter } from './routes';
import { moduleLogger } from './utils/logger';
import { TradingOrchestrator } from './services/TradingOrchestrator';

const log = moduleLogger('App');

/** Build the Express app (separated from index.ts for testability). */
export function buildApp(orchestrator: TradingOrchestrator): Express {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.use(buildRouter(orchestrator));

  // 404
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Central error handler — never let a route crash the engine.
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    log.error('Unhandled route error', { error: err.message, stack: err.stack });
    res.status(500).json({ error: err.message });
  });

  return app;
}
