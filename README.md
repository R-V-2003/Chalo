# CHALO — Shared Shuttle & Street-Guided Transit

> **Two Editions Available in This Repository (`main` vs `demo`):**
> - **`main` (Default Branch — Live Real-Data Production Edition):** Starts with **zero dummy routes, zero fake driver profiles, and zero simulated vehicles**. SQLite initializes empty (`0` corridors) so your union leads/admins can publish real corridors on `/admin`, real drivers broadcast live GPS + open seats, and real commuters share live pickup wait pins.
> - **`demo` (`git checkout demo` — Pre-Seeded Showcase Edition):** Pre-seeded with **4 sample Ahmedabad shuttle corridors**, animated simulated shuttles (`DEMO_SIMULATED_SHUTTLES`), mock driver cards, and a Driver `Drive Sim` toggle for instant UI walkthroughs without manual route entry.

CHALO digitizes informal shared fixed-route shuttles / auto-rickshaws. Commuters discover active union corridors near them, view transparent fixed fares (`₹`), get gali-level **Turn-by-Turn** walking directions via **Valhalla** to the nearest boarding stop, track live peer-to-peer shuttles on the map, broadcast corridor wait pins to incoming drivers, and chat with **Vyara AI**.

> **Living Documentation Rule:** See [AGENTS.md](./AGENTS.md). Whenever UI copy, flows, components, APIs, schemas, or deployment setup change, all corresponding `.md` files must be updated together.

---

## Core Features at a Glance

### 1. Commuter Mobile App (`/`)
- **Explore & Smart Search (`P04`–`P05`):** Interactive Leaflet map with swipeable sheet, dynamic 1-tap hub chips built from published stops, destination search & map pinning, **Shuttle First / Cheapest ₹ / Fastest** comparisons, and interactive **Turn-by-Turn Street Guide** steps.
- **Zero-Login Privacy (`P03`):** Display name, role (`passenger` | `shuttle`), registration plate, and ride reviews live strictly in browser `localStorage` — zero central user/driver accounts or GPS breadcrumb storage.
- **Live Shuttles & Broadcast Wait Pins (`P06`–`P08`):** Track real online drivers with open seat counts (`3/2/1/Full`) over `/ws`, or tap **Broadcast Wait Pin** when drivers are still incoming so any union driver starting a shift on that corridor receives your pickup location immediately.
- **Vyara AI Assistant (`P09`):** Conversational shuttle assistant grounded in `/api/plan` results with multi-turn trip memory and a clean empty-corridor fallback when `0` routes are published.

### 2. Driver Shift Console (`D01`–`D02`)
- **Shift Setup (`D01`):** Local auto plate entry/validation, corridor search, union filter chips, and clear empty-DB prompt + Refresh until corridors exist.
- **Live Shift Map (`D02`):** Streams real browser GPS (`Live GPS Active`) and live seat capacity (`3 Seats` / `2 Seats` / `1 Seat` / `Full`) over WebSocket `/ws`, plots waiting commuters in real time, draws Valhalla road guidance (`Guide`) to pickup pins, and clears pins with one tap (`Picked Up`).

### 3. Standalone Union & Ops Admin Portal (`/admin`)
- **Strict Separation:** Standalone full-width desktop console (`admin.html`) guarded by server-verified `x-admin-key` (`403` otherwise), completely isolated from Commuter/Driver UI.
- **Corridor Curation:** Toolbar **Jump map to area...** search, click-to-sequence stops on the map, inline stop renaming, corridor color swatch palette, fare/headway/union configuration, **Snap to Roads (Valhalla)** road alignment, pause/activate toggles, and 2-click delete confirmation.
- **Live Fleet Telemetry Overlay:** Real-time RAM snapshot (`GET /api/routes/admin/telemetry`) displaying active shuttles and waiting commuters directly on the Admin Ops map.

---

## Live Architecture Overview

| Layer | Implementation | Notes |
| :--- | :--- | :--- |
| **Commuter Mobile App (`/`)** | Vite 6 + Vanilla ES Modules + Leaflet (`src/main.js`) | Mobile-first Passenger (`P01`–`P09`) & Driver (`D01`–`D02`) flows, device-local profile, zero server login |
| **Standalone Admin Portal (`/admin`)** | Multi-page Vite entry (`admin.html` + `src/admin/adminApp.js`) | Desktop 2-column Union Route Ops Console protected by `x-admin-key` |
| **Street & Gali Routing** | Two-Stage Hybrid Engine (`routingEngine.js` + `streetRouter.js`) | **Valhalla primary (`pedestrian` / `auto`) → OSRM backup → offline fallback**, LRU cached |
| **Backend Server** | Node.js 22 + Express (`server/index.js`) | Serves `/api/*`, `/ws`, and static `dist/` (`index.html` + `admin.html`) |
| **Database (Zero PII)** | SQLite (`data/chalo.db` via `better-sqlite3` / `node:sqlite`) | Stores **only** `routes`, `stops`, and `path_points`. Starts empty on `main` (`0` rows until `/admin` publishes) |
| **Realtime Telemetry** | Native RFC 6455 WebSocket (`/ws` in `server/realtime.js`) | Ephemeral RAM rooms (`25s` shuttle TTL, `120s` wait TTL) + same-origin `BroadcastChannel` |
| **AI Assistant (`Vyara`)** | Groq LLM (`qwen/qwen3.8-27b`) via `POST /api/chat` | Grounded in live route options with deterministic offline fallback |
| **Deployment & CI Ready** | `render.yaml` + `Dockerfile` + `docker-compose.yml` + `ci.yml` | 1-click Render Cloud Blueprint (`Docker`), or self-hosted `chalo-app` + Gujarat `valhalla`, plus Node 22 CI tests |

---

## Getting Started

### Prerequisites
- **Node.js 22+** and **npm**
- *(Optional)* **Groq API Key** for natural-language **Vyara AI** replies (deterministic route summaries work automatically without a key)

### 1. Clone & Configure (`main` — Live Edition)
```bash
git clone https://github.com/R-V-2003/Chalo.git
cd Chalo
npm install
cp .env.example .env
```

Edit `.env` (refer to [.env.example](./.env.example)):
- `PORT=5050` — Server HTTP/WebSocket port
- `ADMIN_KEY` — Passcode required to unlock `/admin` (if omitted in dev, server routes default to `chalo-union-2026` — always set a strong secret in `.env` before deploying)
- `VALHALLA_URL` / `OSRM_URL` — Street routing endpoints (`https://valhalla1.openstreetmap.de` and `https://router.project-osrm.org` by default)
- `GROQ_API_KEY` / `GROQ_MODEL` — LLM settings for **Vyara AI**

### 2. Build, Verify & Start Locally
```bash
npm run build
npm test              # Runs tests/*.test.js against an isolated clean DB lifecycle
```

Start the production server:
- **Linux / macOS:** `npm start`
- **Windows (CMD):** `npm run start:win`
- **Windows (PowerShell):** `$env:NODE_ENV='production'; node server/index.js`
- **Development (Hot Vite + API):** `npm run dev`

Open in your browser:
- **Commuter & Driver App:** `http://localhost:5050/`
- **Admin Ops Portal:** `http://localhost:5050/admin`

### 3. Setting Up Your First Live Corridor (`main` Workflow)
1. **Publish a Corridor (`/admin`):** Unlock `/admin` with your `ADMIN_KEY`, click **+ Publish First Corridor**, jump the map to your area, click points along the road to add stops, choose a corridor color swatch, click **Snap to Roads (Valhalla)**, and click **Publish Corridor**.
2. **Start a Driver Shift (`/` → Driver Mode):** Set Role to **Shuttle Driver**, enter your vehicle plate (e.g. `GJ 01 AB 4321`), select the published corridor, and tap **GO ONLINE**.
3. **Ride as a Passenger (`/` → Passenger Mode):** View the active corridor, live shuttle ETA, turn-by-turn walk directions, or tap **Broadcast Wait Pin** to send a pickup pin directly to drivers.

---

## Previewing the Pre-Seeded Showcase (`demo` Branch)

Want to test every screen immediately with **4 seeded Ahmedabad corridors**, simulated shuttles, and `Drive Sim` enabled?
```bash
git checkout demo
npm install
npm run build
# Start with `npm start` (Linux/macOS) or `npm run start:win` (Windows)
```
Or run `main` and `demo` side by side on separate ports (`5050` and `5051`) using a Git worktree:
```bash
git worktree add ../chalo-demo demo
cd ../chalo-demo
npm install && npm run build
```

---

## Cloud & Self-Hosted Deployment (Zero AWS)

- **Live Deployment (Render):** https://chalo-app.onrender.com/ (Commuter & Driver SPA) | https://chalo-app.onrender.com/admin (Union Admin Portal)
- **Render Cloud Blueprint (`render.yaml`):** Connect `R-V-2003/Chalo` on **https://dashboard.render.com/blueprints** — deploys the [`Dockerfile`](./Dockerfile) Node 22 + Express + WebSocket `/ws` service with `/api/health`.
- **Self-Hosted Docker Compose (With Gujarat Valhalla):**
```bash
cp .env.example .env
docker compose up -d --build
```
See [DEPLOYMENT.md](./DEPLOYMENT.md) for Render Blueprint vars, VPS setup, `ADMIN_KEY` rotation, APK `VITE_API_BASE_URL` rebuilds, and HTTPS/WebSocket proxy config.

---

## Documentation Index

- **[AGENTS.md](./AGENTS.md)** — Mandatory workspace agent rules & documentation sync map
- **[PROJECT_DETAILS.md](./PROJECT_DETAILS.md)** — Design principles & repository layout
- **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** & **[backend-architecture.md](./backend-architecture.md)** — Server modules, 2-stage routing, WebSocket rooms & feature flags
- **[docs/API.md](./docs/API.md)** & **[api-design.md](./api-design.md)** — HTTP endpoints (`routes`, `admin/telemetry`, `plan`, `chat`) & `/ws` schemas
- **[docs/DATABASE.md](./docs/DATABASE.md)** — Route-only SQLite schema & `localStorage` state
- **[docs/frontend/frontend-architecture.md](./docs/frontend/frontend-architecture.md)** — Commuter app screens (`P01`–`P09`, `D01`–`D02`) + Admin Portal (`/admin`)
- **[docs/frontend/ui-design-system.md](./docs/frontend/ui-design-system.md)** — Tokens, gradients, icons, map markers & layout rules
- **[docs/frontend/user-flow.md](./docs/frontend/user-flow.md)** — Passenger, Driver & Admin interactive flows
- **[tech-stack.md](./tech-stack.md)**, **[system-design.md](./system-design.md)**, **[DEPLOYMENT.md](./DEPLOYMENT.md)** — Stack & production guide
