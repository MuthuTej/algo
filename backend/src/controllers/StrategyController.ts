import { Request, Response } from 'express';
import { TradingOrchestrator } from '../services/TradingOrchestrator';
import { ExitReason } from '../types';

/** POST /strategy/start, POST /strategy/stop, POST /squareoff */
export class StrategyController {
  public constructor(private readonly orchestrator: TradingOrchestrator) {}

  /**
   * Enable the strategy and, when hit mid-session, bring the engine up
   * immediately instead of waiting for the next 09:00 cron.
   */
  public start = async (_req: Request, res: Response): Promise<void> => {
    this.orchestrator.updateConfig({ enabled: true, killSwitch: false });
    await this.orchestrator.recoverOnBoot();
    res.json({ ok: true, state: this.orchestrator.strategy.getState() });
  };

  /** Disable new entries. An open position keeps trailing until it exits. */
  public stop = (_req: Request, res: Response): void => {
    this.orchestrator.updateConfig({ enabled: false });
    this.orchestrator.strategy.disarmLegs();
    res.json({
      ok: true,
      message: 'Strategy disabled — no new entries. Open position (if any) still trails.',
    });
  };

  public squareOff = async (_req: Request, res: Response): Promise<void> => {
    await this.orchestrator.squareOffAll(ExitReason.MANUAL);
    res.json({ ok: true, message: 'Square-off signal sent' });
  };
}
