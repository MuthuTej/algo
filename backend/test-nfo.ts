import { SmartApiClient } from './src/broker/SmartApiClient';
import { MarketEngine } from './src/engines/MarketEngine';
import { JournalEngine } from './src/engines/JournalEngine';
import { SmartApiFeed } from './src/broker/SmartApiFeed';
import { DEFAULT_CONFIG } from './src/config/constants';
import * as fs from 'fs';

async function run() {
  const broker = new SmartApiClient();

  await broker.login();

  const instrumentsStr = fs.readFileSync('/Users/muthuraj/Desktop/algo/backend/data/instruments.json', 'utf8');
  const instruments = JSON.parse(instrumentsStr);
  const ce = instruments.find((i: any) => i.symbol === 'NIFTY21JUL2624150CE');

  console.log(`Trying to get 09:30 candle for ${ce.symbol} (${ce.exch_seg}, token: ${ce.token})...`);
  
  try {
    const candle = await broker.getCandles({
      exchange: ce.exch_seg,
      symboltoken: ce.token,
      interval: 'FIFTEEN_MINUTE',
      fromdate: '2026-07-20 09:15',
      todate: '2026-07-20 09:45'
    });
    console.log('Success:', candle);
  } catch (err: any) {
    console.error('Failed:', err.message);
  }

  await broker.logout();
}

run().catch(console.error);
