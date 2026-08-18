import { BASE_CANDLE, CRON, DEFAULT_CONFIG } from '../src/config/constants';
import { TrailingStopEngine } from '../src/engines/TrailingStopEngine';
import { round2 } from '../src/utils/num';

/**
 * Locks in the live strategy definition:
 *   base price = OPEN of the 09:20 ONE_MINUTE candle
 *   entry      = base x 1.25   (+25%)
 *   initial SL = entry x 0.97  (-3%)
 *   trailing   = every completed +1% of entry raises the SL by +1% of entry
 */
describe('Strategy parameters — 09:20 1-min base candle', () => {
  it('reads the base price from the 09:20 one-minute candle', () => {
    expect(BASE_CANDLE.INTERVAL).toBe('ONE_MINUTE');
    expect(BASE_CANDLE.TIME).toBe('09:20');
    // The candle closes at 09:21, which is when entries get armed.
    expect(BASE_CANDLE.READY_MINUTE).toBe(9 * 60 + 21);
    expect(CRON.INIT_STRATEGY).toBe('21 9 * * 1-5');
  });

  it('enters 25% above the base price and stops out 3% below the fill', () => {
    expect(DEFAULT_CONFIG.entryMultiplier).toBe(1.25);
    expect(DEFAULT_CONFIG.initialSlPct).toBe(0.03);

    const baseOpen = 100;
    const entryLevel = round2(baseOpen * DEFAULT_CONFIG.entryMultiplier);
    expect(entryLevel).toBe(125);

    const e = new TrailingStopEngine();
    e.initialize({
      entryPrice: entryLevel,
      initialSlPct: DEFAULT_CONFIG.initialSlPct,
      trailStepPct: DEFAULT_CONFIG.trailStepPct,
      trailMovePct: DEFAULT_CONFIG.trailMovePct,
    });
    expect(e.getCurrentSL()).toBe(121.25); // 125 - 3%
  });

  it('keeps the previous trailing behaviour: +1% move → +1% SL, never down', () => {
    expect(DEFAULT_CONFIG.trailStepPct).toBe(0.01);
    expect(DEFAULT_CONFIG.trailMovePct).toBe(0.01);

    const entry = 125;
    const e = new TrailingStopEngine();
    e.initialize({ entryPrice: entry, initialSlPct: 0.03, trailStepPct: 0.01, trailMovePct: 0.01 });

    expect(e.updateTick(126.25).currentSl).toBe(122.5); // +1% → SL +1.25
    expect(e.updateTick(127.5).currentSl).toBe(123.75); // +2%
    expect(e.updateTick(128.75).currentSl).toBe(125); // +3% → breakeven
    expect(e.updateTick(126).currentSl).toBe(125); // pullback never lowers the SL
    expect(e.updateTick(131.25).currentSl).toBe(127.5); // jump to +5%, no step skipped
    expect(e.getHighestPrice()).toBe(131.25);
  });

  it('exits the moment price falls to the stop', () => {
    const e = new TrailingStopEngine();
    e.initialize({ entryPrice: 125, initialSlPct: 0.03, trailStepPct: 0.01, trailMovePct: 0.01 });
    expect(e.updateTick(121.3).exitTriggered).toBe(false);
    expect(e.updateTick(121.25).exitTriggered).toBe(true);
  });
});
