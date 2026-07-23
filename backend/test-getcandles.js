const { SmartApiClient } = require('./dist/broker/SmartApiClient');
const dotenv = require('dotenv');
dotenv.config({ path: '/Users/muthuraj/Desktop/algo/backend/.env' });

async function run() {
  const client = new SmartApiClient();
  await client.login();
  try {
    await client.getCandles({
      exchange: 'NSE',
      symboltoken: '3045',
      interval: 'FIFTEEN_MINUTE',
      fromdate: '2026-07-15 09:15',
      todate: '2026-07-15 09:30'
    });
  } catch (err) {
    console.log("CAUGHT ERROR:", err.message);
    console.log("IS AXIOS ERROR?", err.isAxiosError);
    console.log("RESPONSE DEFINED?", !!err.response);
  }
}
run().catch(console.error);
