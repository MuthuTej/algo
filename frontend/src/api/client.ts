import axios from 'axios';
import { getBaseUrl, subscribeBaseUrl } from './baseUrl';
import {
  DailySummary,
  LogRow,
  PositionRecord,
  StatusSnapshot,
  StrategyConfig,
  TradeRecord,
} from '../types';

/** Typed REST client for the backend (no auth — personal service). */
const http = axios.create({ baseURL: getBaseUrl(), timeout: 10000 });

// The base URL is a runtime setting, so follow it instead of baking it in.
subscribeBaseUrl((url) => {
  http.defaults.baseURL = url;
});

// Fail loudly rather than firing a relative request nobody can debug.
http.interceptors.request.use((cfg) => {
  if (!cfg.baseURL) {
    throw new Error('No backend URL configured — set it in Settings → Backend');
  }
  return cfg;
});

/**
 * Probe a candidate backend before committing to it. Uses a one-off request
 * so a bad URL never touches the shared client.
 */
export async function pingBackend(
  baseURL: string,
  timeoutMs = 8000,
): Promise<{ ok: boolean; state: string; uptimeSec: number }> {
  const res = await axios.get(`${baseURL}/health`, { timeout: timeoutMs });
  return res.data;
}

export const api = {
  getStatus: async (): Promise<StatusSnapshot> => (await http.get('/status')).data,

  getPositions: async (): Promise<{
    open: PositionRecord[];
    today: PositionRecord[];
    recent: PositionRecord[];
    summary: DailySummary;
    recentSummaries: DailySummary[];
  }> => (await http.get('/positions')).data,

  getTrades: async (limit = 100): Promise<{ trades: TradeRecord[] }> =>
    (await http.get('/trades', { params: { limit } })).data,

  getLogs: async (limit = 200): Promise<{ logs: LogRow[] }> =>
    (await http.get('/logs', { params: { limit } })).data,

  getConfig: async (): Promise<StrategyConfig> => (await http.get('/config')).data,

  updateConfig: async (patch: Partial<StrategyConfig>): Promise<StrategyConfig> =>
    (await http.post('/config', patch)).data,

  testLogin: async (): Promise<{ ok: boolean; message: string }> =>
    (await http.post('/test-login')).data,

  startStrategy: async (): Promise<void> => void (await http.post('/strategy/start')),
  stopStrategy: async (): Promise<void> => void (await http.post('/strategy/stop')),
  squareOff: async (): Promise<void> => void (await http.post('/squareoff')),
  restart: async (): Promise<void> => void (await http.post('/restart')),
};
