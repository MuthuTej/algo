import { StrategyConfig } from '../types';

/** Angel One SmartAPI endpoints. */
export const SMARTAPI = {
  BASE_URL: 'https://apiconnect.angelone.in',
  LOGIN: '/rest/auth/angelbroking/user/v1/loginByPassword',
  LOGOUT: '/rest/secure/angelbroking/user/v1/logout',
  GENERATE_TOKENS: '/rest/auth/angelbroking/jwt/v1/generateTokens',
  PROFILE: '/rest/secure/angelbroking/user/v1/getProfile',
  CANDLE_DATA: '/rest/secure/angelbroking/historical/v1/getCandleData',
  LTP_DATA: '/rest/secure/angelbroking/order/v1/getLtpData',
  PLACE_ORDER: '/rest/secure/angelbroking/order/v1/placeOrder',
  ORDER_BOOK: '/rest/secure/angelbroking/order/v1/getOrderBook',
  POSITIONS: '/rest/secure/angelbroking/order/v1/getPosition',
  INSTRUMENT_MASTER_URL:
    'https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json',
  WS_URL: 'wss://smartapisocket.angelone.in/smart-stream',
} as const;

/** SmartAPI websocket subscribe modes. */
export const WS_MODE = { LTP: 1, QUOTE: 2, SNAP_QUOTE: 3 } as const;

/** SmartAPI websocket exchange type codes. */
export const WS_EXCHANGE: Record<string, number> = {
  NSE: 1,
  NFO: 2,
  BSE: 3,
  BFO: 4,
  MCX: 5,
  NCDEX: 7,
  CDS: 13,
};

/** IANA timezone all market logic runs in. */
export const IST_TZ = 'Asia/Kolkata';

/**
 * The base candle every entry level is derived from: the ONE-MINUTE candle
 * stamped 09:20 IST. It covers 09:20:00-09:20:59, so it is only complete
 * (and fetchable) from 09:21 onwards — hence CRON.INIT_STRATEGY at 09:21.
 */
export const BASE_CANDLE = {
  /** SmartAPI candle interval */
  INTERVAL: 'ONE_MINUTE',
  /** IST wall-clock stamp of the candle whose OPEN is the base price */
  TIME: '09:20',
  /** Start of the history window we request (market open) */
  FROM: '09:15',
  /** Minutes since IST midnight from which the candle can be read */
  READY_MINUTE: 9 * 60 + 21,
  /** Retries while the broker has not published the candle yet */
  FETCH_RETRIES: 3,
  FETCH_RETRY_DELAY_MS: 3000,
} as const;

/** Cron expressions (all evaluated in IST, weekdays only). */
export const CRON = {
  LOGIN: '0 9 * * 1-5', // 09:00 login + connect feed
  INIT_STRATEGY: '21 9 * * 1-5', // 09:21 read 09:20 1-min candle, arm entries
  SQUARE_OFF: '20 15 * * 1-5', // 15:20 square off everything
  MARKET_CLOSE: '30 15 * * 1-5', // 15:30 logout + finalise day
} as const;

/** Default runtime config written to the DB on first boot. */
export const DEFAULT_CONFIG: StrategyConfig = {
  underlying: 'NIFTY',
  underlyingToken: '26000',
  underlyingSymbol: 'Nifty 50',
  lots: 1,
  entryMultiplier: 1.25,
  initialSlPct: 0.03,
  trailStepPct: 0.01,
  trailMovePct: 0.01,
  dailyMaxLoss: 2500,
  dailyMaxProfit: 10000,
  maxTradesPerDay: 2,
  killSwitch: false,
  paperTrading: true,
  enabled: true,
};

/**
 * Historical-candle retry policy. Angel One throttles the candle endpoint
 * hard around market open and reports it in-band (HTTP 200 + status:false),
 * so backoff here is the difference between arming and losing the day.
 */
export const CANDLE_RETRY = {
  MAX_ATTEMPTS: 4,
  /** Exponential: 2s, 4s, 8s */
  BASE_DELAY_MS: 2000,
} as const;

/**
 * Strategy-init retry policy. The base candle is historical data, so a later
 * retry still reads the correct 09:20 open — only the arming time slips.
 */
export const STRATEGY_INIT = {
  MAX_ATTEMPTS: 5,
  /** Linear: 15s, 30s, 45s, 60s — armed by ~09:24 in the worst case */
  BACKOFF_MS: 15000,
  /** Spacing between the CE and PE candle fetches */
  LEG_FETCH_GAP_MS: 4000,
} as const;

/** Order placement retry policy. */
export const ORDER_RETRY = {
  MAX_ATTEMPTS: 3,
  BACKOFF_MS: 1500,
  /** Order book polling while waiting for a fill */
  POLL_INTERVAL_MS: 1000,
  POLL_MAX_ATTEMPTS: 20,
} as const;

/** Websocket reconnect policy. */
export const FEED_RECONNECT = {
  BASE_DELAY_MS: 1000,
  MAX_DELAY_MS: 30000,
  HEARTBEAT_INTERVAL_MS: 25000,
} as const;
