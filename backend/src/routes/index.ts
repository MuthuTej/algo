import { Router } from 'express';
import { TradingOrchestrator } from '../services/TradingOrchestrator';
import { SystemController } from '../controllers/SystemController';
import { DataController } from '../controllers/DataController';
import { ConfigController } from '../controllers/ConfigController';
import { StrategyController } from '../controllers/StrategyController';

/**
 * REST API (no authentication — single-user personal service, per spec).
 *
 *   GET  /health          liveness (UptimeRobot target)
 *   GET  /status          full engine snapshot
 *   GET  /positions       open/today/recent positions + summaries
 *   GET  /trades          fills (?date=YYYY-MM-DD, ?limit=)
 *   GET  /logs            journal (?limit=, ?level=)
 *   GET  /config          strategy config
 *   POST /config          patch strategy config
 *   POST /strategy/start  enable + bring session up now
 *   POST /strategy/stop   disable new entries
 *   POST /squareoff       exit any open position at market
 *   POST /restart         soft restart (re-login + recover)
 */
export function buildRouter(orchestrator: TradingOrchestrator): Router {
  const router = Router();
  const system = new SystemController(orchestrator);
  const data = new DataController(orchestrator);
  const config = new ConfigController(orchestrator);
  const strategy = new StrategyController(orchestrator);

  router.get('/health', system.health);
  router.get('/status', system.status);
  router.get('/positions', data.positions);
  router.get('/trades', data.trades);
  router.get('/logs', data.logs);
  router.get('/config', config.get);
  router.post('/config', config.update);
  router.post('/strategy/start', strategy.start);
  router.post('/strategy/stop', strategy.stop);
  router.post('/squareoff', strategy.squareOff);
  router.post('/restart', system.restart);
  // both verbs so it can be tested from a phone browser's address bar
  router.get('/test-login', system.testLogin);
  router.post('/test-login', system.testLogin);

  return router;
}
