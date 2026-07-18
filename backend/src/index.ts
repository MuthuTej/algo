import http from 'http';
import { buildApp } from './app';
import { getDb, closeDb } from './database/db';
import { env, hasBrokerCredentials } from './config/env';
import { logger } from './utils/logger';
import { Scheduler } from './scheduler/Scheduler';
import { SocketServer } from './websocket/SocketServer';
import { TradingOrchestrator } from './services/TradingOrchestrator';

/**
 * Entry point — boots the personal trading engine:
 *   SQLite → orchestrator (all engines) → Express + Socket.IO → cron → recovery
 */
async function main(): Promise<void> {
  getDb(); // open + migrate the database first

  const orchestrator = new TradingOrchestrator();
  const app = buildApp(orchestrator);
  const server = http.createServer(app);

  const sockets = new SocketServer(orchestrator);
  sockets.attach(server);

  const scheduler = new Scheduler(orchestrator);
  scheduler.start();

  server.listen(env.port, () => {
    logger.info(`Trading engine listening on :${env.port}`, {
      module: 'Main',
      paperTradingDefault: env.paperTradingDefault,
      brokerCredentials: hasBrokerCredentials() ? 'present' : 'MISSING',
    });
  });

  // If we booted mid-session (deploy/crash), rebuild the session state.
  await orchestrator.recoverOnBoot();

  // ── graceful shutdown ────────────────────────────────────────────────
  const shutdown = (signal: string): void => {
    logger.info(`${signal} received — shutting down`, { module: 'Main' });
    scheduler.stop();
    sockets.close();
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    // Hard exit if close hangs (open sockets etc.)
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', { module: 'Main', reason: String(reason) });
  });
  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { module: 'Main', error: err.message, stack: err.stack });
  });
}

void main();
