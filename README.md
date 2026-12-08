# CHALO — Shared Shuttle & Street-Guided Transit (Demo Edition)

> **Branch Edition (`demo`):** This branch comes pre-seeded with **4 sample Ahmedabad shuttle corridors**, animated simulated shuttles, demo driver cards, and the Driver `Drive Sim` toggle so anyone can explore every Passenger, Driver, Turn-by-Turn, Vyara AI, and `/admin` screen locally right away.
> For the **Clean Real-Data Production Edition** (zero dummy corridors, zero fake vehicles/drivers, real GPS & `/admin`-published corridors only), switch to **`main`** (`git checkout main`).

CHALO digitizes informal shared fixed-route shuttles / auto-rickshaws in Ahmedabad, India. Commuters discover verified corridors near them, view fixed fares, get street-level **Turn-by-Turn** walking directions via **Valhalla** to the nearest boarding point, track live peer-to-peer shuttles on the map, and chat with **Vyara AI**.

> **Living Documentation Rule:** See [AGENTS.md](./AGENTS.md). Whenever UI text tags, flows, components, APIs, schemas, or deployment setup change, all corresponding `.md` files must be updated together.

---

## Live Architecture Overview

| Layer | Implementation | Notes |
| :--- | :--- | :--- |
| **Commuter Mobile App (`/`)** | Vite 6 + Vanilla ES Modules + Leaflet (`src/main.js`) | Mobile-first Passenger (`P01`–`P09`) & Driver (`D01`–`D02`) flows, device-local profile, zero server login |
| **Standalone Admin Portal (`/admin`)** | Multi-page Vite entry (`admin.html` + `src/admin/adminApp.js`) | Desktop 2-column Union Route Ops Console protected by `x-admin-key`, strictly separated from Commuter UI |
| **Street & Gali Routing** | Two-Stage Hybrid Engine (`routingEngine.js` + `streetRouter.js`) | **Valhalla primary (`pedestrian` / `auto`) → OSRM backup → offline fallback**, LRU cached |
| **Backend Server** | Node.js 22 + Express (`server/index.js`) | Serves `/api/*`, `/ws`, and static `dist/` (`index.html` + `admin.html`) |
| **Database (Zero PII)** | SQLite (`data/chalo.db` via `better-sqlite3` / `node:sqlite`) | Stores **only** `routes`, `stops`, and `path_points`. Zero user/driver PII tables |
| **Realtime Telemetry** | Native RFC 6455 WebSocket (`/ws` in `server/realtime.js`) | Ephemeral RAM rooms (`25s` shuttle TTL, `120s` wait TTL) + same-origin `BroadcastChannel` |
| **AI Assistant (`Vyara`)** | Groq LLM (`qwen/qwen3.8-27b`) via `POST /api/chat` | Grounded in live route options (`Best Value`, `Cheapest ₹`, `Fastest`), multi-turn history |
| **Deployment Ready** | `Dockerfile` + `docker-compose.yml` | Self-hosted `chalo-app` + Gujarat OpenStreetMap `valhalla` container (zero per-call fees) |

---

## Documentation Index

- **[AGENTS.md](./AGENTS.md)** — Mandatory workspace agent rules & documentation sync map
- **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** & **[backend-architecture.md](./backend-architecture.md)** — Server modules, 2-stage routing, WebSocket rooms & feature flags
- **[docs/API.md](./docs/API.md)** & **[api-design.md](./api-design.md)** — HTTP endpoints & `/ws` message schemas
- **[docs/DATABASE.md](./docs/DATABASE.md)** — Route-only SQLite schema & `localStorage` state
- **[docs/frontend/frontend-architecture.md](./docs/frontend/frontend-architecture.md)** — Commuter app screens (`P01`–`P09`, `D01`–`D02`) + Admin Portal (`/admin`)
- **[docs/frontend/ui-design-system.md](./docs/frontend/ui-design-system.md)** — Tokens, gradients, icons, map markers & layout rules
- **[docs/frontend/user-flow.md](./docs/frontend/user-flow.md)** — Passenger, Driver & Admin interactive flows
- **[tech-stack.md](./tech-stack.md)**, **[system-design.md](./system-design.md)**, **[DEPLOYMENT.md](./DEPLOYMENT.md)** — Stack & production guide

---

## Quick Start

### Development & Production Build
```bash
npm install
npm run build
npm test          # Runs tests/*.test.js
npm run start     # Serves Commuter App at http://localhost:5050 & Admin Portal at http://localhost:5050/admin
```

### Self-Hosted Docker Production (With Gujarat Valhalla)
```bash
cp .env.example .env
docker compose up -d --build
```
See [DEPLOYMENT.md](./DEPLOYMENT.md) for VPS setup, `ADMIN_KEY` rotation, and HTTPS/WebSocket proxy config.
