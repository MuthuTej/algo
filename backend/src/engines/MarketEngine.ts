import { EventEmitter } from 'events';
import { IBroker } from '../broker/IBroker';
import { SmartApiFeed } from '../broker/SmartApiFeed';
import { findAtmOptions } from '../broker/InstrumentMaster';
import { istCandleStamp, istDateStr } from '../utils/time';
import { AtmOptions, Candle, StrategyConfig, Tick } from '../types';
import { JournalEngine } from './JournalEngine';

/**
 * MarketEngine — owns broker session + market data:
 *   - SmartAPI login/logout
 *   - live feed lifecycle + tick cache
 *   - instrument master + ATM option resolution
 *   - historical candles (the 09:30 15-minute candle)
 *
 * Emits: 'tick' (Tick), 'feedStatus' (boolean)
 */
export class MarketEngine extends EventEmitter {
  private readonly lastTicks = new Map<string, Tick>();

  public constructor(
    private readonly broker: IBroker,
    private readonly feed: SmartApiFeed,
    private readonly journal: JournalEngine,
  ) {
    super();
    this.feed.on('tick', (tick: Tick) => {
      this.lastTicks.set(tick.token, tick);
      this.emit('tick', tick);
    });
    this.feed.on('status', (connected: boolean) => {
      this.journal.record(
        'info',
        'MarketEngine',
        `Feed ${connected ? 'connected' : 'disconnected'}`,
      );
      this.emit('feedStatus', connected);
    });
  }

  /** 09:00 routine: login and bring the websocket up. */
  public async connect(): Promise<void> {
    const session = await this.broker.login();
    this.journal.record('info', 'MarketEngine', 'Broker login OK');
    this.feed.connect(session);
  }

  /** 15:30 routine: tear everything down. */
  public async disconnect(): Promise<void> {
    this.feed.disconnect();
    this.feed.unsubscribeAll();
    this.lastTicks.clear();
    await this.broker.logout();
    this.journal.record('info', 'MarketEngine', 'Broker session closed');
  }

  public isBrokerConnected(): boolean {
    return this.broker.isLoggedIn();
  }

  public isFeedConnected(): boolean {
    return this.feed.isConnected();
  }

  /** Resolve ATM CE/PE for the configured underlying at the current spot. */
  public async resolveAtmOptions(cfg: StrategyConfig): Promise<AtmOptions> {
    const instruments = await this.broker.getInstrumentMaster();
    const spot = await this.broker.getLtp({
      exchange: 'NSE',
      tradingsymbol: cfg.underlyingSymbol,
      symboltoken: cfg.underlyingToken,
    });
    const atm = findAtmOptions(instruments, cfg.underlying, spot);
    this.journal.record(
      'info',
      'MarketEngine',
      `ATM resolved: spot=${spot} strike=${atm.strike} expiry=${atm.expiry}`,
      { ce: atm.ce.symbol, pe: atm.pe.symbol },
    );
    return { spot, strike: atm.strike, expiry: atm.expiry, ce: atm.ce, pe: atm.pe };
  }

  /**
   * Fetch today's 15-minute candles for an instrument and return the candle
   * whose timestamp is exactly 09:30 IST.
   */
  public async get0930Candle(exchange: string, symboltoken: string): Promise<Candle> {
    const today = istDateStr();
    const candles = await this.broker.getCandles({
      exchange,
      symboltoken,
      interval: 'FIFTEEN_MINUTE',
      fromdate: `${today} 09:15`,
      todate: istCandleStamp(),
    });
    this.journal.record(
      'info',
      'MarketEngine',
      `Fetched ${candles.length} candles for token ${symboltoken}`,
    );
    const candle = candles.find((c) => {
      // SmartAPI stamps: "2026-07-18T09:30:00+05:30"
      return c.timestamp.includes('T09:30');
    });
    if (!candle) {
      throw new Error(
        `09:30 candle not found for token ${symboltoken} (got ${candles.length} candles)`,
      );
    }
    return candle;
  }

  /** Subscribe option tokens (NFO) and/or the spot (NSE) to the live feed. */
  public subscribe(exchange: string, tokens: string[]): void {
    this.feed.subscribe([{ exchange, tokens }]);
  }

  /** Latest tick for a token, if any has been received. */
  public getLastTick(token: string): Tick | undefined {
    return this.lastTicks.get(token);
  }

  /** Latest LTP for a token (undefined until the first tick arrives). */
  public getLtp(token: string): number | undefined {
    return this.lastTicks.get(token)?.ltp;
  }
}
