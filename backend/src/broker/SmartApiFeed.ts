import { EventEmitter } from 'events';
import WebSocket from 'ws';
import { FEED_RECONNECT, SMARTAPI, WS_EXCHANGE, WS_MODE } from '../config/constants';
import { env } from '../config/env';
import { moduleLogger } from '../utils/logger';
import { Tick } from '../types';
import { BrokerSession } from './IBroker';

const log = moduleLogger('SmartApiFeed');

export interface FeedSubscription {
  exchange: string; // NSE | NFO | ...
  tokens: string[];
}

/**
 * SmartAPI WebSocket 2.0 market feed.
 *
 * Emits:
 *  - 'tick'    (tick: Tick)          — decoded LTP packets
 *  - 'status'  (connected: boolean)  — connection state changes
 *
 * Handles the "ping" heartbeat, binary frame decoding and automatic
 * reconnect with exponential backoff + resubscription.
 */
export class SmartApiFeed extends EventEmitter {
  private ws: WebSocket | null = null;
  private session: BrokerSession | null = null;
  private subscriptions: FeedSubscription[] = [];
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private closedByUs = false;
  private connected = false;

  public connect(session: BrokerSession): void {
    this.session = session;
    this.closedByUs = false;
    this.open();
  }

  public isConnected(): boolean {
    return this.connected;
  }

  /** Subscribe to LTP ticks; remembered for automatic resubscribe. */
  public subscribe(subs: FeedSubscription[]): void {
    for (const sub of subs) {
      const existing = this.subscriptions.find((s) => s.exchange === sub.exchange);
      if (existing) {
        for (const t of sub.tokens) {
          if (!existing.tokens.includes(t)) existing.tokens.push(t);
        }
      } else {
        this.subscriptions.push({ exchange: sub.exchange, tokens: [...sub.tokens] });
      }
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendSubscribe(subs);
    }
  }

  public unsubscribeAll(): void {
    this.subscriptions = [];
  }

  public disconnect(): void {
    this.closedByUs = true;
    this.stopHeartbeat();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
    this.setConnected(false);
  }

  // ── internals ──────────────────────────────────────────────────────────

  private open(): void {
    if (!this.session) throw new Error('Feed connect() requires a broker session');
    log.info('Connecting market feed websocket…');
    this.ws = new WebSocket(SMARTAPI.WS_URL, {
      headers: {
        Authorization: `Bearer ${this.session.jwtToken}`,
        'x-api-key': env.smartApi.apiKey,
        'x-client-code': env.smartApi.clientCode,
        'x-feed-token': this.session.feedToken,
      },
    });

    this.ws.on('open', () => {
      log.info('Market feed connected');
      this.reconnectAttempts = 0;
      this.setConnected(true);
      this.startHeartbeat();
      if (this.subscriptions.length > 0) this.sendSubscribe(this.subscriptions);
    });

    this.ws.on('message', (data: WebSocket.RawData, isBinary: boolean) => {
      if (!isBinary) return; // "pong" heartbeat replies
      try {
        const tick = this.decodeTick(data as Buffer);
        if (tick) this.emit('tick', tick);
      } catch (err) {
        log.warn('Failed to decode tick', { error: (err as Error).message });
      }
    });

    this.ws.on('error', (err) => {
      log.error('Feed websocket error', { error: err.message });
    });

    this.ws.on('close', () => {
      this.stopHeartbeat();
      this.setConnected(false);
      if (!this.closedByUs) {
        const delay = Math.min(
          FEED_RECONNECT.BASE_DELAY_MS * 2 ** this.reconnectAttempts,
          FEED_RECONNECT.MAX_DELAY_MS,
        );
        this.reconnectAttempts += 1;
        log.warn(`Feed disconnected — reconnecting in ${delay}ms`, {
          attempt: this.reconnectAttempts,
        });
        setTimeout(() => {
          if (!this.closedByUs) this.open();
        }, delay);
      }
    });
  }

  private sendSubscribe(subs: FeedSubscription[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const tokenList = subs
      .filter((s) => s.tokens.length > 0)
      .map((s) => ({
        exchangeType: WS_EXCHANGE[s.exchange] ?? 1,
        tokens: s.tokens,
      }));
    if (tokenList.length === 0) return;
    const payload = {
      correlationID: 'algo-engine',
      action: 1, // subscribe
      params: { mode: WS_MODE.LTP, tokenList },
    };
    this.ws.send(JSON.stringify(payload));
    log.info('Subscribed to feed tokens', {
      tokens: subs.map((s) => `${s.exchange}:${s.tokens.join(',')}`),
    });
  }

  /**
   * Decode a SmartAPI 2.0 binary packet (LTP mode = 51 bytes, little endian):
   *   [0]     mode
   *   [1]     exchange type
   *   [2-26]  token (null-padded ascii)
   *   [27-34] sequence number (int64)
   *   [35-42] exchange timestamp ms (int64)
   *   [43-50] LTP in paise (int64)
   */
  private decodeTick(buf: Buffer): Tick | null {
    if (buf.length < 51) return null;
    const token = buf.subarray(2, 27).toString('ascii').replace(/\0/g, '').trim();
    const exchangeTimestamp = Number(buf.readBigInt64LE(35));
    const ltp = Number(buf.readBigInt64LE(43)) / 100;
    if (!token || !Number.isFinite(ltp)) return null;
    return { token, ltp, exchangeTimestamp };
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send('ping');
      }
    }, FEED_RECONNECT.HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private setConnected(connected: boolean): void {
    if (this.connected !== connected) {
      this.connected = connected;
      this.emit('status', connected);
    }
  }
}
