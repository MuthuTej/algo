# Personal Angel One Algo Trading Engine

A **single-user, 24×7 personal algorithmic trading platform** for Angel One
(SmartAPI). The Node.js backend owns all trading logic and runs continuously
on Render; the React Native (Expo) app is a monitoring & configuration
dashboard only.

> ⚠️ **This trades real money when `paperTrading` is off.** It ships with
> `PAPER_TRADING=true` (simulated fills) — verify behaviour for a few sessions
> before going live. Nothing here is investment advice; you are responsible
> for your own account, risk and compliance.

---

## What it does (the strategy)

Weekdays only, all times IST:

| Time | Action |
|------|--------|
| 09:00 | SmartAPI login (MPIN + TOTP), download instrument master, connect WebSocket feed |
| 09:21 | Fetch **1-min** candles for ATM CE & PE of the nearest weekly expiry, read the **09:20 candle OPEN** as the base price |
| ticks | Entry level = `base × 1.25` (**+25%**) per leg. First leg whose LTP crosses its level is bought (MARKET, default 1 lot) |
| live  | Initial SL = **3% below the executed buy price**; every completed **+1%** move of entry raises SL by **+1%** (never down, never skipping steps) |
| exit  | The moment LTP ≤ SL → SELL MARKET |
| 15:20 | Square off everything |
| 15:30 | Logout, daily summary |

Risk guards on every entry and tick: daily max loss, daily profit target,
max trades/day, kill switch.

## Architecture

```
backend/src
├── broker/            SmartAPI adapter (the ONLY code that talks to Angel One)
│   ├── IBroker.ts             broker contract (dependency inversion)
│   ├── SmartApiClient.ts      REST: login/candles/LTP/orders/order book
│   ├── SmartApiFeed.ts        WebSocket 2.0 feed: binary ticks, heartbeat, auto-reconnect
│   └── InstrumentMaster.ts    daily-cached instrument master + ATM finder
├── engines/
│   ├── MarketEngine.ts        session + market data + tick cache
│   ├── StrategyEngine.ts      the state machine — emits BUY/SELL decisions only
│   ├── OrderEngine.ts         order lifecycle: retry, fill confirmation, paper mode
│   ├── TrailingStopEngine.ts  ★ isolated, fully unit-tested trailing SL
│   ├── RiskEngine.ts          pure daily-limit / kill-switch decisions
│   └── JournalEngine.ts       trades, positions, logs, daily summary
├── services/TradingOrchestrator.ts   composition root wiring everything
├── scheduler/         node-cron (IST, weekdays)
├── websocket/         Socket.IO push to the app
├── routes/ controllers/ repositories/ database/ config/ utils/
frontend/              Expo app: Dashboard · Strategy · Position · Trades · Logs · Settings
```

State machine: `IDLE → LOGIN → CONNECTED → WAITING_FOR_BASE_CANDLE →
WAITING_FOR_ENTRY → BUYING → POSITION_OPEN → TRAILING → EXITING →
MARKET_CLOSED` (enums, never boolean flags).

Design rules enforced in code:
- **StrategyEngine never calls SmartAPI** — it emits signals; the
  orchestrator routes them through RiskEngine to OrderEngine.
- Crash-safe: trailing SL + highest price are persisted per tick-step; on
  reboot mid-session the engine re-logs-in and resumes the position.
- SQLite (WAL) via better-sqlite3: `config`, `positions`, `trades`, `logs`,
  `daily_summary`. No users table, no auth — personal service.

## Backend — run locally

```bash
cd backend
npm install
cp .env.example .env        # fill in your SmartAPI credentials
npm run dev                 # ts watch mode
npm test                    # 57 unit tests (TrailingStop/Risk/Strategy engines + params)
npm run build && npm start  # production build
```

`.env` keys:

| Key | Meaning |
|-----|---------|
| `SMARTAPI_API_KEY` | API key from smartapi.angelone.in |
| `SMARTAPI_CLIENT_CODE` | your Angel One client code |
| `SMARTAPI_MPIN` | your MPIN (SmartAPI login password) |
| `SMARTAPI_TOTP_SECRET` | base32 secret from smartapi.angelone.in/enable-totp |
| `PAPER_TRADING` | `true` (default) = simulated fills |
| `PORT` / `DB_PATH` / `LOG_DIR` | server basics |

### REST API (no auth)

```
GET  /health            liveness (UptimeRobot pings this every 5 min)
GET  /status            full snapshot: state, connections, position, legs, PnL
GET  /positions         open/today/recent + daily summaries
GET  /trades?limit=     fills
GET  /logs?limit=&level= journal
GET  /config            strategy config
POST /config            patch config (validated)
POST /strategy/start    enable + bring the session up now
POST /strategy/stop     no new entries (open position keeps trailing)
POST /squareoff         exit at market now
POST /restart           soft restart + session recovery
```

### Socket.IO events (server → app)

`status` (full snapshot, throttled), `tick` `{token, ltp}`, `order`
(lifecycle updates), `log` (journal lines).

## Frontend — run

```bash
cd frontend
npm install
npx expo start          # scan the QR with Expo Go
```

The backend URL is **not** baked into the bundle. It is stored on the device
and edited in **Settings → Backend** (TEST & SAVE probes `/health` first), so
moving the engine never needs an app rebuild. `src/config.ts` only holds the
first-run default.

Screens: **Dashboard** (connections, state, position, entry/LTP/highest/SL,
PnL, today's PnL) · **Strategy** (state machine + start/stop/squareoff/
restart) · **Position** (live + history) · **Trades** · **Logs** (live
stream) · **Settings** (all strategy parameters, paper/live toggle with
confirmation, kill switch).

## Deploy on Render

1. Push this repo to GitHub.
2. Render → *New → Blueprint* → pick the repo. `render.yaml` provisions a
   Docker web service (Singapore) with a 1 GB disk mounted at `/data`.
3. Set the four `SMARTAPI_*` secrets in the Render dashboard.
4. Add an [UptimeRobot](https://uptimerobot.com) HTTP monitor on
   `https://<your-app>.onrender.com/health` every 5 minutes.
5. Keep `PAPER_TRADING=true` until you trust it; then flip it (or use the
   Settings screen toggle).

> The engine must run on an always-on paid instance; the scheduler and the
> WebSocket feed cannot do their jobs while a free instance sleeps.

## Docker (local)

```bash
cd backend
docker build -t algo-engine .
docker run -p 4000:4000 --env-file .env -v algo-data:/data \
  -e DB_PATH=/data/trading.db -e LOG_DIR=/data/logs algo-engine
```

## Safety model

- `paperTrading` **on by default**; going live requires an explicit toggle
  (the app double-confirms).
- Kill switch: blocks entries and squares off immediately (API, app toggle).
- Daily loss/profit limits and max-trades checked before entry **and** on
  every tick while a position is open.
- Exit orders retry aggressively; an unconfirmed exit is logged as
  `MANUAL INTERVENTION REQUIRED` — check your broker terminal.
- The 15:20 square-off also sweeps DB-orphaned positions (crash safety).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module-by-module detail
and [docs/DEPLOY-EC2.md](docs/DEPLOY-EC2.md) for the EC2 deployment runbook.
