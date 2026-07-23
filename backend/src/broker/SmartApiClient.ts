import axios, { AxiosInstance } from 'axios';
import { authenticator } from 'otplib';
import { SMARTAPI } from '../config/constants';
import { env } from '../config/env';
import { moduleLogger } from '../utils/logger';
import { Candle, Instrument } from '../types';
import { BrokerOrderBookEntry, BrokerSession, IBroker, PlaceOrderParams } from './IBroker';
import { InstrumentMasterStore } from './InstrumentMaster';

const log = moduleLogger('SmartApiClient');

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

  public async getCandles(params: {
    exchange: string;
    symboltoken: string;
    interval: 'ONE_MINUTE' | 'FIVE_MINUTE' | 'FIFTEEN_MINUTE' | 'ONE_DAY';
    fromdate: string;
    todate: string;
  }, attempt = 1): Promise<Candle[]> {
    try {
      const res = await this.http.post<
        SmartApiEnvelope<Array<[string, number, number, number, number, number]>>
      >(SMARTAPI.CANDLE_DATA, params, { headers: this.authHeaders() });
      if (!res.data.status || !Array.isArray(res.data.data)) {
        throw new Error(`getCandleData failed: ${res.data.message}`);
      }
      return res.data.data.map((row) => ({
        timestamp: row[0],
        open: row[1],
        high: row[2],
        low: row[3],
        close: row[4],
        volume: row[5],
      }));
    } catch (err: any) {
      if (err.isAxiosError && err.response) {
        const isRateLimit = err.response.status === 403 || err.response.status === 429;
        if (isRateLimit && attempt <= 3) {
          log.warn(`getCandles rate limited (${err.response.status}), retrying attempt ${attempt}...`);
          await new Promise((r) => setTimeout(r, 2000 * attempt));
          return this.getCandles(params, attempt + 1);
        }
        throw new Error(`getCandleData failed: ${err.response.status} - ${JSON.stringify(err.response.data)}`);
      }
      throw err;
    }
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
