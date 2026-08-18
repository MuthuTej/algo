# Architecture

Single-process Node.js engine + thin mobile dashboard. One user, no auth.

```
┌────────────────────────────── backend (Render, 24×7) ─────────────────────────────┐
│                                                                                   │
│  node-cron (IST)      TradingOrchestrator (composition root)                      │
│  09:00 ─ login ─────►  ┌──────────────┐   ticks   ┌────────────────┐              │
│  09:21 ─ init ──────►  │ MarketEngine │ ────────► │ StrategyEngine │              │
│  15:20 ─ squareoff ─►  └──────┬───────┘           └───┬───────┬────┘              │
│  15:30 ─ close ─────►        │                     buySignal  exitSignal          │
│                              │                        │       │                   │
│        SmartApiClient ◄──────┘        RiskEngine ◄────┤       │                   │
│        SmartApiFeed (WS 2.0)          (gate)          ▼       ▼                   │
│              │                                   ┌─────────────┐                  │
│        Angel One SmartAPI  ◄─────────────────────│ OrderEngine │                  │
│                                                  └──────┬──────┘                  │
│                                                         ▼                        │
│   SQLite (WAL): config·positions·trades·logs·daily_summary  ◄── JournalEngine     │
│                                                                                   │
│   Express REST + Socket.IO ──────────────────────────────────────────────────────►│
└───────────────────────────────────────────────────────────────────────────────────┘
                                                  │
                                     React Native (Expo) dashboard
```

## Module responsibilities

### broker/ — the only SmartAPI-aware code
- **IBroker** — contract used by every engine (dependency inversion). Tests
  and future brokers plug in here.
- **SmartApiClient** — REST: `loginByPassword` (MPIN + TOTP via otplib),
  `getCandleData`, `getLtpData`, `placeOrder`, `getOrderBook`, `logout`.
- **SmartApiFeed** — WebSocket 2.0 (`smartapisocket.angelone.in/smart-stream`):
  auth headers, LTP-mode subscribe, 51-byte little-endian binary decode,
  25 s `ping` heartbeat, exponential-backoff reconnect **with automatic
  resubscription**.
- **InstrumentMaster** — downloads the ~100k-row scrip master once per
  trading day (disk-cached beside the DB). `findAtmOptions()` is a pure
  function: nearest weekly expiry ≥ today → strike closest to spot → CE+PE.

### engines/
- **MarketEngine** — owns session + feed lifecycle, tick cache
  (token → last LTP), ATM resolution, and the 09:20 1-minute base candle
  fetch (retried while the broker has not published the minute yet).
- **StrategyEngine** — the state machine (enums only). Consumes ticks:
  - `WAITING_FOR_ENTRY`: LTP ≥ entry level → risk gate → `buySignal`
  - `TRAILING`: feeds TrailingStopEngine → `exitSignal` on SL touch
  It **never** references the broker. Fill/fail callbacks come from the
  orchestrator (`onBuyFilled`, `onBuyFailed`, `onExitFilled`,
  `restorePosition`).
- **TrailingStopEngine** — isolated & dependency-free.
  `SL = entry·(1−3%) + steps·1%·entry`, `steps = ⌊gain%/1%⌋` off the
  **highest** price. Monotonic (never down), gap-safe (never skips),
  float-tolerant. `initialize / updateTick / getCurrentSL / shouldExit /
  reset` + `restore()` for crash recovery. 27 dedicated unit tests.
- **OrderEngine** — MARKET orders only. Placement retry (3×, backoff,
  never double-places once an order id exists), fill confirmation by order
  book polling, rejection surfacing. **Paper mode** fills instantly at the
  cached live LTP with a `PAPER-*` order id — the rest of the pipeline
  (journal, position, trailing) behaves identically to live mode.
- **RiskEngine** — pure functions over `{realizedPnl, unrealizedPnl,
  tradesToday, positionOpen}`: entry gate + continuous limit check
  (loss limit / profit target / kill switch).
- **JournalEngine** — single write path to SQLite + Winston + live `log`
  events; daily summary recompute; log pruning.

### services/TradingOrchestrator
Builds everything, wires events, owns the day's routines
(`loginRoutine`, `strategyInitRoutine`, `squareOffAll`,
`marketCloseRoutine`, `recoverOnBoot`, `softRestart`), enforces risk on
every tick, persists trailing progress, and emits `status/tick/order/log`
to Socket.IO. Exit orders retry up to 5× and orphaned DB positions are
swept at square-off.

## Crash / restart recovery
`recoverOnBoot()` runs at process start (and via `POST /restart`):
inside the 09:00–15:30 IST window it re-logs-in, reconnects the feed, and
if an OPEN position exists in SQLite it re-subscribes the token and
`TrailingStopEngine.restore()`s from the persisted highest price — the SL
resumes exactly where it was. After 09:21 with no position it re-runs
strategy init (the 09:20 candle is historical data, so a late boot still
arms correct entry levels).

## Timezone strategy
The server can run in any TZ (Render = UTC). Every market decision goes
through `utils/time.ts` which formats via `Intl` in `Asia/Kolkata`; cron
jobs pass `timezone: 'Asia/Kolkata'`. Weekend/holiday behaviour: cron only
fires Mon–Fri; on NSE holidays login succeeds but no 09:20 candle exists,
so the day aborts safely.

## Data model (SQLite, WAL)
- `config` — key/value JSON (strategy tunables; secrets stay in env).
  Value migrations are versioned in `PRAGMA user_version`, so a strategy
  change reaches deployments whose DB already holds the old defaults.
- `positions` — one row per position incl. `current_sl`/`highest_price`
  (updated while trailing → crash-safe), exit price/reason/pnl
- `trades` — every fill with order id/status
- `logs` — journal mirror of Winston (pruned to ~20k rows)
- `daily_summary` — per-day aggregates recomputed from closed positions

## Testing
`npm test` → 53 tests: TrailingStopEngine (spec ladder, gaps, pullbacks,
float noise, restore), RiskEngine (all gates/limits), StrategyEngine
(lifecycle, entry/exit, dual-leg, square-off, restore) — engines are pure
or dependency-injected, so no broker/DB mocking is needed.
