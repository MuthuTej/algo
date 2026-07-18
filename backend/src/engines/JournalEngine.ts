import { EventEmitter } from 'events';
import { moduleLogger } from '../utils/logger';
import { istDateStr, istNowStr, istTimeStr } from '../utils/time';
import { round2 } from '../utils/num';
import { ConfigRepository } from '../repositories/ConfigRepository';
import { PositionRepository } from '../repositories/PositionRepository';
import { TradeRepository } from '../repositories/TradeRepository';
import { LogRepository, LogRow } from '../repositories/LogRepository';
import { DailySummaryRepository } from '../repositories/DailySummaryRepository';
import {
  DailySummaryRecord,
  ExitReason,
  OptionType,
  OrderSide,
  PositionRecord,
  TradeRecord,
} from '../types';

const log = moduleLogger('JournalEngine');

/**
 * JournalEngine — the single write path for trades, positions, app logs and
 * daily summaries. Emits 'log' events so the Socket.IO layer can stream the
 * journal live to the dashboard.
 */
export class JournalEngine extends EventEmitter {
  public readonly configRepo = new ConfigRepository();
  public readonly positionRepo = new PositionRepository();
  public readonly tradeRepo = new TradeRepository();
  public readonly logRepo = new LogRepository();
  public readonly summaryRepo = new DailySummaryRepository();

  /** Journal a line to Winston + SQLite + live subscribers. */
  public record(
    level: 'info' | 'warn' | 'error',
    module: string,
    message: string,
    meta?: unknown,
  ): void {
    const ts = istNowStr();
    log.log(level, message, { module, ...(meta ? { meta } : {}) });
    try {
      this.logRepo.insert(ts, level, module, message, meta);
    } catch (err) {
      log.error('Failed to persist log row', { error: (err as Error).message });
    }
    this.emit('log', { ts, level, module, message, meta: meta ?? null });
  }

  /** Open a new position (called on a confirmed BUY fill). */
  public openPosition(input: {
    symbol: string;
    token: string;
    optionType: OptionType;
    strike: number;
    expiry: string;
    qty: number;
    entryPrice: number;
    initialSl: number;
  }): PositionRecord {
    const position = this.positionRepo.create({
      date: istDateStr(),
      symbol: input.symbol,
      token: input.token,
      optionType: input.optionType,
      strike: input.strike,
      expiry: input.expiry,
      qty: input.qty,
      entryPrice: input.entryPrice,
      entryTime: istNowStr(),
      initialSl: input.initialSl,
    });
    this.record(
      'info',
      'JournalEngine',
      `Position OPEN ${input.symbol} qty=${input.qty} @ ${input.entryPrice}`,
      {
        positionId: position.id,
        initialSl: input.initialSl,
      },
    );
    return position;
  }

  /** Persist trailing progress (crash-safe resume). */
  public updateTrailing(positionId: number, currentSl: number, highest: number): void {
    this.positionRepo.updateTrailing(positionId, currentSl, highest);
  }

  /** Close a position and refresh the daily summary. */
  public closePosition(input: {
    positionId: number;
    exitPrice: number;
    exitReason: ExitReason;
    qty: number;
    entryPrice: number;
  }): PositionRecord {
    const pnl = round2((input.exitPrice - input.entryPrice) * input.qty);
    this.positionRepo.close({
      id: input.positionId,
      exitPrice: input.exitPrice,
      exitTime: istNowStr(),
      exitReason: input.exitReason,
      pnl,
    });
    this.summaryRepo.recompute(istDateStr());
    const position = this.positionRepo.getById(input.positionId)!;
    this.record(
      'info',
      'JournalEngine',
      `Position CLOSED ${position.symbol} @ ${input.exitPrice} (${input.exitReason}) PnL=${pnl}`,
      { positionId: position.id },
    );
    return position;
  }

  /** Record a single fill. */
  public recordTrade(input: {
    positionId: number | null;
    symbol: string;
    token: string;
    side: OrderSide;
    qty: number;
    price: number;
    orderId: string | null;
    orderStatus: string | null;
    reason: string | null;
  }): TradeRecord {
    return this.tradeRepo.create({
      positionId: input.positionId,
      date: istDateStr(),
      time: istTimeStr(),
      symbol: input.symbol,
      token: input.token,
      side: input.side,
      qty: input.qty,
      price: input.price,
      orderId: input.orderId,
      orderStatus: input.orderStatus,
      reason: input.reason,
    });
  }

  // ── read side ─────────────────────────────────────────────────────────

  public getOpenPosition(): PositionRecord | undefined {
    return this.positionRepo.getOpen()[0];
  }

  public getTodayRealizedPnl(): number {
    return this.summaryRepo.get(istDateStr())?.gross_pnl ?? 0;
  }

  /** Number of BUY entries today (risk limit basis). */
  public getTradesTodayCount(): number {
    return this.tradeRepo.countByDate(istDateStr());
  }

  public getTodaySummary(): DailySummaryRecord {
    return (
      this.summaryRepo.get(istDateStr()) ?? {
        date: istDateStr(),
        trades_count: 0,
        gross_pnl: 0,
        wins: 0,
        losses: 0,
        notes: null,
      }
    );
  }

  public getRecentLogs(limit = 200, level?: string): LogRow[] {
    return this.logRepo.getRecent(limit, level);
  }

  /** End-of-day housekeeping. */
  public finalizeDay(): DailySummaryRecord {
    const summary = this.summaryRepo.recompute(istDateStr());
    this.logRepo.prune();
    this.record(
      'info',
      'JournalEngine',
      `Day finalised: trades=${summary.trades_count} pnl=${summary.gross_pnl}`,
    );
    return summary;
  }
}
