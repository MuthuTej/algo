import { getDb } from '../database/db';
import { DailySummaryRecord } from '../types';

/** Aggregated per-day results. */
export class DailySummaryRepository {
  /** Recompute the summary for a date from its closed positions. */
  public recompute(date: string): DailySummaryRecord {
    const db = getDb();
    const agg = db
      .prepare(
        `SELECT COUNT(*) AS trades_count,
                COALESCE(SUM(pnl), 0) AS gross_pnl,
                COALESCE(SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END), 0) AS wins,
                COALESCE(SUM(CASE WHEN pnl <= 0 THEN 1 ELSE 0 END), 0) AS losses
         FROM positions WHERE date = ? AND status = 'CLOSED'`,
      )
      .get(date) as { trades_count: number; gross_pnl: number; wins: number; losses: number };

    db.prepare(
      `INSERT INTO daily_summary (date, trades_count, gross_pnl, wins, losses)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET
         trades_count = excluded.trades_count,
         gross_pnl    = excluded.gross_pnl,
         wins         = excluded.wins,
         losses       = excluded.losses`,
    ).run(date, agg.trades_count, agg.gross_pnl, agg.wins, agg.losses);

    return this.get(date)!;
  }

  public get(date: string): DailySummaryRecord | undefined {
    return getDb().prepare(`SELECT * FROM daily_summary WHERE date = ?`).get(date) as
      DailySummaryRecord | undefined;
  }

  public getRecent(limit = 30): DailySummaryRecord[] {
    return getDb()
      .prepare(`SELECT * FROM daily_summary ORDER BY date DESC LIMIT ?`)
      .all(limit) as DailySummaryRecord[];
  }
}
