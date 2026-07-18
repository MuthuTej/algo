import { IST_TZ } from '../config/constants';

/**
 * IST time helpers. The server may run in any timezone (Render is UTC);
 * every market-facing decision goes through these.
 */

interface IstParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0=Sun .. 6=Sat
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Decompose a Date into IST wall-clock parts. */
export function istParts(date: Date = new Date()): IstParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24, // Intl can emit "24" for midnight
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAYS.indexOf(parts.weekday),
  };
}

/** YYYY-MM-DD in IST. */
export function istDateStr(date: Date = new Date()): string {
  const p = istParts(date);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** HH:mm:ss in IST. */
export function istTimeStr(date: Date = new Date()): string {
  const p = istParts(date);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}:${String(
    p.second,
  ).padStart(2, '0')}`;
}

/** "YYYY-MM-DD HH:mm" in IST — the format SmartAPI candle APIs expect. */
export function istCandleStamp(date: Date = new Date()): string {
  const p = istParts(date);
  return `${istDateStr(date)} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** Full ISO-ish timestamp in IST for journaling. */
export function istNowStr(date: Date = new Date()): string {
  return `${istDateStr(date)} ${istTimeStr(date)}`;
}

/** Monday-Friday in IST. */
export function isWeekday(date: Date = new Date()): boolean {
  const w = istParts(date).weekday;
  return w >= 1 && w <= 5;
}

/** Minutes since IST midnight — handy for windows like 09:15-15:30. */
export function istMinutesOfDay(date: Date = new Date()): number {
  const p = istParts(date);
  return p.hour * 60 + p.minute;
}

/** True during NSE market hours (09:15-15:30 IST, weekdays). */
export function isMarketHours(date: Date = new Date()): boolean {
  if (!isWeekday(date)) return false;
  const m = istMinutesOfDay(date);
  return m >= 9 * 60 + 15 && m <= 15 * 60 + 30;
}

/**
 * True when the trading session should be live (between 09:00 login and
 * 15:30 close) — used for crash-recovery on boot.
 */
export function isSessionWindow(date: Date = new Date()): boolean {
  if (!isWeekday(date)) return false;
  const m = istMinutesOfDay(date);
  return m >= 9 * 60 && m <= 15 * 60 + 30;
}

/** Parse instrument-master expiry (DDMMMYYYY, e.g. 23JUL2026) to a UTC date. */
export function parseExpiry(expiry: string): Date | null {
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(expiry.trim().toUpperCase());
  if (!m) return null;
  const months = [
    'JAN',
    'FEB',
    'MAR',
    'APR',
    'MAY',
    'JUN',
    'JUL',
    'AUG',
    'SEP',
    'OCT',
    'NOV',
    'DEC',
  ];
  const mon = months.indexOf(m[2]);
  if (mon < 0) return null;
  return new Date(Date.UTC(Number(m[3]), mon, Number(m[1])));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
