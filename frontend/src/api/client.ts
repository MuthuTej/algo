import axios from 'axios';
import { API_BASE_URL } from '../config';
import {
  DailySummary,
  LogRow,
  PositionRecord,
  StatusSnapshot,
  StrategyConfig,
  TradeRecord,
} from '../types';

/** Typed REST client for the backend (no auth — personal service). */
const http = axios.create({ baseURL: API_BASE_URL, timeout: 10000 });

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
