import { RiskEngine, RiskContext } from '../src/engines/RiskEngine';
import { DEFAULT_CONFIG } from '../src/config/constants';
import { StrategyConfig } from '../src/types';

function makeRisk(overrides: Partial<StrategyConfig> = {}): RiskEngine {
  const cfg: StrategyConfig = { ...DEFAULT_CONFIG, ...overrides };
  return new RiskEngine(() => cfg);
}

const FLAT: RiskContext = {
  realizedPnl: 0,
  unrealizedPnl: 0,
  tradesToday: 0,
  positionOpen: false,
};

describe('RiskEngine.canEnterTrade', () => {
  it('allows a first trade on a clean day', () => {
    expect(makeRisk().canEnterTrade(FLAT)).toEqual({ allowed: true });
  });

  it('blocks when the kill switch is on', () => {
    const v = makeRisk({ killSwitch: true }).canEnterTrade(FLAT);
    expect(v.allowed).toBe(false);
    if (!v.allowed) expect(v.reason).toMatch(/kill switch/i);
  });

  it('blocks when the strategy is disabled', () => {
    expect(makeRisk({ enabled: false }).canEnterTrade(FLAT).allowed).toBe(false);
  });

  it('blocks when a position is already open', () => {
    expect(makeRisk().canEnterTrade({ ...FLAT, positionOpen: true }).allowed).toBe(false);
  });

  it('blocks at the max-trades limit but not before', () => {
    const risk = makeRisk({ maxTradesPerDay: 2 });
    expect(risk.canEnterTrade({ ...FLAT, tradesToday: 1 }).allowed).toBe(true);
    expect(risk.canEnterTrade({ ...FLAT, tradesToday: 2 }).allowed).toBe(false);
  });

  it('blocks after the daily loss limit (realized + unrealized)', () => {
    const risk = makeRisk({ dailyMaxLoss: 2000 });
    expect(risk.canEnterTrade({ ...FLAT, realizedPnl: -1999 }).allowed).toBe(true);
    expect(risk.canEnterTrade({ ...FLAT, realizedPnl: -2000 }).allowed).toBe(false);
    expect(risk.canEnterTrade({ ...FLAT, realizedPnl: -1500, unrealizedPnl: -600 }).allowed).toBe(
      false,
    );
  });

  it('blocks after the daily profit target', () => {
    const risk = makeRisk({ dailyMaxProfit: 5000 });
    expect(risk.canEnterTrade({ ...FLAT, realizedPnl: 4999 }).allowed).toBe(true);
    expect(risk.canEnterTrade({ ...FLAT, realizedPnl: 5000 }).allowed).toBe(false);
  });
});

describe('RiskEngine.checkLimits', () => {
  const OPEN: RiskContext = { ...FLAT, positionOpen: true };

  it('is quiet inside the limits', () => {
    expect(makeRisk().checkLimits({ ...OPEN, realizedPnl: -100, unrealizedPnl: 50 })).toBeNull();
  });

  it('fires on kill switch', () => {
    expect(makeRisk({ killSwitch: true }).checkLimits(OPEN)).toBe('KILL_SWITCH');
  });

  it('fires when combined PnL breaches the loss limit', () => {
    const risk = makeRisk({ dailyMaxLoss: 2000 });
    expect(risk.checkLimits({ ...OPEN, realizedPnl: -500, unrealizedPnl: -1500 })).toBe(
      'DAILY_LOSS_LIMIT',
    );
  });

  it('fires when combined PnL reaches the profit target', () => {
    const risk = makeRisk({ dailyMaxProfit: 5000 });
    expect(risk.checkLimits({ ...OPEN, realizedPnl: 3000, unrealizedPnl: 2000 })).toBe(
      'DAILY_PROFIT_TARGET',
    );
  });
});
