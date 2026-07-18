import { getDb } from '../database/db';
import { ExitReason, OptionType, PositionRecord } from '../types';

/** CRUD for the positions table. */
export class PositionRepository {
  public create(input: {
    date: string;
    symbol: string;
    token: string;
    optionType: OptionType;
    strike: number;
    expiry: string;
    qty: number;
    entryPrice: number;
    entryTime: string;
    initialSl: number;
  }): PositionRecord {
    const db = getDb();
    const res = db
      .prepare(
        `INSERT INTO positions
           (date, symbol, token, option_type, strike, expiry, qty,
            entry_price, entry_time, initial_sl, current_sl, highest_price, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
      )
      .run(
        input.date,
        input.symbol,
        input.token,
        input.optionType,
        input.strike,
        input.expiry,
        input.qty,
        input.entryPrice,
        input.entryTime,
        input.initialSl,
        input.initialSl,
        input.entryPrice,
      );
    return this.getById(Number(res.lastInsertRowid))!;
  }

  /** Persist trailing progress so a crash/restart can resume the stop. */
  public updateTrailing(id: number, currentSl: number, highest: number): void {
    getDb()
      .prepare(`UPDATE positions SET current_sl = ?, highest_price = ? WHERE id = ?`)
      .run(currentSl, highest, id);
  }

  public close(input: {
    id: number;
    exitPrice: number;
    exitTime: string;
    exitReason: ExitReason;
    pnl: number;
  }): void {
    getDb()
      .prepare(
        `UPDATE positions
           SET exit_price = ?, exit_time = ?, exit_reason = ?, pnl = ?, status = 'CLOSED'
         WHERE id = ?`,
      )
      .run(input.exitPrice, input.exitTime, input.exitReason, input.pnl, input.id);
  }

  public getById(id: number): PositionRecord | undefined {
    return getDb().prepare(`SELECT * FROM positions WHERE id = ?`).get(id) as
      PositionRecord | undefined;
  }

  public getOpen(): PositionRecord[] {
    return getDb()
      .prepare(`SELECT * FROM positions WHERE status = 'OPEN' ORDER BY id DESC`)
      .all() as PositionRecord[];
  }

  public getByDate(date: string): PositionRecord[] {
    return getDb()
      .prepare(`SELECT * FROM positions WHERE date = ? ORDER BY id DESC`)
      .all(date) as PositionRecord[];
  }

  public getRecent(limit = 50): PositionRecord[] {
    return getDb()
      .prepare(`SELECT * FROM positions ORDER BY id DESC LIMIT ?`)
      .all(limit) as PositionRecord[];
  }
}
