/**
 * Shared domain types for the trading engine.
 * Enums are used everywhere instead of boolean flags (per spec).
 */

/** Strategy state machine states. Transitions are owned by StrategyEngine. */
export enum TradingState {
  IDLE = 'IDLE',
  LOGIN = 'LOGIN',
  CONNECTED = 'CONNECTED',
  WAITING_FOR_BASE_CANDLE = 'WAITING_FOR_BASE_CANDLE',
  WAITING_FOR_ENTRY = 'WAITING_FOR_ENTRY',
  BUYING = 'BUYING',
  POSITION_OPEN = 'POSITION_OPEN',
  TRAILING = 'TRAILING',
  EXITING = 'EXITING',
  MARKET_CLOSED = 'MARKET_CLOSED',
}

export enum OptionType {
  CE = 'CE',
  PE = 'PE',
}

export enum OrderSide {
  BUY = 'BUY',
  SELL = 'SELL',
}

export enum OrderState {
  PENDING = 'PENDING',
  PLACED = 'PLACED',
  COMPLETE = 'COMPLETE',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
  FAILED = 'FAILED',
}

export enum ExitReason {
  SL_HIT = 'SL_HIT',
  SQUARE_OFF = 'SQUARE_OFF',
  RISK_BREACH = 'RISK_BREACH',
  MANUAL = 'MANUAL',
}

export enum LogLevel {
  DEBUG = 'debug',
  INFO = 'info',
  WARN = 'warn',
  ERROR = 'error',
}

/** One row of the Angel One instrument master file. */
export interface Instrument {
  token: string;
  symbol: string;
  name: string;
  /** DDMMMYYYY, e.g. 23JUL2026 (empty for cash instruments) */
  expiry: string;
  /** Actual strike price in rupees (master file stores paise*100; normalised on load) */
  strike: number;
  lotsize: number;
  instrumenttype: string;
  exch_seg: string;
  tick_size: number;
}

/** OHLCV candle (times are IST wall-clock strings from SmartAPI). */
export interface Candle {
  timestamp: string; // e.g. 2026-07-18T09:20:00+05:30
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** A live tick from the market feed. */
export interface Tick {
  token: string;
  ltp: number;
  exchangeTimestamp: number;
}

/** The pair of ATM option instruments the strategy trades. */
export interface AtmOptions {
  spot: number;
  strike: number;
  expiry: string;
  ce: Instrument;
  pe: Instrument;
}

/** Per-leg strategy setup computed from the 09:20 base candle. */
export interface LegSetup {
  optionType: OptionType;
  instrument: Instrument;
  /** OPEN of the 09:20 1-minute base candle */
  candleOpen: number;
  /** candleOpen x entryMultiplier */
  entryLevel: number;
  /** Set true once this leg has produced a trade (or is disabled). */
  triggered: boolean;
}

/** Persisted position row. */
export interface PositionRecord {
  id: number;
  date: string;
  symbol: string;
  token: string;
  option_type: OptionType;
  strike: number;
  expiry: string;
  qty: number;
  entry_price: number;
  entry_time: string;
  initial_sl: number;
  current_sl: number;
  highest_price: number;
  exit_price: number | null;
  exit_time: string | null;
  exit_reason: ExitReason | null;
  pnl: number | null;
  status: 'OPEN' | 'CLOSED';
}

/** Persisted trade (a single fill) row. */
export interface TradeRecord {
  id: number;
  position_id: number | null;
  date: string;
  time: string;
  symbol: string;
  token: string;
  side: OrderSide;
  qty: number;
  price: number;
  order_id: string | null;
  order_status: string | null;
  reason: string | null;
}

export interface DailySummaryRecord {
  date: string;
  trades_count: number;
  gross_pnl: number;
  wins: number;
  losses: number;
  notes: string | null;
}

/** Runtime-editable strategy configuration (stored in the config table). */
export interface StrategyConfig {
  /** Underlying index name as it appears in the instrument master, e.g. NIFTY */
  underlying: string;
  /** NSE token of the underlying spot index (26000 = Nifty 50) */
  underlyingToken: string;
  /** Trading symbol of the spot index for LTP queries */
  underlyingSymbol: string;
  /** Number of lots to buy per trade */
  lots: number;
  /** Entry = candleOpen x entryMultiplier (1.25 = +25% per spec) */
  entryMultiplier: number;
  /** Initial SL percent below executed entry (0.03 = 3%) */
  initialSlPct: number;
  /** Every completed +trailStepPct move of entry ... */
  trailStepPct: number;
  /** ... raises the SL by +trailMovePct of entry */
  trailMovePct: number;
  /** Hard daily loss limit in rupees (positive number) */
  dailyMaxLoss: number;
  /** Daily profit target in rupees; trading stops for the day once reached */
  dailyMaxProfit: number;
  /** Max completed trades per day */
  maxTradesPerDay: number;
  /** Master kill switch — blocks all new entries and squares off */
  killSwitch: boolean;
  /** true = simulated fills, false = real orders */
  paperTrading: boolean;
  /** Strategy master enable — scheduler skips the day when false */
  enabled: boolean;
}

/** Order request passed from OrderEngine to the broker adapter. */
export interface OrderRequest {
  side: OrderSide;
  instrument: Instrument;
  qty: number;
  reason: string;
}

/** Result of an order lifecycle (placement + fill confirmation). */
export interface OrderResult {
  state: OrderState;
  orderId: string | null;
  /** Average executed price (LTP for paper trades) */
  fillPrice: number | null;
  message: string;
}

/** Snapshot pushed to the dashboard over Socket.IO and GET /status. */
export interface StatusSnapshot {
  state: TradingState;
  brokerConnected: boolean;
  feedConnected: boolean;
  paperTrading: boolean;
  killSwitch: boolean;
  todayPnl: number;
  tradesToday: number;
  position: {
    symbol: string;
    optionType: OptionType;
    qty: number;
    entryPrice: number;
    ltp: number;
    highest: number;
    currentSl: number;
    pnl: number;
  } | null;
  legs: Array<{
    optionType: OptionType;
    symbol: string;
    candleOpen: number | null;
    entryLevel: number | null;
    ltp: number | null;
    triggered: boolean;
  }>;
  updatedAt: string;
}
