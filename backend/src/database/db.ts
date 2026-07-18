import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env';

/**
 * SQLite bootstrap. better-sqlite3 is synchronous which suits a
 * single-process, single-user engine: no pooling and no async races.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS config (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS positions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  date          TEXT NOT NULL,
  symbol        TEXT NOT NULL,
  token         TEXT NOT NULL,
  option_type   TEXT NOT NULL,
  strike        REAL NOT NULL,
  expiry        TEXT NOT NULL,
  qty           INTEGER NOT NULL,
  entry_price   REAL NOT NULL,
  entry_time    TEXT NOT NULL,
  initial_sl    REAL NOT NULL,
  current_sl    REAL NOT NULL,
  highest_price REAL NOT NULL,
  exit_price    REAL,
  exit_time     TEXT,
  exit_reason   TEXT,
  pnl           REAL,
  status        TEXT NOT NULL DEFAULT 'OPEN'
);
CREATE INDEX IF NOT EXISTS idx_positions_date   ON positions(date);
CREATE INDEX IF NOT EXISTS idx_positions_status ON positions(status);

CREATE TABLE IF NOT EXISTS trades (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  position_id  INTEGER,
  date         TEXT NOT NULL,
  time         TEXT NOT NULL,
  symbol       TEXT NOT NULL,
  token        TEXT NOT NULL,
  side         TEXT NOT NULL,
  qty          INTEGER NOT NULL,
  price        REAL NOT NULL,
  order_id     TEXT,
  order_status TEXT,
  reason       TEXT,
  FOREIGN KEY (position_id) REFERENCES positions(id)
);
CREATE INDEX IF NOT EXISTS idx_trades_date ON trades(date);

CREATE TABLE IF NOT EXISTS logs (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      TEXT NOT NULL,
  level   TEXT NOT NULL,
  module  TEXT,
  message TEXT NOT NULL,
  meta    TEXT
);
CREATE INDEX IF NOT EXISTS idx_logs_ts ON logs(ts);

CREATE TABLE IF NOT EXISTS daily_summary (
  date         TEXT PRIMARY KEY,
  trades_count INTEGER NOT NULL DEFAULT 0,
  gross_pnl    REAL NOT NULL DEFAULT 0,
  wins         INTEGER NOT NULL DEFAULT 0,
  losses       INTEGER NOT NULL DEFAULT 0,
  notes        TEXT
);
`;

let db: Database.Database | null = null;

/** Open (and create/migrate) the database. Idempotent. */
export function getDb(): Database.Database {
  if (db) return db;
  const dir = path.dirname(env.dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  db = new Database(env.dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.exec(SCHEMA);
  return db;
}

/** Close the handle (used by tests and graceful shutdown). */
export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}
