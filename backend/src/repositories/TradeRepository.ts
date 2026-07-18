import { getDb } from '../database/db';
import { OrderSide, TradeRecord } from '../types';

/** CRUD for the trades (fills) table. */
export class TradeRepository {
  public create(input: {
    positionId: number | null;
    date: string;
    time: string;
    symbol: string;
    token: string;
    side: OrderSide;
    qty: number;
    price: number;
    orderId: string | null;
    orderStatus: string | null;
    reason: string | null;
  }): TradeRecord {
    const db = getDb();
    const res = db
      .prepare(
        `INSERT INTO trades
           (position_id, date, time, symbol, token, side, qty, price, order_id, order_status, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.positionId,
        input.date,
        input.time,
        input.symbol,
        input.token,
        input.side,
        input.qty,
        input.price,
        input.orderId,
        input.orderStatus,
        input.reason,
      );
    return db.prepare(`SELECT * FROM trades WHERE id = ?`).get(res.lastInsertRowid) as TradeRecord;
  }

  public getByDate(date: string): TradeRecord[] {
    return getDb()
      .prepare(`SELECT * FROM trades WHERE date = ? ORDER BY id DESC`)
      .all(date) as TradeRecord[];
  }

  public getRecent(limit = 100): TradeRecord[] {
    return getDb()
      .prepare(`SELECT * FROM trades ORDER BY id DESC LIMIT ?`)
      .all(limit) as TradeRecord[];
  }

  public countByDate(date: string): number {
    const row = getDb()
      .prepare(`SELECT COUNT(*) AS c FROM trades WHERE date = ? AND side = 'BUY'`)
      .get(date) as { c: number };
    return row.c;
  }
}
