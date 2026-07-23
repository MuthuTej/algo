const axios = require('axios');
const { authenticator } = require('otplib');
const dotenv = require('dotenv');
const fs = require('fs');
dotenv.config({ path: '/Users/muthuraj/Desktop/algo/backend/.env' });

async function run() {
  const http = axios.create({
    baseURL: 'https://apiconnect.angelone.in',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-UserType': 'USER',
      'X-SourceID': 'WEB',
      'X-ClientLocalIP': '127.0.0.1',
      'X-ClientPublicIP': '106.0.0.1',
      'X-MACAddress': '00:00:00:00:00:00',
      'X-PrivateKey': process.env.SMARTAPI_API_KEY,
    },
  });

  const instrumentsStr = fs.readFileSync('/Users/muthuraj/Desktop/algo/backend/data/instruments.json', 'utf8');
  const instruments = JSON.parse(instrumentsStr);
  const ce = instruments.find(i => i.symbol === 'NIFTY21JUL2624150CE');
  
  if (!ce) {
    console.log('CE not found in master!');
    return;
  }
  console.log('Found CE token:', ce.token, ce.exch_seg);

  const totp = authenticator.generate(process.env.SMARTAPI_TOTP_SECRET);
  console.log('Logging in...');
  const res = await http.post('/rest/auth/angelbroking/user/v1/loginByPassword', {
    clientcode: process.env.SMARTAPI_CLIENT_CODE,
    password: process.env.SMARTAPI_MPIN,
    totp,
    state: 'algo-engine',
  });

  const jwt = res.data.data.jwtToken;
  console.log('Login OK, trying getCandleData for NFO...');

  try {
    const candleRes = await http.post('/rest/secure/angelbroking/historical/v1/getCandleData', {
      exchange: ce.exch_seg,
      symboltoken: ce.token,
      interval: 'FIFTEEN_MINUTE',
      fromdate: '2026-07-20 09:15',
      todate: '2026-07-20 09:30'
    }, {
      headers: { Authorization: `Bearer ${jwt}` }
    });
    console.log('Success:', candleRes.data);
  } catch (err) {
    if (err.response) {
      console.log('Failed with status:', err.response.status);
      console.log('Response body:', err.response.data);
    } else {
      console.log('Failed:', err.message);
    }
  }
}

run().catch(console.error);
