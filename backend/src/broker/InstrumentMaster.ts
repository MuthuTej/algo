import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { SMARTAPI } from '../config/constants';
import { env } from '../config/env';
import { moduleLogger } from '../utils/logger';
import { istDateStr, parseExpiry } from '../utils/time';
import { Instrument } from '../types';

const log = moduleLogger('InstrumentMaster');

interface RawInstrument {
  token: string;
  symbol: string;
  name: string;
  expiry: string;
  strike: string;
  lotsize: string;
  instrumenttype: string;
  exch_seg: string;
  tick_size: string;
}

/**
 * Downloads and caches the Angel One instrument master (~100k rows).
 * Cached to disk once per trading day next to the DB file.
 */
export class InstrumentMasterStore {
  private cache: Instrument[] | null = null;
  private cacheDate: string | null = null;

  public async load(): Promise<Instrument[]> {
    const today = istDateStr();
    if (this.cache && this.cacheDate === today) return this.cache;

    const cacheFile = this.cacheFilePath();
    // Reuse the on-disk copy if it was downloaded today (survives restarts).
    if (fs.existsSync(cacheFile)) {
      try {
        const stat = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as {
          date: string;
          instruments: Instrument[];
        };
        if (stat.date === today && Array.isArray(stat.instruments) && stat.instruments.length > 0) {
          this.cache = stat.instruments;
          this.cacheDate = today;
          log.info('Instrument master loaded from disk cache', { count: this.cache.length });
          return this.cache;
        }
      } catch {
        // fall through to a fresh download
      }
    }

    log.info('Downloading instrument master…');
    const res = await axios.get<RawInstrument[]>(SMARTAPI.INSTRUMENT_MASTER_URL, {
      timeout: 120000,
      responseType: 'json',
    });
    const rows = res.data;
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('Instrument master download returned no rows');
    }
    this.cache = rows.map((r) => ({
      token: String(r.token),
      symbol: String(r.symbol),
      name: String(r.name),
      expiry: String(r.expiry ?? ''),
      // Master file stores strike in paise*100 (e.g. 2495000.000000 => 24950)
      strike: Number(r.strike) / 100,
      lotsize: Number(r.lotsize) || 0,
      instrumenttype: String(r.instrumenttype ?? ''),
      exch_seg: String(r.exch_seg ?? ''),
      tick_size: Number(r.tick_size) / 100 || 0.05,
    }));
    this.cacheDate = today;
    log.info('Instrument master downloaded', { count: this.cache.length });

    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify({ date: today, instruments: this.cache }));
    } catch (err) {
      log.warn('Could not persist instrument master cache', { error: (err as Error).message });
    }
    return this.cache;
  }

  private cacheFilePath(): string {
    return path.join(path.dirname(env.dbPath), 'instrument-master.json');
  }
}

/**
 * Find weekly index option instruments for the given underlying:
 * nearest expiry >= today, then CE+PE rows at the strike closest to spot.
 * Pure function — unit-testable without any I/O.
 */
export function findAtmOptions(
  instruments: Instrument[],
  underlying: string,
  spot: number,
): { ce: Instrument; pe: Instrument; strike: number; expiry: string } {
  const options = instruments.filter(
    (i) =>
      i.name === underlying &&
      i.exch_seg === 'NFO' &&
      i.instrumenttype === 'OPTIDX' &&
      i.expiry !== '',
  );
  if (options.length === 0) {
    throw new Error(`No OPTIDX instruments found for underlying ${underlying}`);
  }

  // Nearest future (or today's) expiry
  const todayIst = istDateStr();
  const todayUtc = new Date(`${todayIst}T00:00:00Z`).getTime();
  let bestExpiry: { expiry: string; time: number } | null = null;
  const seen = new Set<string>();
  for (const opt of options) {
    if (seen.has(opt.expiry)) continue;
    seen.add(opt.expiry);
    const d = parseExpiry(opt.expiry);
    if (!d) continue;
    const t = d.getTime();
    if (t < todayUtc) continue;
    if (!bestExpiry || t < bestExpiry.time) bestExpiry = { expiry: opt.expiry, time: t };
  }
  if (!bestExpiry) throw new Error(`No future expiry found for ${underlying}`);
  const chosenExpiry = bestExpiry.expiry;

  const chain = options.filter((o) => o.expiry === chosenExpiry);

  // Strike closest to spot among actually listed strikes
  let bestStrike = chain[0].strike;
  let bestDiff = Math.abs(chain[0].strike - spot);
  for (const o of chain) {
    const diff = Math.abs(o.strike - spot);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestStrike = o.strike;
    }
  }

  const ce = chain.find((o) => o.strike === bestStrike && o.symbol.endsWith('CE'));
  const pe = chain.find((o) => o.strike === bestStrike && o.symbol.endsWith('PE'));
  if (!ce || !pe) {
    throw new Error(
      `Could not find CE/PE pair for ${underlying} strike ${bestStrike} expiry ${chosenExpiry}`,
    );
  }
  return { ce, pe, strike: bestStrike, expiry: chosenExpiry };
}
