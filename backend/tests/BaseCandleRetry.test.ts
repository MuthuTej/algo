import { EventEmitter } from 'events';
import { MarketEngine } from '../src/engines/MarketEngine';
import { isThrottleMessage } from '../src/broker/SmartApiClient';
import { BASE_CANDLE } from '../src/config/constants';
import { Candle } from '../src/types';
import { IBroker } from '../src/broker/IBroker';
import { SmartApiFeed } from '../src/broker/SmartApiFeed';
import { JournalEngine } from '../src/engines/JournalEngine';

/**
 * Regression cover for the 2026-08-18 session, which armed nothing because
 * Angel One answered the 09:20 candle request with HTTP 200 +
 * "Too many requests" and every retry layer let it through.
 */
const candle = (stamp: string, open: number): Candle => ({
  timestamp: `2026-08-18T${stamp}:00+05:30`,
  open,
  high: open,
  low: open,
  close: open,
  volume: 0,
});

const SERIES = [candle('09:15', 90), candle('09:20', 100), candle('09:21', 110)];

/** MarketEngine only needs `.on` from the feed and `.record` from the journal. */
function makeEngine(getCandles: IBroker['getCandles']) {
  const journal = { record: () => undefined } as unknown as JournalEngine;
  const feed = new EventEmitter() as unknown as SmartApiFeed;
  const broker = { getCandles } as unknown as IBroker;
  return new MarketEngine(broker, feed, journal);
}

describe('isThrottleMessage', () => {
  it('recognises how Angel One actually reports throttling', () => {
    expect(isThrottleMessage('Too many requests')).toBe(true);
    expect(isThrottleMessage('exceeding access rate')).toBe(true);
    expect(isThrottleMessage('Rate limit reached')).toBe(true);
  });

  it('does not swallow unrelated failures', () => {
    expect(isThrottleMessage('Invalid token')).toBe(false);
    expect(isThrottleMessage('AB1010: session expired')).toBe(false);
  });
});

describe('MarketEngine.getBaseCandle', () => {
  it('returns the 09:20 candle on a clean first call', async () => {
    const engine = makeEngine(async () => SERIES);
    await expect(engine.getBaseCandle('NFO', '111')).resolves.toMatchObject({ open: 100 });
  });

  it('retries when the request THROWS — the bug that lost a session', async () => {
    let calls = 0;
    const engine = makeEngine(async () => {
      calls++;
      if (calls === 1) throw new Error('getCandleData failed: Too many requests');
      return SERIES;
    });
    await expect(engine.getBaseCandle('NFO', '111')).resolves.toMatchObject({ open: 100 });
    expect(calls).toBe(2);
  }, 20000);

  it('retries when the candle has not been published yet', async () => {
    let calls = 0;
    const engine = makeEngine(async () => {
      calls++;
      return calls === 1 ? [candle('09:15', 90)] : SERIES;
    });
    await expect(engine.getBaseCandle('NFO', '111')).resolves.toMatchObject({ open: 100 });
    expect(calls).toBe(2);
  }, 20000);

  it('gives up after the configured attempts, reporting the last cause', async () => {
    let calls = 0;
    const engine = makeEngine(async () => {
      calls++;
      throw new Error('getCandleData failed: Too many requests');
    });
    await expect(engine.getBaseCandle('NFO', '111')).rejects.toThrow(/Too many requests/);
    expect(calls).toBe(BASE_CANDLE.FETCH_RETRIES);
  }, 30000);
});
