import { Request, Response } from 'express';
import { TradingOrchestrator } from '../services/TradingOrchestrator';

/** GET /health, GET /status, POST /restart */
export class SystemController {
  public constructor(private readonly orchestrator: TradingOrchestrator) {}

  /** UptimeRobot pings this every 5 minutes to keep the Render dyno awake. */
  public health = (_req: Request, res: Response): void => {
    res.json({
      ok: true,
      uptimeSec: Math.round(process.uptime()),
      state: this.orchestrator.strategy.getState(),
      time: new Date().toISOString(),
    });
  };

  public status = (_req: Request, res: Response): void => {
    res.json(this.orchestrator.buildSnapshot());
  };

  public restart = async (_req: Request, res: Response): Promise<void> => {
    res.json({ ok: true, message: 'Restarting engine…' });
    await this.orchestrator.softRestart();
  };

  /** GET|POST /test-login — verify SmartAPI credentials any time (incl. weekends). */
  public testLogin = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.orchestrator.testBrokerLogin();
    res.status(result.ok ? 200 : 502).json(result);
  };
}
