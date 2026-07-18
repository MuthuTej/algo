import { StrategyConfig } from '../types';

/**
 * RiskEngine — pure decision logic, no I/O, fully unit-testable.
 * The orchestrator feeds it live numbers; it answers two questions:
 *   1. May a new trade be entered right now?
 *   2. Has a daily limit been breached (forcing square-off + stop)?
 */
export interface RiskContext {
  /** Realized PnL for today (rupees, negative = loss) */
  realizedPnl: number;
  /** Unrealized PnL of the open position, 0 when flat */
  unrealizedPnl: number;
  /** Completed BUY entries today */
  tradesToday: number;
  /** Whether a position is currently open */
  positionOpen: boolean;
}

export type RiskVerdict = { allowed: true } | { allowed: false; reason: string };

export type LimitBreach = 'DAILY_LOSS_LIMIT' | 'DAILY_PROFIT_TARGET' | 'KILL_SWITCH' | null;

export class RiskEngine {
  public constructor(private readonly getConfig: () => StrategyConfig) {}

  /** Gate for new entries. */
  public canEnterTrade(ctx: RiskContext): RiskVerdict {
    const cfg = this.getConfig();
    if (cfg.killSwitch) return { allowed: false, reason: 'Kill switch is ON' };
    if (!cfg.enabled) return { allowed: false, reason: 'Strategy is disabled' };
    if (ctx.positionOpen) return { allowed: false, reason: 'A position is already open' };
    if (ctx.tradesToday >= cfg.maxTradesPerDay) {
      return { allowed: false, reason: `Max trades per day reached (${cfg.maxTradesPerDay})` };
    }
    const total = ctx.realizedPnl + ctx.unrealizedPnl;
    if (total <= -cfg.dailyMaxLoss) {
      return { allowed: false, reason: `Daily loss limit hit (${total} <= -${cfg.dailyMaxLoss})` };
    }
    if (total >= cfg.dailyMaxProfit) {
      return { allowed: false, reason: `Daily profit target reached (${total})` };
    }
    return { allowed: true };
  }

  /**
   * Continuous limit check (called on every PnL update while a position is
   * open). A non-null result forces an immediate square-off.
   */
  public checkLimits(ctx: RiskContext): LimitBreach {
    const cfg = this.getConfig();
    if (cfg.killSwitch) return 'KILL_SWITCH';
    const total = ctx.realizedPnl + ctx.unrealizedPnl;
    if (total <= -cfg.dailyMaxLoss) return 'DAILY_LOSS_LIMIT';
    if (total >= cfg.dailyMaxProfit) return 'DAILY_PROFIT_TARGET';
    return null;
  }
}
