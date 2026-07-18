import { EventEmitter } from 'events';
import { IBroker } from '../broker/IBroker';
import { ORDER_RETRY } from '../config/constants';
import { sleep } from '../utils/time';
import { OrderRequest, OrderResult, OrderState, StrategyConfig } from '../types';
import { JournalEngine } from './JournalEngine';

/**
 * OrderEngine — the only module that turns strategy decisions into broker
 * orders. Supports:
 *   - paper mode: instant simulated fills at the live LTP (no broker calls)
 *   - live mode: MARKET orders with retry + fill confirmation via order book
 *
 * Emits 'orderUpdate' events for the dashboard at every lifecycle step.
 */
export class OrderEngine extends EventEmitter {
  public constructor(
    private readonly broker: IBroker,
    private readonly getConfig: () => StrategyConfig,
    private readonly journal: JournalEngine,
    /** Latest LTP lookup (from the MarketEngine tick cache). */
    private readonly getLtp: (token: string) => number | undefined,
  ) {
    super();
  }

  /** Execute a MARKET order end-to-end and resolve with the fill result. */
  public async executeMarketOrder(req: OrderRequest): Promise<OrderResult> {
    const cfg = this.getConfig();
    this.notify(
      req,
      OrderState.PENDING,
      null,
      null,
      `Placing ${req.side} ${req.instrument.symbol}`,
    );

    const result = cfg.paperTrading ? await this.executePaper(req) : await this.executeLive(req);

    this.journal.recordTrade({
      positionId: null,
      symbol: req.instrument.symbol,
      token: req.instrument.token,
      side: req.side,
      qty: req.qty,
      price: result.fillPrice ?? 0,
      orderId: result.orderId,
      orderStatus: result.state,
      reason: req.reason,
    });
    this.notify(req, result.state, result.orderId, result.fillPrice, result.message);
    return result;
  }

  // ── paper trading ──────────────────────────────────────────────────────

  private async executePaper(req: OrderRequest): Promise<OrderResult> {
    const ltp = this.getLtp(req.instrument.token);
    if (ltp === undefined || ltp <= 0) {
      return {
        state: OrderState.FAILED,
        orderId: null,
        fillPrice: null,
        message: 'Paper order failed: no LTP available for fill simulation',
      };
    }
    const orderId = `PAPER-${Date.now()}`;
    this.journal.record(
      'info',
      'OrderEngine',
      `[PAPER] ${req.side} ${req.qty} x ${req.instrument.symbol} filled @ ${ltp}`,
      { orderId, reason: req.reason },
    );
    return {
      state: OrderState.COMPLETE,
      orderId,
      fillPrice: ltp,
      message: `Paper fill @ ${ltp}`,
    };
  }

  // ── live trading ───────────────────────────────────────────────────────

  private async executeLive(req: OrderRequest): Promise<OrderResult> {
    let orderId: string | null = null;
    let lastError = '';

    // Retry placement (network/broker hiccups) — never double-place: if we
    // received an order id, we stop retrying and confirm instead.
    for (let attempt = 1; attempt <= ORDER_RETRY.MAX_ATTEMPTS && !orderId; attempt++) {
      try {
        orderId = await this.broker.placeOrder({
          variety: 'NORMAL',
          transactiontype: req.side,
          ordertype: 'MARKET',
          producttype: 'INTRADAY',
          duration: 'DAY',
          exchange: req.instrument.exch_seg,
          tradingsymbol: req.instrument.symbol,
          symboltoken: req.instrument.token,
          quantity: req.qty,
        });
        this.journal.record(
          'info',
          'OrderEngine',
          `Order placed ${req.side} ${req.instrument.symbol}`,
          {
            orderId,
            attempt,
          },
        );
      } catch (err) {
        lastError = (err as Error).message;
        this.journal.record(
          'error',
          'OrderEngine',
          `placeOrder attempt ${attempt} failed: ${lastError}`,
        );
        if (attempt < ORDER_RETRY.MAX_ATTEMPTS) await sleep(ORDER_RETRY.BACKOFF_MS * attempt);
      }
    }

    if (!orderId) {
      return {
        state: OrderState.FAILED,
        orderId: null,
        fillPrice: null,
        message: `Order placement failed after ${ORDER_RETRY.MAX_ATTEMPTS} attempts: ${lastError}`,
      };
    }

    return this.confirmFill(req, orderId);
  }

  /** Poll the order book until the order completes or is rejected. */
  private async confirmFill(req: OrderRequest, orderId: string): Promise<OrderResult> {
    for (let poll = 0; poll < ORDER_RETRY.POLL_MAX_ATTEMPTS; poll++) {
      await sleep(ORDER_RETRY.POLL_INTERVAL_MS);
      try {
        const book = await this.broker.getOrderBook();
        const entry = book.find((o) => o.orderid === orderId);
        if (!entry) continue;
        if (entry.status === 'complete') {
          const fillPrice =
            entry.averageprice > 0 ? entry.averageprice : (this.getLtp(req.instrument.token) ?? 0);
          return {
            state: OrderState.COMPLETE,
            orderId,
            fillPrice,
            message: `Filled @ ${fillPrice}`,
          };
        }
        if (entry.status === 'rejected' || entry.status === 'cancelled') {
          return {
            state: entry.status === 'rejected' ? OrderState.REJECTED : OrderState.CANCELLED,
            orderId,
            fillPrice: null,
            message: `Order ${entry.status}: ${entry.text}`,
          };
        }
      } catch (err) {
        this.journal.record(
          'warn',
          'OrderEngine',
          `Order book poll failed: ${(err as Error).message}`,
        );
      }
    }
    // A MARKET order that never confirmed — surface loudly; do NOT assume a fill.
    return {
      state: OrderState.PLACED,
      orderId,
      fillPrice: null,
      message: 'Order placed but fill not confirmed in time — check broker terminal!',
    };
  }

  private notify(
    req: OrderRequest,
    state: OrderState,
    orderId: string | null,
    fillPrice: number | null,
    message: string,
  ): void {
    this.emit('orderUpdate', {
      side: req.side,
      symbol: req.instrument.symbol,
      qty: req.qty,
      state,
      orderId,
      fillPrice,
      message,
      reason: req.reason,
    });
  }
}
