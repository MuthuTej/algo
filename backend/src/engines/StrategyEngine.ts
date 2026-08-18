import { EventEmitter } from 'events';
import { TrailingStopEngine } from './TrailingStopEngine';
import { RiskVerdict } from './RiskEngine';
import { gte, round2 } from '../utils/num';
import { ExitReason, LegSetup, Tick, TradingState } from '../types';

/**
 * StrategyEngine — the trading state machine.
 *
 * It consumes ticks and emits DECISIONS only ('buySignal' / 'exitSignal').
 * It never talks to the broker; the orchestrator routes signals to the
 * OrderEngine (dependency inversion, per spec).
 *
 * Events:
 *   'stateChange' (state: TradingState, previous: TradingState)
 *   'buySignal'   (leg: LegSetup)
 *   'exitSignal'  ({ reason, price })
 *   'trailUpdate' ({ token, ltp, currentSl, highestPrice, stepsCompleted, slMoved })
 */
interface ActivePosition {
  positionId: number;
  leg: LegSetup;
  qty: number;
  entryPrice: number;
  lastLtp: number;
}

/** Legal state transitions; anything else is a programming error we log loudly. */
const TRANSITIONS: Record<TradingState, TradingState[]> = {
  [TradingState.IDLE]: [TradingState.LOGIN, TradingState.MARKET_CLOSED],
  [TradingState.LOGIN]: [TradingState.CONNECTED, TradingState.IDLE],
  [TradingState.CONNECTED]: [
    TradingState.WAITING_FOR_BASE_CANDLE,
    TradingState.TRAILING,
    TradingState.MARKET_CLOSED,
    TradingState.IDLE,
  ],
  [TradingState.WAITING_FOR_BASE_CANDLE]: [
    TradingState.WAITING_FOR_ENTRY,
    TradingState.MARKET_CLOSED,
    TradingState.IDLE,
  ],
  [TradingState.WAITING_FOR_ENTRY]: [
    TradingState.BUYING,
    TradingState.MARKET_CLOSED,
    TradingState.IDLE,
  ],
  [TradingState.BUYING]: [
    TradingState.POSITION_OPEN,
    TradingState.WAITING_FOR_ENTRY,
    TradingState.MARKET_CLOSED,
    TradingState.IDLE,
  ],
  [TradingState.POSITION_OPEN]: [
    TradingState.TRAILING,
    TradingState.EXITING,
    TradingState.MARKET_CLOSED,
    TradingState.IDLE,
  ],
  [TradingState.TRAILING]: [TradingState.EXITING, TradingState.MARKET_CLOSED, TradingState.IDLE],
  [TradingState.EXITING]: [
    TradingState.WAITING_FOR_ENTRY,
    TradingState.TRAILING,
    TradingState.MARKET_CLOSED,
    TradingState.IDLE,
  ],
  [TradingState.MARKET_CLOSED]: [TradingState.IDLE, TradingState.LOGIN],
};

export class StrategyEngine extends EventEmitter {
  private state: TradingState = TradingState.IDLE;
  private legs: LegSetup[] = [];
  private position: ActivePosition | null = null;

  public constructor(
    private readonly trailingStop: TrailingStopEngine,
    /** Risk gate supplied by the orchestrator (RiskEngine + live numbers). */
    private readonly riskCheck: () => RiskVerdict,
    /** Journal sink for decision logging. */
    private readonly journal: (
      level: 'info' | 'warn' | 'error',
      message: string,
      meta?: unknown,
    ) => void,
  ) {
    super();
  }

  // ── state machine ──────────────────────────────────────────────────────

  public getState(): TradingState {
    return this.state;
  }

  public transition(next: TradingState): void {
    if (this.state === next) return;
    if (!TRANSITIONS[this.state].includes(next)) {
      this.journal('warn', `Illegal state transition ${this.state} → ${next} (forced)`);
    }
    const previous = this.state;
    this.state = next;
    this.journal('info', `State: ${previous} → ${next}`);
    this.emit('stateChange', next, previous);
  }

  // ── session lifecycle (driven by scheduler/orchestrator) ───────────────

  public beginLogin(): void {
    this.transition(TradingState.LOGIN);
  }

  public onConnected(): void {
    this.transition(TradingState.CONNECTED);
  }

  public beginCandleWait(): void {
    this.transition(TradingState.WAITING_FOR_BASE_CANDLE);
  }

  /** Arm CE/PE entry levels computed from the 09:20 1-min base candle. */
  public armLegs(legs: LegSetup[]): void {
    this.legs = legs;
    for (const leg of legs) {
      this.journal(
        'info',
        `Leg armed: ${leg.optionType} ${leg.instrument.symbol} open=${leg.candleOpen} entry=${leg.entryLevel}`,
      );
    }
    this.transition(TradingState.WAITING_FOR_ENTRY);
  }

  public getLegs(): LegSetup[] {
    return this.legs;
  }

  public getPosition(): ActivePosition | null {
    return this.position;
  }

  /** Unrealized PnL of the open position at the last seen LTP. */
  public getUnrealizedPnl(): number {
    if (!this.position) return 0;
    return round2((this.position.lastLtp - this.position.entryPrice) * this.position.qty);
  }

  /** Live trailing-stop numbers for dashboards (null when flat). */
  public getTrailingSnapshot(): { sl: number; highest: number; steps: number } | null {
    if (!this.trailingStop.isActive()) return null;
    return {
      sl: this.trailingStop.getCurrentSL(),
      highest: this.trailingStop.getHighestPrice(),
      steps: this.trailingStop.getStepsCompleted(),
    };
  }

  // ── tick processing ────────────────────────────────────────────────────

  /**
   * Main dispatcher: entry detection while WAITING_FOR_ENTRY, trailing while
   * a position is open. Ticks for unrelated tokens are ignored.
   */
  public onTick(tick: Tick): void {
    switch (this.state) {
      case TradingState.WAITING_FOR_ENTRY:
        this.checkEntry(tick);
        break;
      case TradingState.POSITION_OPEN:
      case TradingState.TRAILING:
        this.processTrailing(tick);
        break;
      default:
        break; // other states do not react to ticks
    }
  }

  private checkEntry(tick: Tick): void {
    const leg = this.legs.find((l) => !l.triggered && l.instrument.token === tick.token);
    if (!leg) return;
    if (!gte(tick.ltp, leg.entryLevel)) return;

    const verdict = this.riskCheck();
    if (!verdict.allowed) {
      // Day-permanent blocks disable the leg (prevents log spam); transient
      // blocks (e.g. position open — cannot happen in this state) keep it armed.
      this.journal(
        'warn',
        `Entry signal ${leg.optionType} @ ${tick.ltp} BLOCKED: ${verdict.reason}`,
      );
      leg.triggered = true;
      return;
    }

    leg.triggered = true;
    this.journal('info', `ENTRY TRIGGER ${leg.optionType} LTP ${tick.ltp} >= ${leg.entryLevel}`);
    this.transition(TradingState.BUYING);
    this.emit('buySignal', leg);
  }

  private processTrailing(tick: Tick): void {
    if (!this.position || tick.token !== this.position.leg.instrument.token) return;
    this.position.lastLtp = tick.ltp;
    if (!this.trailingStop.isActive()) return;

    const update = this.trailingStop.updateTick(tick.ltp);
    this.emit('trailUpdate', {
      token: tick.token,
      ltp: tick.ltp,
      currentSl: update.currentSl,
      highestPrice: update.highestPrice,
      stepsCompleted: update.stepsCompleted,
      slMoved: update.slMoved,
    });
    if (update.slMoved) {
      this.journal('info', `SL trailed to ${update.currentSl} (high ${update.highestPrice})`);
    }
    if (update.exitTriggered && this.state === TradingState.TRAILING) {
      this.journal('info', `EXIT TRIGGER: LTP ${tick.ltp} <= SL ${update.currentSl}`);
      this.transition(TradingState.EXITING);
      this.emit('exitSignal', { reason: ExitReason.SL_HIT, price: tick.ltp });
    }
  }

  // ── order lifecycle callbacks (from the orchestrator) ──────────────────

  /** Confirmed BUY fill: arm the trailing stop and start managing the position. */
  public onBuyFilled(input: {
    positionId: number;
    leg: LegSetup;
    qty: number;
    fillPrice: number;
    initialSlPct: number;
    trailStepPct: number;
    trailMovePct: number;
  }): void {
    this.position = {
      positionId: input.positionId,
      leg: input.leg,
      qty: input.qty,
      entryPrice: input.fillPrice,
      lastLtp: input.fillPrice,
    };
    this.trailingStop.initialize({
      entryPrice: input.fillPrice,
      initialSlPct: input.initialSlPct,
      trailStepPct: input.trailStepPct,
      trailMovePct: input.trailMovePct,
    });
    this.transition(TradingState.POSITION_OPEN);
    this.journal(
      'info',
      `Position open: ${input.leg.instrument.symbol} qty=${input.qty} entry=${input.fillPrice} SL=${this.trailingStop.getCurrentSL()}`,
    );
    this.transition(TradingState.TRAILING);
  }

  /** BUY failed/rejected: return to entry-wait (the leg stays consumed). */
  public onBuyFailed(leg: LegSetup, message: string): void {
    this.journal('error', `BUY failed for ${leg.instrument.symbol}: ${message}`);
    this.transition(TradingState.WAITING_FOR_ENTRY);
  }

  /** Confirmed SELL fill: clear the position, keep waiting for the other leg. */
  public onExitFilled(): void {
    this.position = null;
    this.trailingStop.reset();
    if (this.state === TradingState.EXITING) {
      this.transition(TradingState.WAITING_FOR_ENTRY);
    }
  }

  /**
   * Restore a live position after a process restart: re-arms the trailing
   * stop from persisted highest price so no step is lost.
   */
  public restorePosition(input: {
    positionId: number;
    leg: LegSetup;
    qty: number;
    entryPrice: number;
    persistedHighest: number;
    initialSlPct: number;
    trailStepPct: number;
    trailMovePct: number;
  }): void {
    this.position = {
      positionId: input.positionId,
      leg: input.leg,
      qty: input.qty,
      entryPrice: input.entryPrice,
      lastLtp: input.persistedHighest,
    };
    this.trailingStop.restore(
      {
        entryPrice: input.entryPrice,
        initialSlPct: input.initialSlPct,
        trailStepPct: input.trailStepPct,
        trailMovePct: input.trailMovePct,
      },
      input.persistedHighest,
    );
    this.transition(TradingState.TRAILING);
    this.journal(
      'info',
      `Position restored: ${input.leg.instrument.symbol} SL=${this.trailingStop.getCurrentSL()}`,
    );
  }

  // ── forced exits ───────────────────────────────────────────────────────

  /**
   * Force an exit (square-off / risk breach / manual). Returns true when an
   * exit signal was emitted (a position was actually open).
   */
  public squareOff(reason: ExitReason): boolean {
    if (
      this.position &&
      (this.state === TradingState.POSITION_OPEN || this.state === TradingState.TRAILING)
    ) {
      this.journal('warn', `Square-off requested (${reason})`);
      this.transition(TradingState.EXITING);
      this.emit('exitSignal', { reason, price: this.position.lastLtp });
      return true;
    }
    return false;
  }

  /** Disable further entries for the day (legs consumed). */
  public disarmLegs(): void {
    for (const leg of this.legs) leg.triggered = true;
  }

  /** 15:30 — end the session. */
  public marketClosed(): void {
    this.disarmLegs();
    this.transition(TradingState.MARKET_CLOSED);
  }

  /** Full reset to IDLE (new day / restart). */
  public resetDay(): void {
    this.legs = [];
    this.position = null;
    this.trailingStop.reset();
    const previous = this.state;
    this.state = TradingState.IDLE;
    if (previous !== TradingState.IDLE) {
      this.emit('stateChange', TradingState.IDLE, previous);
    }
  }
}
