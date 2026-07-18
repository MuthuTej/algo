import { lte, round2 } from '../utils/num';

/**
 * TrailingStopEngine — isolated, dependency-free and fully unit-tested.
 *
 * Semantics (per spec):
 *   Initial SL = entry x (1 - initialSlPct)          (default 7% below entry)
 *   Every COMPLETED +trailStepPct move of ENTRY made by the HIGHEST price
 *   raises the SL by +trailMovePct of ENTRY.
 *
 *   Entry 100 → SL 93; high 101 → SL 94; high 102 → SL 95; … high 110 → SL 103.
 *
 * Guarantees:
 *   - The SL never decreases.
 *   - Completed steps are never skipped (a jump 100→105 applies 5 steps at once).
 *   - The highest observed price is tracked.
 *   - shouldExit() is true the moment price <= current SL.
 */
export interface TrailingStopParams {
  /** Executed entry price (must be > 0) */
  entryPrice: number;
  /** e.g. 0.07 → initial SL 7% below entry */
  initialSlPct: number;
  /** Completed move size that earns one SL step, as a fraction of entry (0.01) */
  trailStepPct: number;
  /** SL increase per completed step, as a fraction of entry (0.01) */
  trailMovePct: number;
}

export interface TrailingStopUpdate {
  currentSl: number;
  highestPrice: number;
  stepsCompleted: number;
  /** true when this tick raised the SL */
  slMoved: boolean;
  /** true when this tick's price is at/below the SL */
  exitTriggered: boolean;
}

/** Tolerance so 100 * 1.01 style float noise still counts as a completed step. */
const STEP_EPSILON = 1e-9;

export class TrailingStopEngine {
  private params: TrailingStopParams | null = null;
  private highestPrice = 0;
  private currentSl = 0;
  private stepsCompleted = 0;

  /** Arm the engine for a new position. */
  public initialize(params: TrailingStopParams): void {
    if (!(params.entryPrice > 0)) throw new Error('entryPrice must be > 0');
    if (!(params.initialSlPct > 0 && params.initialSlPct < 1))
      throw new Error('initialSlPct must be in (0, 1)');
    if (!(params.trailStepPct > 0)) throw new Error('trailStepPct must be > 0');
    if (!(params.trailMovePct > 0)) throw new Error('trailMovePct must be > 0');

    this.params = { ...params };
    this.highestPrice = params.entryPrice;
    this.stepsCompleted = 0;
    this.currentSl = round2(params.entryPrice * (1 - params.initialSlPct));
  }

  /**
   * Restore state after a crash/restart: replays a persisted highest price
   * so the SL resumes exactly where it left off.
   */
  public restore(params: TrailingStopParams, persistedHighest: number): void {
    this.initialize(params);
    if (persistedHighest > params.entryPrice) {
      this.updateTick(persistedHighest);
    }
  }

  /**
   * Feed one price tick. Returns the resulting stop state.
   * Never lowers the SL; applies every completed step (no skipping).
   */
  public updateTick(price: number): TrailingStopUpdate {
    const p = this.requireParams();
    if (!(price > 0) || !Number.isFinite(price)) {
      // Defensive: ignore garbage ticks, report current state unchanged.
      return this.snapshot(false, false);
    }

    let slMoved = false;
    if (price > this.highestPrice) {
      this.highestPrice = price;
      const gainFraction = (this.highestPrice - p.entryPrice) / p.entryPrice;
      const completed = Math.floor(gainFraction / p.trailStepPct + STEP_EPSILON);
      if (completed > this.stepsCompleted) {
        this.stepsCompleted = completed;
        const newSl = round2(
          p.entryPrice * (1 - p.initialSlPct) + completed * p.trailMovePct * p.entryPrice,
        );
        // Monotonic guarantee — the SL can only ever move up.
        if (newSl > this.currentSl) {
          this.currentSl = newSl;
          slMoved = true;
        }
      }
    }

    return this.snapshot(slMoved, this.shouldExit(price));
  }

  /** Current stop-loss level. */
  public getCurrentSL(): number {
    this.requireParams();
    return this.currentSl;
  }

  /** Highest price seen since entry. */
  public getHighestPrice(): number {
    this.requireParams();
    return this.highestPrice;
  }

  /** Number of completed trail steps applied so far. */
  public getStepsCompleted(): number {
    this.requireParams();
    return this.stepsCompleted;
  }

  /** True when the given (or last) price is at/below the current SL. */
  public shouldExit(price: number): boolean {
    this.requireParams();
    return lte(price, this.currentSl);
  }

  /** Disarm the engine after the position closes. */
  public reset(): void {
    this.params = null;
    this.highestPrice = 0;
    this.currentSl = 0;
    this.stepsCompleted = 0;
  }

  /** True when initialize() has been called and reset() has not. */
  public isActive(): boolean {
    return this.params !== null;
  }

  private snapshot(slMoved: boolean, exitTriggered: boolean): TrailingStopUpdate {
    return {
      currentSl: this.currentSl,
      highestPrice: this.highestPrice,
      stepsCompleted: this.stepsCompleted,
      slMoved,
      exitTriggered,
    };
  }

  private requireParams(): TrailingStopParams {
    if (!this.params) throw new Error('TrailingStopEngine not initialized');
    return this.params;
  }
}
