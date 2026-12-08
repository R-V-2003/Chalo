# CHALO System Architecture

This document describes the active **v2 Shuttle-First Prototype** architecture (`server/` + `src/`).

---

## 1. High-Level Topology

```text
Commuter App (/ — Mobile SPA) ──┐
                                ├─▶ Express + HTTP/WS (:5050)
Union Ops Portal (/admin — Web) ┘     ├─ /api/routes, /api/stops  ──▶ SQLite (routes, stops, path_points)
                                      ├─ /api/plan, /api/plan/snap ─▶ 2-Stage Hybrid Engine ──▶ Valhalla / OSRM
                                      ├─ /api/chat (Vyara AI)     ─▶ Grounded Context ──────▶ Groq (qwen3.8-27b)
                                      └─ /ws (RFC 6455 Upgrade)   ─▶ Stateless RAM Telemetry Rooms
```

### Key Boundaries
1. **Strict App Separation:** `index.html` (`src/main.js`) serves Passenger & Driver workflows only. `admin.html` (`src/admin/adminApp.js`) serves the standalone desktop Operations & Union Portal at `/admin`.
2. **Stateless Privacy Split:**
   - Central DB (`data/chalo.db`) starts empty (`0` rows on `main`) and holds **no personal accounts, phones, passwords, or GPS logs**.
   - Device identity (`peerId`, display name, role, auto plate, `seatsFree`) stays in `localStorage`.
   - Active driver locations & commuter wait pins flow only through RAM inside `server/realtime.js` and auto-expire via short TTLs; `/admin` reads `getSnapshot()` live via `/api/routes/admin/telemetry`.
3. **Resilient Storage & Routing:**
   - `server/db.js` opens `better-sqlite3` and falls back to Node 22 built-in `node:sqlite` if native bindings differ across machines (`busy_timeout = 5000`, `journal_mode = WAL`).
   - `server/services/streetRouter.js` uses **Valhalla → OSRM → Offline Straight Fallback** with an in-memory 600-entry LRU cache (`15m` TTL).

---

## 2. Two-Stage Hybrid Route Planner

```text
Origin + Destination + Preference (best | cheapest | fastest)
   │
   ▼ Stage 1: server/services/routingEngine.js (Synchronous, < 3 ms)
   ├─ Project origin & destination perpendicularly onto every active shuttle polyline
   ├─ Generate Direct Shuttle + 1-Transfer Crossing (Shuttle -> Shuttle) candidates
   ├─ (If FEATURES.MULTIMODAL_TRANSIT=true: 3-leg Shuttle -> BRTS/Metro -> Shuttle)
   └─ Rank & shortlist top options
   │
   ▼ Stage 2: enrichPlanWithStreets() via server/services/streetRouter.js
   ├─ Deduplicate unique walk/transfer [fromPoint -> toPoint] pairs across top 3 options
   ├─ Query Valhalla pedestrian costing concurrently (cached per ~11m grid cell)
   ├─ Replace 2-point straight lines with curved gali polylines + turn-by-turn maneuvers[]
   └─ Update walk meters, walk durations & re-rank accurately
```

---

## 3. Feature Flags (`server/config/features.js` & `src/config/features.js`)

| Flag | Current Default (`main`) | Purpose |
| :--- | :--- | :--- |
| `APP_EDITION` | `'live'` | Identifies clean real-data build with zero dummy corridors or simulated shuttles (`demo` branch adds `DEMO_SIMULATED_SHUTTLES: true`) |
| `MULTIMODAL_TRANSIT` | `false` | Enables `brts` & `metro` corridors + 3-leg multimodal routing when `true` |
| `PERSIST_USER_ACCOUNTS` | `false` | Keeps user/driver accounts strictly local to client `localStorage` |
| `EPHEMERAL_REALTIME` | `true` | Enables RAM-only WebSocket rooms without DB persistence |
| `BHAYA_AI` | `true` | Mounts the **Vyara** conversational shuttle widget cleanly on Passenger map screens |
