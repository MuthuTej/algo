import { Request, Response } from 'express';
import { TradingOrchestrator } from '../services/TradingOrchestrator';
import { DEFAULT_CONFIG } from '../config/constants';
import { StrategyConfig } from '../types';

/** GET /config, POST /config */
export class ConfigController {
  public constructor(private readonly orchestrator: TradingOrchestrator) {}

  public get = (_req: Request, res: Response): void => {
    res.json(this.orchestrator.getConfig());
  };

  /**
   * Patch config keys. Types are validated against the defaults so a typo
   * from the app can't corrupt engine parameters mid-session.
   */
  public update = (req: Request, res: Response): void => {
    const patch = req.body as Record<string, unknown>;
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      res.status(400).json({ error: 'Body must be a JSON object of config keys' });
      return;
    }
    const errors: string[] = [];
    const clean: Partial<StrategyConfig> = {};
    for (const [key, value] of Object.entries(patch)) {
      const defaultValue = (DEFAULT_CONFIG as unknown as Record<string, unknown>)[key];
      if (defaultValue === undefined) {
        errors.push(`Unknown key: ${key}`);
        continue;
      }
      if (typeof value !== typeof defaultValue) {
        errors.push(`${key}: expected ${typeof defaultValue}, got ${typeof value}`);
        continue;
      }
      if (typeof value === 'number' && (!Number.isFinite(value) || value < 0)) {
        errors.push(`${key}: must be a finite non-negative number`);
        continue;
      }
      (clean as Record<string, unknown>)[key] = value;
    }
    if (errors.length > 0) {
      res.status(400).json({ error: 'Invalid config', details: errors });
      return;
    }
    res.json(this.orchestrator.updateConfig(clean));
  };
}
