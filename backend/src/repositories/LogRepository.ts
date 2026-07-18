import { getDb } from '../database/db';

export interface LogRow {
  id: number;
  ts: string;
  level: string;
  module: string | null;
  message: string;
  meta: string | null;
}

/** Persistence for app-visible logs (mirrored from Winston by JournalEngine). */
export class LogRepository {
  public insert(
    ts: string,
    level: string,
    module: string | null,
    message: string,
    meta?: unknown,
  ): void {
    getDb()
      .prepare(`INSERT INTO logs (ts, level, module, message, meta) VALUES (?, ?, ?, ?, ?)`)
      .run(ts, level, module, message, meta === undefined ? null : JSON.stringify(meta));
  }

  public getRecent(limit = 200, level?: string): LogRow[] {
    if (level) {
      return getDb()
        .prepare(`SELECT * FROM logs WHERE level = ? ORDER BY id DESC LIMIT ?`)
        .all(level, limit) as LogRow[];
    }
    return getDb().prepare(`SELECT * FROM logs ORDER BY id DESC LIMIT ?`).all(limit) as LogRow[];
  }

  /** Trim old rows so the table cannot grow unbounded on a small disk. */
  public prune(keep = 20000): void {
    getDb()
      .prepare(`DELETE FROM logs WHERE id < (SELECT COALESCE(MAX(id), 0) FROM logs) - ?`)
      .run(keep);
  }
}
