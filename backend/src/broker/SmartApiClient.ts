import axios, { AxiosInstance } from 'axios';
import { authenticator } from 'otplib';
import { CANDLE_RETRY, SMARTAPI } from '../config/constants';
import { env } from '../config/env';
import { moduleLogger } from '../utils/logger';
import { Candle, Instrument } from '../types';
import { BrokerOrderBookEntry, BrokerSession, IBroker, PlaceOrderParams } from './IBroker';
import { InstrumentMasterStore } from './InstrumentMaster';
import { sleep } from '../utils/time';

const log = moduleLogger('SmartApiClient');

/**
 * Angel One signals throttling in-band — HTTP 200 with `status: false` and a
 * "Too many requests" message — as well as (rarely) with 403/429. Matching the
 * message is therefore mandatory, not a fallback.
 */
export function isThrottleMessage(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('too many requests') ||
    m.includes('rate limit') ||
    m.includes('access rate') ||
    m.includes('exceeding access')
  );
}

interface SmartApiEnvelope<T> {
  status: boolean;
  message: string;
  errorcode: string;
  data: T;
}

/**
 * Angel One SmartAPI HTTP adapter.
 * Handles login (MPIN + TOTP), candles, LTP, orders and the order book.
 * This is the ONLY class that issues SmartAPI REST calls.
 */
export class SmartApiClient implements IBroker {
  private readonly http: AxiosInstance;
  private session: BrokerSession | null = null;
  private readonly instruments = new InstrumentMasterStore();

  public constructor() {
    this.http = axios.create({
      baseURL: SMARTAPI.BASE_URL,
      timeout: 15000,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-UserType': 'USER',
        'X-SourceID': 'WEB',
        'X-ClientLocalIP': '127.0.0.1',
        'X-ClientPublicIP': '106.0.0.1',
        'X-MACAddress': '00:00:00:00:00:00',
        'X-PrivateKey': env.smartApi.apiKey,
      },
    });
  }

  public async login(): Promise<BrokerSession> {
    const totp = authenticator.generate(env.smartApi.totpSecret);
    log.info('Logging in to SmartAPI', { clientCode: env.smartApi.clientCode });
    const res = await this.http.post<
      SmartApiEnvelope<{ jwtToken: string; refreshToken: string; feedToken: string }>
    >(SMARTAPI.LOGIN, {
      clientcode: env.smartApi.clientCode,
      password: env.smartApi.mpin,
      totp,
      state: 'algo-engine',
    });
    if (!res.data.status || !res.data.data) {
      throw new Error(`SmartAPI login failed: ${res.data.message} (${res.data.errorcode})`);
    }
    this.session = {
      jwtToken: res.data.data.jwtToken,
      refreshToken: res.data.data.refreshToken,
      feedToken: res.data.data.feedToken,
    };
    log.info('SmartAPI login OK');
    return this.session;
  }

  public async logout(): Promise<void> {
    if (!this.session) return;
    try {
      await this.http.post(
        SMARTAPI.LOGOUT,
        { clientcode: env.smartApi.clientCode },
        { headers: this.authHeaders() },
      );
      log.info('SmartAPI logout OK');
    } catch (err) {
      log.warn('SmartAPI logout failed (session will expire on its own)', {
        error: (err as Error).message,
      });
    } finally {
      this.session = null;
    }
  }

  public isLoggedIn(): boolean {
    return this.session !== null;
  }

  public getSession(): BrokerSession {
    if (!this.session) throw new Error('Not logged in to SmartAPI');
    return this.session;
  }

  /**
   * Historical candles, retried with exponential backoff on throttling and
   * transient network failures. Angel One rejects bursts around market open,
   * and an unretried rejection here strands the strategy for the whole day.
   */
  public async getCandles(params: {
    exchange: string;
    symboltoken: string;
    interval: 'ONE_MINUTE' | 'FIVE_MINUTE' | 'FIFTEEN_MINUTE' | 'ONE_DAY';
    fromdate: string;
    todate: string;
  }): Promise<Candle[]> {
    let lastError = 'unknown error';

    for (let attempt = 1; attempt <= CANDLE_RETRY.MAX_ATTEMPTS; attempt++) {
      let retryable = false;
      try {
        const res = await this.http.post<
          SmartApiEnvelope<Array<[string, number, number, number, number, number]>>
        >(SMARTAPI.CANDLE_DATA, params, { headers: this.authHeaders() });

        if (res.data.status && Array.isArray(res.data.data)) {
          return res.data.data.map((row) => ({
            timestamp: row[0],
            open: row[1],
            high: row[2],
            low: row[3],
            close: row[4],
            volume: row[5],
          }));
        }
        // HTTP 200 but status:false — this is how throttling actually arrives.
        lastError = res.data.message || res.data.errorcode || 'unknown error';
        retryable = isThrottleMessage(lastError);
      } catch (err) {
        const axiosErr = err as { isAxiosError?: boolean; response?: { status: number; data: unknown }; message?: string };
        if (axiosErr.isAxiosError && axiosErr.response) {
          lastError = `${axiosErr.response.status} - ${JSON.stringify(axiosErr.response.data)}`;
          retryable = axiosErr.response.status === 403 || axiosErr.response.status === 429;
        } else {
          // No response at all: timeout / socket error — worth another try.
          lastError = axiosErr.message ?? String(err);
          retryable = true;
        }
      }

      if (!retryable || attempt === CANDLE_RETRY.MAX_ATTEMPTS) break;

      const delay = CANDLE_RETRY.BASE_DELAY_MS * 2 ** (attempt - 1);
      log.warn(
        `getCandles throttled/failed (${lastError}) — retry ${attempt}/${CANDLE_RETRY.MAX_ATTEMPTS - 1} in ${delay}ms`,
      );
      await sleep(delay);
    }

    throw new Error(`getCandleData failed: ${lastError}`);
  }

  public async getLtp(params: {
    exchange: string;
    tradingsymbol: string;
    symboltoken: string;
  }): Promise<number> {
    const res = await this.http.post<SmartApiEnvelope<{ ltp: number }>>(SMARTAPI.LTP_DATA, params, {
      headers: this.authHeaders(),
    });
    if (!res.data.status || !res.data.data) {
      throw new Error(`getLtpData failed: ${res.data.message}`);
    }
    return res.data.data.ltp;
  }

  public async placeOrder(params: PlaceOrderParams): Promise<string> {
    const res = await this.http.post<SmartApiEnvelope<{ orderid: string; uniqueorderid: string }>>(
      SMARTAPI.PLACE_ORDER,
      { ...params, quantity: String(params.quantity) },
      { headers: this.authHeaders() },
    );
    if (!res.data.status || !res.data.data?.orderid) {
      throw new Error(`placeOrder failed: ${res.data.message} (${res.data.errorcode})`);
    }
    return res.data.data.orderid;
  }

  public async getOrderBook(): Promise<BrokerOrderBookEntry[]> {
    const res = await this.http.get<SmartApiEnvelope<Array<Record<string, unknown>>>>(
      SMARTAPI.ORDER_BOOK,
      { headers: this.authHeaders() },
    );
    if (!res.data.status) {
      throw new Error(`getOrderBook failed: ${res.data.message}`);
    }
    return (res.data.data ?? []).map((o) => ({
      orderid: String(o.orderid ?? ''),
      status: String(o.status ?? '').toLowerCase(),
      averageprice: Number(o.averageprice ?? 0),
      filledshares: Number(o.filledshares ?? 0),
      text: String(o.text ?? ''),
    }));
  }

  public async getInstrumentMaster(): Promise<Instrument[]> {
    return this.instruments.load();
  }

  private authHeaders(): Record<string, string> {
    return { Authorization: `Bearer ${this.getSession().jwtToken}` };
  }
}
