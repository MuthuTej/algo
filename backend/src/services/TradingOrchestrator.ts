import { EventEmitter } from 'events';
import { SmartApiClient } from '../broker/SmartApiClient';
import { SmartApiFeed } from '../broker/SmartApiFeed';
import { MarketEngine } from '../engines/MarketEngine';
import { OrderEngine } from '../engines/OrderEngine';
import { RiskEngine } from '../engines/RiskEngine';
import { JournalEngine } from '../engines/JournalEngine';
import { StrategyEngine } from '../engines/StrategyEngine';
import { TrailingStopEngine } from '../engines/TrailingStopEngine';
import { hasBrokerCredentials } from '../config/env';
import { BASE_CANDLE, STRATEGY_INIT } from '../config/constants';
import { istNowStr, isSessionWindow, istMinutesOfDay, sleep } from '../utils/time';
import { round2 } from '../utils/num';
import {
  ExitReason,
  LegSetup,
  OptionType,
  OrderSide,
  OrderState,
  StatusSnapshot,
  StrategyConfig,
  Tick,
  TradingState,
} from '../types';

/**
 * TradingOrchestrator — composition root of the engine.
 *
 * Wires MarketEngine → StrategyEngine → RiskEngine → OrderEngine →
 * JournalEngine and re-emits everything the dashboard needs:
 *
 *   'status'  (StatusSnapshot)  — throttled full snapshot
 *   'tick'    ({ token, ltp })
 *   'order'   (order update)
 *   'log'     (journal line)
 *
 * The scheduler and REST controllers ONLY talk to this class.
 */
export class TradingOrchestrator extends EventEmitter {
  public readonly journal: JournalEngine;
  public readonly market: MarketEngine;
  public readonly orders: OrderEngine;
  public readonly risk: RiskEngine;
  public readonly strategy: StrategyEngine;

  private readonly broker: SmartApiClient;
  private readonly feed: SmartApiFeed;
  private lastStatusEmit = 0;
  private exitInProgress = false;
  private initInProgress = false;

  public constructor() {
    super();
    this.journal = new JournalEngine();
    this.journal.configRepo.seedDefaults();
    const migrated = this.journal.configRepo.migrate();
    if (migrated.length > 0) {
      this.journal.record('warn', 'Orchestrator', 'Strategy config migrated', { migrated });
    }

    this.broker = new SmartApiClient();
    this.feed = new SmartApiFeed();
    this.market = new MarketEngine(this.broker, this.feed, this.journal);
    this.risk = new RiskEngine(() => this.getConfig());
    this.orders = new OrderEngine(
      this.broker,
      () => this.getConfig(),
      this.journal,
      (token) => this.market.getLtp(token),
    );
    this.strategy = new StrategyEngine(
      new TrailingStopEngine(),
      () =>
        this.risk.canEnterTrade({
          realizedPnl: this.journal.getTodayRealizedPnl(),
          unrealizedPnl: this.strategy.getUnrealizedPnl(),
          tradesToday: this.journal.getTradesTodayCount(),
          positionOpen: this.strategy.getPosition() !== null,
        }),
      (level, message, meta) => this.journal.record(level, 'StrategyEngine', message, meta),
    );

    this.wireEvents();
  }

  public getConfig(): StrategyConfig {
    return this.journal.configRepo.getConfig();
  }

  public updateConfig(patch: Partial<StrategyConfig>): StrategyConfig {
    const cfg = this.journal.configRepo.updateConfig(patch);
    this.journal.record('info', 'Orchestrator', 'Config updated', patch);
    if (patch.killSwitch === true) {
      this.journal.record('warn', 'Orchestrator', 'KILL SWITCH ON — squaring off');
      void this.squareOffAll(ExitReason.RISK_BREACH);
    }
    this.emitStatus(true);
    return cfg;
  }

  // ── scheduled routines ─────────────────────────────────────────────────

  /**
   * Credential/connectivity test, usable any time including weekends:
   * logs in to SmartAPI, verifies tokens arrived, then logs out again.
   * Never disturbs a live session — if one is active it just reports OK.
   */
  public async testBrokerLogin(): Promise<{ ok: boolean; message: string }> {
    if (!hasBrokerCredentials()) {
      return { ok: false, message: 'SMARTAPI_* environment variables are missing or empty' };
    }
    if (this.market.isBrokerConnected()) {
      return { ok: true, message: 'Broker session already active — login is working' };
    }
    try {
      const session = await this.broker.login();
      const ok = Boolean(session.jwtToken && session.feedToken);
      await this.broker.logout();
      this.journal.record(
        ok ? 'info' : 'error',
        'Orchestrator',
        ok
          ? 'Test login OK — jwt + feed tokens received, session closed again'
          : 'Test login: response had no tokens — check the API key',
      );
      return {
        ok,
        message: ok
          ? 'SmartAPI login OK — jwt + feed tokens received, session closed again'
          : 'Login responded but tokens were missing — check the API key',
      };
    } catch (err) {
      const message = (err as Error).message;
      this.journal.record('error', 'Orchestrator', `Test login FAILED: ${message}`);
      return { ok: false, message };
    }
  }

  /** 09:00 — login + connect feed + subscribe spot. */
  public async loginRoutine(): Promise<void> {
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      this.journal.record('info', 'Orchestrator', 'Login skipped: strategy disabled');
      return;
    }
    if (!hasBrokerCredentials()) {
      this.journal.record(
        'error',
        'Orchestrator',
        'Login skipped: SmartAPI credentials missing in env',
      );
      return;
    }
    try {
      this.strategy.resetDay();
      this.strategy.beginLogin();
      await this.market.connect();
      this.strategy.onConnected();
      this.market.subscribe('NSE', [cfg.underlyingToken]);
      this.journal.record(
        'info',
        'Orchestrator',
        'Session ready — waiting for 09:21 strategy init',
      );
    } catch (err) {
      this.journal.record(
        'error',
        'Orchestrator',
        `Login routine failed: ${(err as Error).message}`,
      );
      this.strategy.resetDay();
    }
    this.emitStatus(true);
  }

  /**
   * 09:21 — read the 09:20 1-min candle for ATM CE/PE and arm entries.
   *
   * Retried with backoff: Angel One throttles the candle endpoint around the
   * open, and a single rejection used to strand the engine in
   * WAITING_FOR_BASE_CANDLE for the rest of the day. The candle is historical,
   * so a later attempt still reads the same 09:20 open.
   */
  public async strategyInitRoutine(): Promise<void> {
    const cfg = this.getConfig();
    if (!cfg.enabled) return;
    if (this.initInProgress) {
      this.journal.record('info', 'Orchestrator', 'Strategy init already running — skipping');
      return;
    }
    if (!this.market.isBrokerConnected()) {
      this.journal.record(
        'warn',
        'Orchestrator',
        'Strategy init: broker not connected, running login first',
      );
      await this.loginRoutine();
      if (!this.market.isBrokerConnected()) return;
    }

    this.initInProgress = true;
    try {
      for (let attempt = 1; attempt <= STRATEGY_INIT.MAX_ATTEMPTS; attempt++) {
        try {
          await this.armLegs(cfg);
          return;
        } catch (err) {
          const message = (err as Error).message;
          if (attempt === STRATEGY_INIT.MAX_ATTEMPTS) {
            this.journal.record(
              'error',
              'Orchestrator',
              `Strategy init FAILED after ${attempt} attempts — no entries armed today: ${message}`,
            );
            break;
          }
          const delay = STRATEGY_INIT.BACKOFF_MS * attempt;
          this.journal.record(
            'warn',
            'Orchestrator',
            `Strategy init attempt ${attempt} failed (${message}) — retrying in ${delay / 1000}s`,
          );
          await sleep(delay);
        }
      }
    } finally {
      this.initInProgress = false;
      this.emitStatus(true);
    }
  }

  /** One full arming pass: resolve ATM, read both base candles, arm the legs. */
  private async armLegs(cfg: StrategyConfig): Promise<void> {
    this.strategy.beginCandleWait();
    const atm = await this.market.resolveAtmOptions(cfg);
    const legs: LegSetup[] = [];
    for (const [optionType, instrument] of [
      [OptionType.CE, atm.ce],
      [OptionType.PE, atm.pe],
    ] as const) {
      // Space the candle calls out — Angel One rejects bursts at the open.
      await sleep(STRATEGY_INIT.LEG_FETCH_GAP_MS);
      const candle = await this.market.getBaseCandle(instrument.exch_seg, instrument.token);
      const entryLevel = round2(candle.open * cfg.entryMultiplier);
      legs.push({
        optionType,
        instrument,
        candleOpen: candle.open,
        entryLevel,
        triggered: false,
      });
      this.journal.record(
        'info',
        'Orchestrator',
        `${optionType} ${instrument.symbol}: ${BASE_CANDLE.TIME} open=${candle.open} → entry=${entryLevel} (+${round2(
          (cfg.entryMultiplier - 1) * 100,
        )}%)`,
      );
    }
    this.market.subscribe(
      'NFO',
      legs.map((l) => l.instrument.token),
    );
    this.strategy.armLegs(legs);
  }

  /** 15:20 — square off everything. */
  public async squareOffAll(reason: ExitReason): Promise<void> {
    this.strategy.disarmLegs();
    const emitted = this.strategy.squareOff(reason);
    if (!emitted) {
      // No engine-managed position; double-check the DB for an orphan (crash safety).
      const orphan = this.journal.getOpenPosition();
      if (orphan) {
        this.journal.record(
          'warn',
          'Orchestrator',
          `Orphan open position #${orphan.id} found — closing at market`,
        );
        await this.closeOrphanPosition(orphan.id, reason);
      } else {
        this.journal.record('info', 'Orchestrator', `Square-off (${reason}): nothing open`);
      }
    }
  }

  /** 15:30 — logout + finalise the day. */
  public async marketCloseRoutine(): Promise<void> {
    await this.squareOffAll(ExitReason.SQUARE_OFF);
    // give a pending exit a moment to complete before disconnecting
    for (let i = 0; i < 20 && this.strategy.getPosition() !== null; i++) await sleep(500);
    this.strategy.marketClosed();
    this.journal.finalizeDay();
    try {
      await this.market.disconnect();
    } catch (err) {
      this.journal.record('warn', 'Orchestrator', `Disconnect issue: ${(err as Error).message}`);
    }
    this.emitStatus(true);
  }

  /**
   * Boot / soft-restart recovery. If the process starts mid-session
   * (Render restart, crash, deploy), rebuild the session and resume any
   * open position with its persisted trailing state.
   */
  public async recoverOnBoot(): Promise<void> {
    const cfg = this.getConfig();
    if (!cfg.enabled || !isSessionWindow()) {
      this.journal.record('info', 'Orchestrator', 'Boot: outside session window, staying idle');
      return;
    }
    this.journal.record('info', 'Orchestrator', 'Boot inside session window — recovering session');
    await this.loginRoutine();
    if (!this.market.isBrokerConnected()) return;

    const open = this.journal.getOpenPosition();
    if (open) {
      const cfgNow = this.getConfig();
      const instruments = await this.broker.getInstrumentMaster();
      const instrument = instruments.find((i) => i.token === open.token);
      if (instrument) {
        this.market.subscribe('NFO', [instrument.token]);
        this.strategy.restorePosition({
          positionId: open.id,
          leg: {
            optionType: open.option_type,
            instrument,
            candleOpen: 0,
            entryLevel: 0,
            triggered: true,
          },
          qty: open.qty,
          entryPrice: open.entry_price,
          persistedHighest: open.highest_price,
          initialSlPct: cfgNow.initialSlPct,
          trailStepPct: cfgNow.trailStepPct,
          trailMovePct: cfgNow.trailMovePct,
        });
      } else {
        this.journal.record(
          'error',
          'Orchestrator',
          `Recovery: instrument ${open.token} not in master`,
        );
      }
    } else if (istMinutesOfDay() >= BASE_CANDLE.READY_MINUTE) {
      await this.strategyInitRoutine();
    }
    this.emitStatus(true);
  }

  /** POST /restart — tear down and re-run boot recovery. */
  public async softRestart(): Promise<void> {
    this.journal.record('warn', 'Orchestrator', 'Soft restart requested');
    try {
      await this.market.disconnect();
    } catch {
      /* already down */
    }
    this.strategy.resetDay();
    await this.recoverOnBoot();
  }

  // ── event wiring ───────────────────────────────────────────────────────

  private wireEvents(): void {
    this.market.on('tick', (tick: Tick) => {
      this.strategy.onTick(tick);
      this.checkRiskLimits();
      this.emit('tick', { token: tick.token, ltp: tick.ltp });
      this.emitStatus(false);
    });

    this.market.on('feedStatus', () => this.emitStatus(true));

    this.strategy.on('buySignal', (leg: LegSetup) => void this.handleBuySignal(leg));
    this.strategy.on(
      'exitSignal',
      (sig: { reason: ExitReason; price: number }) => void this.handleExitSignal(sig),
    );
    this.strategy.on('trailUpdate', (u: { currentSl: number; highestPrice: number }) => {
      const pos = this.strategy.getPosition();
      if (pos) this.journal.updateTrailing(pos.positionId, u.currentSl, u.highestPrice);
    });
    this.strategy.on('stateChange', () => this.emitStatus(true));

    this.orders.on('orderUpdate', (update) => {
      this.emit('order', update);
      this.emitStatus(true);
    });

    this.journal.on('log', (line) => this.emit('log', line));
  }

  private async handleBuySignal(leg: LegSetup): Promise<void> {
    const cfg = this.getConfig();
    const qty = cfg.lots * leg.instrument.lotsize;
    const result = await this.orders.executeMarketOrder({
      side: OrderSide.BUY,
      instrument: leg.instrument,
      qty,
      reason: `Entry ${leg.optionType} (level ${leg.entryLevel})`,
    });
    if (result.state === OrderState.COMPLETE && result.fillPrice) {
      const initialSl = round2(result.fillPrice * (1 - cfg.initialSlPct));
      const position = this.journal.openPosition({
        symbol: leg.instrument.symbol,
        token: leg.instrument.token,
        optionType: leg.optionType,
        strike: leg.instrument.strike,
        expiry: leg.instrument.expiry,
        qty,
        entryPrice: result.fillPrice,
        initialSl,
      });
      this.strategy.onBuyFilled({
        positionId: position.id,
        leg,
        qty,
        fillPrice: result.fillPrice,
        initialSlPct: cfg.initialSlPct,
        trailStepPct: cfg.trailStepPct,
        trailMovePct: cfg.trailMovePct,
      });
    } else {
      this.strategy.onBuyFailed(leg, result.message);
    }
  }

  private async handleExitSignal(sig: { reason: ExitReason; price: number }): Promise<void> {
    if (this.exitInProgress) return;
    this.exitInProgress = true;
    try {
      const pos = this.strategy.getPosition();
      if (!pos) return;

      // Retry the exit until it completes — an unfilled exit is the most
      // dangerous failure mode in the whole system.
      for (let attempt = 1; attempt <= 5; attempt++) {
        const result = await this.orders.executeMarketOrder({
          side: OrderSide.SELL,
          instrument: pos.leg.instrument,
          qty: pos.qty,
          reason: `Exit ${sig.reason}`,
        });
        if (result.state === OrderState.COMPLETE && result.fillPrice !== null) {
          this.journal.closePosition({
            positionId: pos.positionId,
            exitPrice: result.fillPrice,
            exitReason: sig.reason,
            qty: pos.qty,
            entryPrice: pos.entryPrice,
          });
          this.strategy.onExitFilled();
          return;
        }
        this.journal.record(
          'error',
          'Orchestrator',
          `EXIT attempt ${attempt} did not complete (${result.message}) — retrying`,
        );
        await sleep(2000 * attempt);
      }
      this.journal.record(
        'error',
        'Orchestrator',
        'EXIT FAILED after all retries — MANUAL INTERVENTION REQUIRED (check broker terminal)',
      );
    } finally {
      this.exitInProgress = false;
      this.emitStatus(true);
    }
  }

  /** Close a DB-open position that the engine no longer manages. */
  private async closeOrphanPosition(positionId: number, reason: ExitReason): Promise<void> {
    const record = this.journal.positionRepo.getById(positionId);
    if (!record || record.status !== 'OPEN') return;
    const instruments = await this.broker.getInstrumentMaster();
    const instrument = instruments.find((i) => i.token === record.token);
    if (!instrument) {
      this.journal.record(
        'error',
        'Orchestrator',
        `Orphan close: instrument ${record.token} not found`,
      );
      return;
    }
    const result = await this.orders.executeMarketOrder({
      side: OrderSide.SELL,
      instrument,
      qty: record.qty,
      reason: `Orphan exit ${reason}`,
    });
    if (result.state === OrderState.COMPLETE && result.fillPrice !== null) {
      this.journal.closePosition({
        positionId,
        exitPrice: result.fillPrice,
        exitReason: reason,
        qty: record.qty,
        entryPrice: record.entry_price,
      });
    }
  }

  /** Enforce daily limits while a position is open. */
  private checkRiskLimits(): void {
    const pos = this.strategy.getPosition();
    if (!pos || this.strategy.getState() !== TradingState.TRAILING) return;
    const breach = this.risk.checkLimits({
      realizedPnl: this.journal.getTodayRealizedPnl(),
      unrealizedPnl: this.strategy.getUnrealizedPnl(),
      tradesToday: this.journal.getTradesTodayCount(),
      positionOpen: true,
    });
    if (breach) {
      this.journal.record('warn', 'Orchestrator', `Risk limit breached: ${breach} — squaring off`);
      this.strategy.disarmLegs();
      this.strategy.squareOff(ExitReason.RISK_BREACH);
    }
  }

  // ── status snapshot ────────────────────────────────────────────────────

  public buildSnapshot(): StatusSnapshot {
    const cfg = this.getConfig();
    const pos = this.strategy.getPosition();
    const tse = this.strategy.getTrailingSnapshot();
    return {
      state: this.strategy.getState(),
      brokerConnected: this.market.isBrokerConnected(),
      feedConnected: this.market.isFeedConnected(),
      paperTrading: cfg.paperTrading,
      killSwitch: cfg.killSwitch,
      todayPnl: round2(this.journal.getTodayRealizedPnl() + this.strategy.getUnrealizedPnl()),
      tradesToday: this.journal.getTradesTodayCount(),
      position: pos
        ? {
            symbol: pos.leg.instrument.symbol,
            optionType: pos.leg.optionType,
            qty: pos.qty,
            entryPrice: pos.entryPrice,
            ltp: pos.lastLtp,
            highest: tse?.highest ?? pos.lastLtp,
            currentSl: tse?.sl ?? 0,
            pnl: this.strategy.getUnrealizedPnl(),
          }
        : null,
      legs: this.strategy.getLegs().map((l) => ({
        optionType: l.optionType,
        symbol: l.instrument.symbol,
        candleOpen: l.candleOpen || null,
        entryLevel: l.entryLevel || null,
        ltp: this.market.getLtp(l.instrument.token) ?? null,
        triggered: l.triggered,
      })),
      updatedAt: istNowStr(),
    };
  }

  /** Emit a snapshot; tick-driven emits are throttled to 2/sec. */
  private emitStatus(force: boolean): void {
    const now = Date.now();
    if (!force && now - this.lastStatusEmit < 500) return;
    this.lastStatusEmit = now;
    this.emit('status', this.buildSnapshot());
  }
}
