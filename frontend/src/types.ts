/** Mirrors of the backend API/socket payload shapes. */

export type TradingState =
  | 'IDLE'
  | 'LOGIN'
  | 'CONNECTED'
  | 'WAITING_FOR_BASE_CANDLE'
  | 'WAITING_FOR_ENTRY'
  | 'BUYING'
  | 'POSITION_OPEN'
  | 'TRAILING'
  | 'EXITING'
  | 'MARKET_CLOSED';

export interface PositionInfo {
  symbol: string;
  optionType: 'CE' | 'PE';
  qty: number;
  entryPrice: number;
  ltp: number;
  highest: number;
  currentSl: number;
  pnl: number;
}

export interface LegInfo {
  optionType: 'CE' | 'PE';
  symbol: string;
  candleOpen: number | null;
  entryLevel: number | null;
  ltp: number | null;
  triggered: boolean;
}

export interface StatusSnapshot {
  state: TradingState;
  brokerConnected: boolean;
  feedConnected: boolean;
  paperTrading: boolean;
  killSwitch: boolean;
  todayPnl: number;
  tradesToday: number;
  position: PositionInfo | null;
  legs: LegInfo[];
  updatedAt: string;
}

export interface PositionRecord {
  id: number;
  date: string;
  symbol: string;
  option_type: 'CE' | 'PE';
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
  exit_reason: string | null;
  pnl: number | null;
  status: 'OPEN' | 'CLOSED';
}

export interface TradeRecord {
  id: number;
  position_id: number | null;
  date: string;
  time: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  order_id: string | null;
  order_status: string | null;
  reason: string | null;
}

export interface LogRow {
  id?: number;
  ts: string;
  level: string;
  module: string | null;
  message: string;
  meta: unknown;
}

export interface DailySummary {
  date: string;
  trades_count: number;
  gross_pnl: number;
  wins: number;
  losses: number;
}

export interface StrategyConfig {
  underlying: string;
  underlyingToken: string;
  underlyingSymbol: string;
  lots: number;
  entryMultiplier: number;
  initialSlPct: number;
  trailStepPct: number;
  trailMovePct: number;
  dailyMaxLoss: number;
  dailyMaxProfit: number;
  maxTradesPerDay: number;
  killSwitch: boolean;
  paperTrading: boolean;
  enabled: boolean;
}

export interface OrderUpdate {
  side: 'BUY' | 'SELL';
  symbol: string;
  qty: number;
  state: string;
  orderId: string | null;
  fillPrice: number | null;
  message: string;
  reason: string;
}
