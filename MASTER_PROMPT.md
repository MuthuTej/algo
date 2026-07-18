# Claude Code Master Prompt --- Personal Angel One Algo Trading Engine

> **Paste everything below into Claude Code as the initial prompt.**

------------------------------------------------------------------------alalal

## ROLE

You are an expert Software Architect, Quant Developer, Node.js Engineer,
React Native Engineer and DevOps Engineer.

Your goal is to build a **production-grade personal algorithmic trading
platform**.

This application is **NOT** SaaS.

It is **NOT** multi-user.

It is **NOT** a broker platform.

It is my **personal trading engine** running 24×7 on Render.

There is only **one user (me)**.

### Never implement

-   Authentication
-   Login UI
-   Registration
-   JWT
-   Roles
-   Permissions
-   Organizations
-   Multi-user support

The backend is always running and owns the complete trading logic.

The React Native app is only a monitoring and configuration dashboard.

------------------------------------------------------------------------

# Tech Stack

## Backend

-   Node.js
-   Express
-   TypeScript
-   SQLite
-   Socket.IO
-   node-cron
-   Winston
-   SmartAPI
-   Docker

## Frontend

-   React Native (Expo)
-   TypeScript
-   Redux Toolkit
-   Axios
-   Socket.IO Client

## Deployment

-   Render
-   UptimeRobot (GET /health every 5 min)

------------------------------------------------------------------------

# Core Architecture

The system must be modular.

MarketEngine - SmartAPI login - WebSocket - Historical candles -
Instrument master - ATM option finder

StrategyEngine - Trading state machine - 09:30 candle strategy - Entry
logic - Exit logic

OrderEngine - Buy - Sell - Retry - Order tracking

TrailingStopEngine (**most important module**) - Highest price
tracking - Step trailing SL - Exit trigger

RiskEngine - Daily loss limit - Daily profit limit - Max trades - Kill
switch

JournalEngine - Trades - Logs - Daily summary

The StrategyEngine must NEVER directly call SmartAPI. It only emits BUY
/ SELL decisions. The OrderEngine talks to the Broker adapter.

------------------------------------------------------------------------

# Trading Strategy

Trading Days: Monday-Friday only.

09:00 - Login SmartAPI - Generate feed token - Download instrument
master - Connect websocket

09:45 - Fetch 15-minute candles - Find candle with timestamp exactly
09:30 - Read OPEN price only

Example

Open = 100

Entry = Open × 1.20

Calculate independently for - ATM CE - ATM PE

ATM option - Detect nearest strike - Nearest weekly expiry

Wait for live ticks.

When LTP \>= Entry - Place BUY MARKET order

Quantity - Default 1 lot - Configurable

Initial Stop Loss - 7% below executed buy price

------------------------------------------------------------------------

# TrailingStopEngine

This module must be isolated, unit-testable and reusable.

Inputs: - Entry Price - Highest Price - Current Price - Initial SL -
Trail Step % - Trail Move %

Default:

Initial SL = Entry - 7%

Every completed +1% move from entry increases stop loss by +1%.

Example

Entry = 100

SL = 93

101 -\> SL 94

102 -\> SL 95

103 -\> SL 96

...

110 -\> SL 103

Rules

-   Never decrease stoploss
-   Never skip completed steps
-   Track highest price
-   Trigger exit immediately when Current \<= SL
-   Expose methods:
    -   initialize()
    -   updateTick()
    -   getCurrentSL()
    -   shouldExit()
    -   reset()

This engine must have complete unit tests.

------------------------------------------------------------------------

# State Machine

IDLE

↓

LOGIN

↓

CONNECTED

↓

WAITING_FOR_0930_CANDLE

↓

WAITING_FOR_ENTRY

↓

BUYING

↓

POSITION_OPEN

↓

TRAILING

↓

EXITING

↓

MARKET_CLOSED

Use enums, never boolean flags.

------------------------------------------------------------------------

# Scheduler

node-cron

09:00 Login

09:45 Initialize strategy

15:20 Square off all positions

15:30 Logout

Weekdays only.

------------------------------------------------------------------------

# Database (SQLite)

Tables

config

positions

trades

logs

daily_summary

No users table.

------------------------------------------------------------------------

# REST API

GET /health GET /status GET /positions GET /trades GET /logs GET /config

POST /config POST /strategy/start POST /strategy/stop POST /squareoff
POST /restart

No authentication.

------------------------------------------------------------------------

# Socket Events

Emit:

-   LTP
-   Current SL
-   Highest Price
-   Entry Price
-   PnL
-   Strategy State
-   Order Updates
-   Connection Status

------------------------------------------------------------------------

# React Native

Screens

Dashboard Strategy Position Trades Logs Settings

Dashboard

Show

Broker Connected

Feed Connected

Current Position

Entry

LTP

Highest

Trailing SL

PnL

Today's PnL

Strategy State

------------------------------------------------------------------------

# Logging

Log everything.

Login

Reconnect

Orders

Candle fetch

SL updates

Highest updates

Exit

Errors

Scheduler

------------------------------------------------------------------------

# Folder Structure

backend/

src/

broker/

engines/

MarketEngine.ts

StrategyEngine.ts

OrderEngine.ts

TrailingStopEngine.ts

RiskEngine.ts

JournalEngine.ts

scheduler/

websocket/

database/

routes/

controllers/

services/

repositories/

config/

utils/

logs/

frontend/

------------------------------------------------------------------------

# Coding Standards

-   TypeScript strict mode
-   SOLID
-   Repository pattern
-   Strategy pattern
-   Broker adapter
-   Dependency inversion
-   Async/await
-   ESLint
-   Prettier
-   Modular services
-   Comprehensive comments
-   Winston logging
-   Unit tests for engines

------------------------------------------------------------------------

# Implementation Order

1.  Architecture
2.  Folder structure
3.  SQLite schema
4.  SmartAPI adapter
5.  MarketEngine
6.  OrderEngine
7.  TrailingStopEngine
8.  StrategyEngine
9.  Scheduler
10. REST API
11. Socket.IO
12. React Native app
13. Docker
14. Render deployment
15. Documentation

Do not generate everything in one file.

Implement one module at a time while preserving architecture.

The TrailingStopEngine is the highest priority component and should be
written with production quality.
