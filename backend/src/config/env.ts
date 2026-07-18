import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

/**
 * Process-level environment configuration.
 * Secrets live here (never in the SQLite config table); strategy tunables
 * live in the config table so they are editable from the app.
 */
export interface Env {
  port: number;
  dbPath: string;
  logDir: string;
  smartApi: {
    apiKey: string;
    clientCode: string;
    mpin: string;
    totpSecret: string;
  };
  /** Default for the paperTrading config key on first boot. */
  paperTradingDefault: boolean;
}

function str(name: string, fallback = ''): string {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

export const env: Env = {
  port: Number(str('PORT', '4000')),
  dbPath: path.resolve(str('DB_PATH', './data/trading.db')),
  logDir: path.resolve(str('LOG_DIR', './logs')),
  smartApi: {
    apiKey: str('SMARTAPI_API_KEY'),
    clientCode: str('SMARTAPI_CLIENT_CODE'),
    mpin: str('SMARTAPI_MPIN'),
    totpSecret: str('SMARTAPI_TOTP_SECRET'),
  },
  paperTradingDefault: str('PAPER_TRADING', 'true').toLowerCase() !== 'false',
};

/** True when all four SmartAPI credentials are present. */
export function hasBrokerCredentials(): boolean {
  const s = env.smartApi;
  return Boolean(s.apiKey && s.clientCode && s.mpin && s.totpSecret);
}
