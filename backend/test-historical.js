const axios = require('axios');
const { authenticator } = require('otplib');
const dotenv = require('dotenv');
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

  const totp = authenticator.generate(process.env.SMARTAPI_TOTP_SECRET);
  console.log('Logging in...');
  const res = await http.post('/rest/auth/angelbroking/user/v1/loginByPassword', {
    clientcode: process.env.SMARTAPI_CLIENT_CODE,
    password: process.env.SMARTAPI_MPIN,
    totp,
    state: 'algo-engine',
  });

  const jwt = res.data.data.jwtToken;
  console.log('Login OK, trying getCandleData...');

  try {
    const candleRes = await http.post('/rest/secure/angelbroking/historical/v1/getCandleData', {
      exchange: 'NSE',
      symboltoken: '3045',
      interval: 'FIFTEEN_MINUTE',
      fromdate: '2026-07-15 09:15',
      todate: '2026-07-15 09:30'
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
