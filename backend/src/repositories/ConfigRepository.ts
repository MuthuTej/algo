import { getDb } from '../database/db';
import { DEFAULT_CONFIG } from '../config/constants';
import { env } from '../config/env';
import { StrategyConfig } from '../types';

/**
 * Key/value config persistence. Values are JSON-encoded so numbers and
 * booleans round-trip with their types intact.
 */
export class ConfigRepository {
  /** Seed defaults for any missing keys (first boot / new keys after upgrade). */
  public seedDefaults(): void {
    const db = getDb();
    const insert = db.prepare(
      `INSERT OR IGNORE INTO config (key, value, updated_at) VALUES (?, ?, datetime('now'))`,
    );
    const defaults: StrategyConfig = {
      ...DEFAULT_CONFIG,
      paperTrading: env.paperTradingDefault,
    };
    const tx = db.transaction(() => {
      for (const [key, value] of Object.entries(defaults)) {
        insert.run(key, JSON.stringify(value));
      }
    });
    tx();
  }

  /** Read the full strategy config, falling back to defaults per key. */
  public getConfig(): StrategyConfig {
    const db = getDb();
    const rows = db.prepare(`SELECT key, value FROM config`).all() as Array<{
      key: string;
      value: string;
    }>;
    const map: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        map[row.key] = JSON.parse(row.value);
      } catch {
        map[row.key] = row.value;
      }
    }
    return { ...DEFAULT_CONFIG, ...map } as StrategyConfig;
  }

  /**
   * Update a subset of config keys. Unknown keys are rejected so typos
   * from the app cannot silently pollute the table.
   */
  public updateConfig(patch: Partial<StrategyConfig>): StrategyConfig {
    const db = getDb();
    const validKeys = new Set(Object.keys(DEFAULT_CONFIG));
    const upsert = db.prepare(
      `INSERT INTO config (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    const tx = db.transaction(() => {
      for (const [key, value] of Object.entries(patch)) {
        if (!validKeys.has(key)) {
          throw new Error(`Unknown config key: ${key}`);
        }
        upsert.run(key, JSON.stringify(value));
      }
    });
    tx();
    return this.getConfig();
  }
}
