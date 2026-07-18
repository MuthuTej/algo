import { TrailingStopEngine } from '../src/engines/TrailingStopEngine';

const DEFAULTS = {
  entryPrice: 100,
  initialSlPct: 0.07,
  trailStepPct: 0.01,
  trailMovePct: 0.01,
};

function makeEngine(overrides: Partial<typeof DEFAULTS> = {}): TrailingStopEngine {
  const e = new TrailingStopEngine();
  e.initialize({ ...DEFAULTS, ...overrides });
  return e;
}

describe('TrailingStopEngine — initialization', () => {
  it('sets initial SL 7% below entry', () => {
    const e = makeEngine();
    expect(e.getCurrentSL()).toBe(93);
    expect(e.getHighestPrice()).toBe(100);
    expect(e.getStepsCompleted()).toBe(0);
  });

  it('rejects invalid entry price', () => {
    const e = new TrailingStopEngine();
    expect(() => e.initialize({ ...DEFAULTS, entryPrice: 0 })).toThrow();
    expect(() => e.initialize({ ...DEFAULTS, entryPrice: -5 })).toThrow();
  });

  it('rejects invalid percentages', () => {
    const e = new TrailingStopEngine();
    expect(() => e.initialize({ ...DEFAULTS, initialSlPct: 0 })).toThrow();
    expect(() => e.initialize({ ...DEFAULTS, initialSlPct: 1 })).toThrow();
    expect(() => e.initialize({ ...DEFAULTS, trailStepPct: 0 })).toThrow();
    expect(() => e.initialize({ ...DEFAULTS, trailMovePct: -0.01 })).toThrow();
  });

  it('throws when used before initialization', () => {
    const e = new TrailingStopEngine();
    expect(() => e.getCurrentSL()).toThrow('not initialized');
    expect(() => e.updateTick(100)).toThrow('not initialized');
    expect(() => e.shouldExit(100)).toThrow('not initialized');
  });
});

describe('TrailingStopEngine — spec example (entry 100)', () => {
  it.each([
    [101, 94],
    [102, 95],
    [103, 96],
    [104, 97],
    [105, 98],
    [110, 103],
  ])('high %d → SL %d', (price, expectedSl) => {
    const e = makeEngine();
    e.updateTick(price);
    expect(e.getCurrentSL()).toBe(expectedSl);
  });

  it('walks the ladder tick by tick', () => {
    const e = makeEngine();
    for (let price = 101; price <= 110; price++) {
      const u = e.updateTick(price);
      expect(u.currentSl).toBe(93 + (price - 100));
      expect(u.slMoved).toBe(true);
    }
    expect(e.getStepsCompleted()).toBe(10);
  });
});

describe('TrailingStopEngine — trailing rules', () => {
  it('does not move SL before a full step completes', () => {
    const e = makeEngine();
    expect(e.updateTick(100.5).currentSl).toBe(93);
    expect(e.updateTick(100.99).currentSl).toBe(93);
    expect(e.updateTick(101).currentSl).toBe(94);
  });

  it('never skips completed steps on a gap move', () => {
    const e = makeEngine();
    const u = e.updateTick(107.5); // 7 completed steps
    expect(u.stepsCompleted).toBe(7);
    expect(u.currentSl).toBe(100);
  });

  it('never decreases the SL when price falls back', () => {
    const e = makeEngine();
    e.updateTick(105); // SL 98
    const u = e.updateTick(101); // pullback — SL must hold
    expect(u.currentSl).toBe(98);
    expect(e.getHighestPrice()).toBe(105);
  });

  it('tracks the highest price across non-monotonic ticks', () => {
    const e = makeEngine();
    [102, 101, 104, 99, 103].forEach((p) => e.updateTick(p));
    expect(e.getHighestPrice()).toBe(104);
    expect(e.getCurrentSL()).toBe(97);
  });

  it('ignores ticks below entry for trailing purposes', () => {
    const e = makeEngine();
    e.updateTick(95);
    expect(e.getCurrentSL()).toBe(93);
    expect(e.getHighestPrice()).toBe(100);
  });

  it('ignores garbage ticks (0, negative, NaN, Infinity)', () => {
    const e = makeEngine();
    e.updateTick(105);
    for (const bad of [0, -10, NaN, Infinity]) {
      const u = e.updateTick(bad);
      expect(u.currentSl).toBe(98);
      expect(u.exitTriggered).toBe(false);
    }
  });

  it('handles float-noise step boundaries (entry 99.95)', () => {
    const e = makeEngine({ entryPrice: 99.95 });
    // one step = 0.9995 → 100.9495
    const u = e.updateTick(99.95 * 1.01);
    expect(u.stepsCompleted).toBe(1);
  });
});

describe('TrailingStopEngine — exit trigger', () => {
  it('triggers exit when price hits the initial SL', () => {
    const e = makeEngine();
    const u = e.updateTick(93);
    expect(u.exitTriggered).toBe(true);
    expect(e.shouldExit(93)).toBe(true);
    expect(e.shouldExit(92.5)).toBe(true);
    expect(e.shouldExit(93.05)).toBe(false);
  });

  it('triggers exit off a trailed SL', () => {
    const e = makeEngine();
    e.updateTick(110); // SL 103
    expect(e.updateTick(103).exitTriggered).toBe(true);
    expect(e.updateTick(102).exitTriggered).toBe(true);
  });

  it('does not trigger exit while price rides above the SL', () => {
    const e = makeEngine();
    expect(e.updateTick(104).exitTriggered).toBe(false); // SL 97
    expect(e.updateTick(97.5).exitTriggered).toBe(false);
  });

  it('a single tick can both move the SL and not exit', () => {
    const e = makeEngine();
    const u = e.updateTick(110);
    expect(u.slMoved).toBe(true);
    expect(u.exitTriggered).toBe(false);
  });
});

describe('TrailingStopEngine — reset & restore', () => {
  it('reset() disarms the engine', () => {
    const e = makeEngine();
    e.updateTick(105);
    e.reset();
    expect(e.isActive()).toBe(false);
    expect(() => e.getCurrentSL()).toThrow();
  });

  it('can be re-initialized after reset for the next trade', () => {
    const e = makeEngine();
    e.updateTick(110);
    e.reset();
    e.initialize({ ...DEFAULTS, entryPrice: 200 });
    expect(e.getCurrentSL()).toBe(186);
    expect(e.getHighestPrice()).toBe(200);
  });

  it('restore() replays a persisted highest price after a restart', () => {
    const e = new TrailingStopEngine();
    e.restore(DEFAULTS, 107);
    expect(e.getHighestPrice()).toBe(107);
    expect(e.getCurrentSL()).toBe(100);
    // and continues trailing normally from there
    e.updateTick(108);
    expect(e.getCurrentSL()).toBe(101);
  });
});

describe('TrailingStopEngine — custom parameters', () => {
  it('supports a 2% step with 1% move', () => {
    const e = makeEngine({ trailStepPct: 0.02 });
    expect(e.updateTick(101.9).currentSl).toBe(93); // step not complete
    expect(e.updateTick(102).currentSl).toBe(94); // one 2% step → +1
    expect(e.updateTick(106).currentSl).toBe(96); // three completed steps
  });

  it('supports non-100 entries (entry 250)', () => {
    const e = makeEngine({ entryPrice: 250 });
    expect(e.getCurrentSL()).toBe(232.5);
    e.updateTick(255); // +2% → 2 steps of 2.5
    expect(e.getCurrentSL()).toBe(237.5);
  });
});
