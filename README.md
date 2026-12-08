# CHALO — Shared Shuttle & Street-Guided Transit (Live Production Edition)

> **Two-Edition Git Repository (`main` vs `demo`):**
> - **`main` (Current Branch — Clean Real-Data Edition):** Starts with **zero dummy routes, zero fake driver profiles, and zero simulated vehicles**. SQLite initializes empty (`0` corridors) so your union leads/admins can publish real corridors on `/admin`, real drivers broadcast live GPS + open seats, and real commuters share real pickup wait pins.
> - **`demo` (`git checkout demo` — Showcase Edition):** Pre-seeded with 4 Ahmedabad sample shuttle corridors, animated simulated shuttles (`DEMO_SIMULATED_SHUTTLES`), mock driver cards, and the Driver `Drive Sim` toggle for instant UI walkthroughs.

CHALO digitizes informal shared fixed-route shuttles / auto-rickshaws. Commuters discover active union corridors near them, view fixed fares, get street-level **Turn-by-Turn** walking directions via **Valhalla** to the nearest boarding point, track live peer-to-peer shuttles on the map, broadcast corridor wait pins to incoming drivers, and chat with **Vyara AI**.

> **Living Documentation Rule:** See [AGENTS.md](./AGENTS.md). Whenever UI text tags, flows, components, APIs, schemas, or deployment setup change, all corresponding `.md` files must be updated together.

---

## Live Architecture Overview

| Layer | Implementation | Notes |
| :--- | :--- | :--- |
| **Commuter Mobile App (`/`)** | Vite 6 + Vanilla ES Modules + Leaflet (`src/main.js`) | Mobile-first Passenger (`P01`–`P09`) & Driver (`D01`–`D02`) flows, device-local profile, zero server login |
| **Standalone Admin Portal (`/admin`)** | Multi-page Vite entry (`admin.html` + `src/admin/adminApp.js`) | Desktop 2-column Union Route Ops Console protected by `x-admin-key`, live telemetry overlay, area jump & Valhalla road snap |
| **Street & Gali Routing** | Two-Stage Hybrid Engine (`routingEngine.js` + `streetRouter.js`) | **Valhalla primary (`pedestrian` / `auto`) → OSRM backup → offline fallback**, LRU cached |
| **Backend Server** | Node.js 22 + Express (`server/index.js`) | Serves `/api/*`, `/ws`, and static `dist/` (`index.html` + `admin.html`) |
| **Database (Zero PII)** | SQLite (`data/chalo.db` via `better-sqlite3` / `node:sqlite`) | Stores **only** `routes`, `stops`, and `path_points`. Starts empty on `main` (`0` rows until `/admin` publishes) |
| **Realtime Telemetry** | Native RFC 6455 WebSocket (`/ws` in `server/realtime.js`) | Ephemeral RAM rooms (`25s` shuttle TTL, `120s` wait TTL) + same-origin `BroadcastChannel` |
| **AI Assistant (`Vyara`)** | Groq LLM (`qwen/qwen3.8-27b`) via `POST /api/chat` | Grounded in live route options (`Best Value`, `Cheapest ₹`, `Fastest`) + graceful empty-DB prompt |
| **Deployment Ready** | `Dockerfile` + `docker-compose.yml` | Self-hosted `chalo-app` + Gujarat OpenStreetMap `valhalla` container (zero per-call fees) |

---

## Live Workflow (Using `main` With Real Data)

1. **Publish Real Corridors on Admin Portal (`/admin`):**
   - Open `http://localhost:5050/admin` and unlock with `ADMIN_KEY` (default `chalo-union-2026` in `.env.example`, change in production).
   - Click **+ New Corridor** (or **+ Publish First Corridor**), use **Jump map to area...**, click along your street corridor to sequence Stops, pick a corridor color swatch, set Union / Fare ₹ / Headway, click **Snap to Roads (Valhalla)**, and **Publish Corridor**.
2. **Driver Goes Online (`/` → Driver Mode):**
   - Complete **Quick Local Profile** as **Shuttle Driver** (or switch via Side Drawer) and enter your real auto registration plate (`e.g. GJ 01 AB 4321`).
   - Pick your published corridor and tap **GO ONLINE**. Your phone/browser streams real GPS + live open seats (`3/2/1/Full`) over `/ws` directly to commuters and the `/admin` live telemetry map.
3. **Passenger Discovers, Requests Wait & Boards (`/` → Passenger Mode):**
   - Open `http://localhost:5050/` to browse active corridors, quick stop chips (auto-built from published stops), search/pin destinations with Valhalla Turn-by-Turn walk directions, or ask **Vyara AI**.
   - Tap any live shuttle **or** tap **Broadcast Wait Pin** if drivers are still incoming — your real GPS pin broadcasts directly over `/ws` so any driver going online on that corridor sees your exact pickup pin and distance.

---

## Quick Start & Running Both Editions Locally

### Run Live Real-Data Edition (`main` — Default)
```bash
npm install
cp .env.example .env    # Set GROQ_API_KEY & ADMIN_KEY
npm run build
npm test                # Runs tests/*.test.js against clean empty-DB expectations
npm start               # Serves Commuter App at http://localhost:5050 & Admin Portal at http://localhost:5050/admin
```

### Preview Dummy Content Edition (`demo` Branch)
To inspect seeded sample Ahmedabad routes & animated shuttles without modifying `main`:
```bash
git checkout demo
npm run build && npm start
```
Or run BOTH simultaneously on separate ports using a Git worktree:
```bash
git worktree add ../chalo-demo demo
cd ../chalo-demo && PORT=5051 node server/index.js
```

### Self-Hosted Docker Production (With Gujarat Valhalla)
```bash
cp .env.example .env
docker compose up -d --build
```
See [DEPLOYMENT.md](./DEPLOYMENT.md) for VPS setup, `ADMIN_KEY` rotation, and HTTPS/WebSocket proxy config.

---

## Documentation Index

- **[AGENTS.md](./AGENTS.md)** — Mandatory workspace agent rules & documentation sync map
- **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** & **[backend-architecture.md](./backend-architecture.md)** — Server modules, 2-stage routing, WebSocket rooms & feature flags
- **[docs/API.md](./docs/API.md)** & **[api-design.md](./api-design.md)** — HTTP endpoints (`routes`, `admin/telemetry`, `plan`, `chat`) & `/ws` schemas
- **[docs/DATABASE.md](./docs/DATABASE.md)** — Route-only SQLite schema & `localStorage` state
- **[docs/frontend/frontend-architecture.md](./docs/frontend/frontend-architecture.md)** — Commuter app screens (`P01`–`P09`, `D01`–`D02`) + Admin Portal (`/admin`)
- **[docs/frontend/ui-design-system.md](./docs/frontend/ui-design-system.md)** — Tokens, gradients, icons, map markers & layout rules
- **[docs/frontend/user-flow.md](./docs/frontend/user-flow.md)** — Passenger, Driver & Admin interactive flows
- **[tech-stack.md](./tech-stack.md)**, **[system-design.md](./system-design.md)**, **[DEPLOYMENT.md](./DEPLOYMENT.md)** — Stack & production guide
