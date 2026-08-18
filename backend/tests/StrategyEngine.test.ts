import { StrategyEngine } from '../src/engines/StrategyEngine';
import { TrailingStopEngine } from '../src/engines/TrailingStopEngine';
import { RiskVerdict } from '../src/engines/RiskEngine';
import { ExitReason, Instrument, LegSetup, OptionType, TradingState } from '../src/types';

function instrument(token: string, symbol: string): Instrument {
  return {
    token,
    symbol,
    name: 'NIFTY',
    expiry: '23JUL2026',
    strike: 25000,
    lotsize: 75,
    instrumenttype: 'OPTIDX',
    exch_seg: 'NFO',
    tick_size: 0.05,
  };
}

function makeLegs(): LegSetup[] {
  return [
    {
      optionType: OptionType.CE,
      instrument: instrument('111', 'NIFTY23JUL2625000CE'),
      candleOpen: 100,
      entryLevel: 120,
      triggered: false,
    },
    {
      optionType: OptionType.PE,
      instrument: instrument('222', 'NIFTY23JUL2625000PE'),
      candleOpen: 80,
      entryLevel: 96,
      triggered: false,
    },
  ];
}

interface Harness {
  engine: StrategyEngine;
  buySignals: LegSetup[];
  exitSignals: Array<{ reason: ExitReason; price: number }>;
  setVerdict: (v: RiskVerdict) => void;
}

function makeHarness(): Harness {
  let verdict: RiskVerdict = { allowed: true };
  const engine = new StrategyEngine(
    new TrailingStopEngine(),
    () => verdict,
    () => undefined, // silent journal for tests
  );
  const buySignals: LegSetup[] = [];
  const exitSignals: Array<{ reason: ExitReason; price: number }> = [];
  engine.on('buySignal', (leg: LegSetup) => buySignals.push(leg));
  engine.on('exitSignal', (sig: { reason: ExitReason; price: number }) => exitSignals.push(sig));
  return { engine, buySignals, exitSignals, setVerdict: (v) => (verdict = v) };
}

function armEngine(h: Harness): LegSetup[] {
  const legs = makeLegs();
  h.engine.beginLogin();
  h.engine.onConnected();
  h.engine.beginCandleWait();
  h.engine.armLegs(legs);
  return legs;
}

function fillBuy(h: Harness, leg: LegSetup, fillPrice: number): void {
  h.engine.onBuyFilled({
    positionId: 1,
    leg,
    qty: 75,
    fillPrice,
    initialSlPct: 0.07,
    trailStepPct: 0.01,
    trailMovePct: 0.01,
  });
}

describe('StrategyEngine — session lifecycle', () => {
  it('walks IDLE → LOGIN → CONNECTED → WAITING_FOR_BASE_CANDLE → WAITING_FOR_ENTRY', () => {
    const h = makeHarness();
    const seen: TradingState[] = [];
    h.engine.on('stateChange', (s: TradingState) => seen.push(s));
    armEngine(h);
    expect(seen).toEqual([
      TradingState.LOGIN,
      TradingState.CONNECTED,
      TradingState.WAITING_FOR_BASE_CANDLE,
      TradingState.WAITING_FOR_ENTRY,
    ]);
  });
});

describe('StrategyEngine — entry detection', () => {
  it('emits buySignal when LTP crosses the CE entry level', () => {
    const h = makeHarness();
    armEngine(h);
    h.engine.onTick({ token: '111', ltp: 119.95, exchangeTimestamp: 0 });
    expect(h.buySignals).toHaveLength(0);
    h.engine.onTick({ token: '111', ltp: 120, exchangeTimestamp: 0 });
    expect(h.buySignals).toHaveLength(1);
    expect(h.buySignals[0].optionType).toBe(OptionType.CE);
    expect(h.engine.getState()).toBe(TradingState.BUYING);
  });

  it('takes whichever leg crosses first and ignores the other while busy', () => {
    const h = makeHarness();
    armEngine(h);
    h.engine.onTick({ token: '222', ltp: 96.5, exchangeTimestamp: 0 }); // PE first
    expect(h.buySignals.map((l) => l.optionType)).toEqual([OptionType.PE]);
    // CE crossing while BUYING must not double-fire
    h.engine.onTick({ token: '111', ltp: 125, exchangeTimestamp: 0 });
    expect(h.buySignals).toHaveLength(1);
  });

  it('does not re-trigger a consumed leg', () => {
    const h = makeHarness();
    const legs = armEngine(h);
    h.engine.onTick({ token: '111', ltp: 121, exchangeTimestamp: 0 });
    fillBuy(h, legs[0], 121);
    h.engine.onExitFilled();
    h.engine.onTick({ token: '111', ltp: 125, exchangeTimestamp: 0 });
    expect(h.buySignals).toHaveLength(1);
  });

  it('blocks the entry when the risk gate says no', () => {
    const h = makeHarness();
    armEngine(h);
    h.setVerdict({ allowed: false, reason: 'Max trades per day reached (2)' });
    h.engine.onTick({ token: '111', ltp: 121, exchangeTimestamp: 0 });
    expect(h.buySignals).toHaveLength(0);
    expect(h.engine.getState()).toBe(TradingState.WAITING_FOR_ENTRY);
  });

  it('ignores ticks for unknown tokens', () => {
    const h = makeHarness();
    armEngine(h);
    h.engine.onTick({ token: '999', ltp: 99999, exchangeTimestamp: 0 });
    expect(h.buySignals).toHaveLength(0);
  });
});

describe('StrategyEngine — position management', () => {
  it('trails the SL and exits when price falls to it', () => {
    const h = makeHarness();
    const legs = armEngine(h);
    h.engine.onTick({ token: '111', ltp: 120, exchangeTimestamp: 0 });
    fillBuy(h, legs[0], 120); // SL = 111.6
    expect(h.engine.getState()).toBe(TradingState.TRAILING);

    h.engine.onTick({ token: '111', ltp: 126, exchangeTimestamp: 0 }); // +5% → SL 117.6
    expect(h.engine.getTrailingSnapshot()?.sl).toBeCloseTo(117.6, 2);

    h.engine.onTick({ token: '111', ltp: 117.5, exchangeTimestamp: 0 });
    expect(h.exitSignals).toHaveLength(1);
    expect(h.exitSignals[0].reason).toBe(ExitReason.SL_HIT);
    expect(h.engine.getState()).toBe(TradingState.EXITING);
  });

  it('ignores ticks of the non-position leg while trailing', () => {
    const h = makeHarness();
    const legs = armEngine(h);
    h.engine.onTick({ token: '111', ltp: 120, exchangeTimestamp: 0 });
    fillBuy(h, legs[0], 120);
    h.engine.onTick({ token: '222', ltp: 1, exchangeTimestamp: 0 }); // PE crash — irrelevant
    expect(h.exitSignals).toHaveLength(0);
  });

  it('computes unrealized PnL from the last LTP', () => {
    const h = makeHarness();
    const legs = armEngine(h);
    h.engine.onTick({ token: '111', ltp: 120, exchangeTimestamp: 0 });
    fillBuy(h, legs[0], 120);
    h.engine.onTick({ token: '111', ltp: 124, exchangeTimestamp: 0 });
    expect(h.engine.getUnrealizedPnl()).toBe(300); // (124-120) * 75
  });

  it('returns to WAITING_FOR_ENTRY after the exit fills, PE still armed', () => {
    const h = makeHarness();
    const legs = armEngine(h);
    h.engine.onTick({ token: '111', ltp: 120, exchangeTimestamp: 0 });
    fillBuy(h, legs[0], 120);
    h.engine.onTick({ token: '111', ltp: 111, exchangeTimestamp: 0 }); // SL hit
    h.engine.onExitFilled();
    expect(h.engine.getState()).toBe(TradingState.WAITING_FOR_ENTRY);
    // PE can still trigger
    h.engine.onTick({ token: '222', ltp: 96, exchangeTimestamp: 0 });
    expect(h.buySignals.map((l) => l.optionType)).toContain(OptionType.PE);
  });

  it('failed BUY returns to WAITING_FOR_ENTRY without a position', () => {
    const h = makeHarness();
    const legs = armEngine(h);
    h.engine.onTick({ token: '111', ltp: 121, exchangeTimestamp: 0 });
    h.engine.onBuyFailed(legs[0], 'rejected');
    expect(h.engine.getState()).toBe(TradingState.WAITING_FOR_ENTRY);
    expect(h.engine.getPosition()).toBeNull();
  });
});

describe('StrategyEngine — square-off & close', () => {
  it('square-off emits an exit signal for an open position', () => {
    const h = makeHarness();
    const legs = armEngine(h);
    h.engine.onTick({ token: '111', ltp: 120, exchangeTimestamp: 0 });
    fillBuy(h, legs[0], 120);
    expect(h.engine.squareOff(ExitReason.SQUARE_OFF)).toBe(true);
    expect(h.exitSignals[0].reason).toBe(ExitReason.SQUARE_OFF);
  });

  it('square-off is a no-op when flat', () => {
    const h = makeHarness();
    armEngine(h);
    expect(h.engine.squareOff(ExitReason.SQUARE_OFF)).toBe(false);
    expect(h.exitSignals).toHaveLength(0);
  });

  it('marketClosed() disarms legs and ends the day', () => {
    const h = makeHarness();
    armEngine(h);
    h.engine.marketClosed();
    expect(h.engine.getState()).toBe(TradingState.MARKET_CLOSED);
    h.engine.onTick({ token: '111', ltp: 999, exchangeTimestamp: 0 });
    expect(h.buySignals).toHaveLength(0);
  });

  it('restorePosition resumes trailing after a restart', () => {
    const h = makeHarness();
    h.engine.beginLogin();
    h.engine.onConnected();
    h.engine.restorePosition({
      positionId: 7,
      leg: makeLegs()[0],
      qty: 75,
      entryPrice: 120,
      persistedHighest: 126,
      initialSlPct: 0.07,
      trailStepPct: 0.01,
      trailMovePct: 0.01,
    });
    expect(h.engine.getState()).toBe(TradingState.TRAILING);
    expect(h.engine.getTrailingSnapshot()?.sl).toBeCloseTo(117.6, 2);
    h.engine.onTick({ token: '111', ltp: 117, exchangeTimestamp: 0 });
    expect(h.exitSignals).toHaveLength(1);
  });
});
