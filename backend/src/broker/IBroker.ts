import { Candle, Instrument } from '../types';

/**
 * Broker adapter contract (dependency inversion).
 * Engines depend on this interface, never on SmartAPI directly, so the
 * broker can be swapped or mocked in tests.
 */
export interface BrokerSession {
  jwtToken: string;
  refreshToken: string;
  feedToken: string;
}

export interface PlaceOrderParams {
  variety: 'NORMAL';
  transactiontype: 'BUY' | 'SELL';
  ordertype: 'MARKET';
  producttype: 'INTRADAY';
  duration: 'DAY';
  exchange: string;
  tradingsymbol: string;
  symboltoken: string;
  quantity: number;
}

export interface BrokerOrderBookEntry {
  orderid: string;
  status: string; // complete | rejected | open | cancelled ...
  averageprice: number;
  filledshares: number;
  text: string; // rejection reason
}

export interface IBroker {
  /** Authenticate and establish a session. */
  login(): Promise<BrokerSession>;
  /** Invalidate the session. */
  logout(): Promise<void>;
  /** True when a session is currently held. */
  isLoggedIn(): boolean;
  /** Current session (throws when not logged in). */
  getSession(): BrokerSession;
  /** Historical candles for an instrument. */
  getCandles(params: {
    exchange: string;
    symboltoken: string;
    interval: 'ONE_MINUTE' | 'FIVE_MINUTE' | 'FIFTEEN_MINUTE' | 'ONE_DAY';
    fromdate: string; // "YYYY-MM-DD HH:mm" IST
    todate: string;
  }): Promise<Candle[]>;
  /** Spot LTP snapshot via REST (used before the feed is warmed up). */
  getLtp(params: { exchange: string; tradingsymbol: string; symboltoken: string }): Promise<number>;
  /** Place an order; resolves to the broker order id. */
  placeOrder(params: PlaceOrderParams): Promise<string>;
  /** Fetch today's order book. */
  getOrderBook(): Promise<BrokerOrderBookEntry[]>;
  /** Download (or reuse cached) instrument master. */
  getInstrumentMaster(): Promise<Instrument[]>;
}
