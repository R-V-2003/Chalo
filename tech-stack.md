# CHALO Technology Stack

> **Doc Status:** Reflects the **Live v2 Shuttle Prototype** stack alongside clearly isolated **Future Scaling Targets**.

---

## 1. Live Application Stack

| Domain | Technology | Purpose |
| :--- | :--- | :--- |
| **Commuter UI (`/`)** | Vanilla ES Modules + CSS Variables | Zero-framework mobile-first SPA (`max-width: 430px`), fast load (`index.html`) |
| **Admin Portal (`/admin`)** | Standalone Vite Multi-Page Entry (`admin.html`) | Desktop 2-column Union Corridor & Operations Console (`src/admin/`) |
| **Build Tool** | Vite 6 (`vite.config.js`) | Multi-entry bundling (`main` + `admin`), dev proxy for `/api` & `/ws` |
| **Maps & Visualization** | Leaflet 1.9.4 + OpenStreetMap Tiles | Interactive corridor polylines, moving markers, turn pins & ODbL attribution |
| **Street & Gali Routing** | **Valhalla** (`pedestrian`/`auto`) + **OSRM** backup | Real gali paths, meters & turn-by-turn maneuvers (`server/services/streetRouter.js`) |
| **Backend API** | Node.js 22 + Express 4 (`server/index.js`) | REST endpoints (`/api/routes`, `/api/plan`, `/api/plan/snap`, `/api/chat`, `/api/health`) |
| **Database (Route-Only)** | SQLite (`better-sqlite3` with `node:sqlite` fallback) | Stores strictly `routes`, `stops`, `path_points` in `data/chalo.db` (zero PII) |
| **Realtime Layer** | Zero-dep RFC 6455 WebSocket (`/ws`) + `BroadcastChannel` | Ephemeral RAM telemetry rooms (`25s` driver TTL, `120s` wait TTL) |
| **AI Assistant (`Vyara`)** | Groq Chat Completions (`qwen/qwen3.8-27b`) | Multi-turn route & fare assistant grounded in verified planner output |
| **Testing** | Node Built-in Test Runner (`node --test tests/*.test.js`) | Unit + HTTP/WebSocket + Valhalla/OSRM integration suites |
| **Containers & Cloud** | Docker + Render (`render.yaml`) + Compose | Cloud Render Web Service (`Dockerfile`, `/api/health`) or self-hosted `chalo-app` + `valhalla` |
| **CI Verification** | GitHub Actions (`.github/workflows/ci.yml`) | Runs `npm ci --ignore-scripts`, `npm run build`, and `npm test` on Node.js 22 |
| **Mobile Wrapper** | Capacitor (`@capacitor/android`) | Optional APK wrapper around `dist/` |

---

## 2. Environment Variables (`.env`)

- `PORT` (default `5000` / `5050`)
- `NODE_ENV` (`development` | `production`)
- `ADMIN_KEY` (Admin Portal & `POST`/`PATCH`/`DELETE /api/routes` key; dev fallback `chalo-union-2026`)
- `STREET_ROUTING_ENABLED` (`true` | `false`)
- `VALHALLA_URL` (`https://valhalla1.openstreetmap.de` in dev; `http://valhalla:8002` in Docker production)
- `OSRM_URL` (`https://router.project-osrm.org` backup)
- `STREET_ROUTING_TIMEOUT_MS` (default `3800`)
- `GROQ_API_KEY` & `GROQ_MODEL` (`qwen/qwen3.8-27b`)

---

## 3. Future Scaling Stack (Post-Prototype Hooks)

Reserved for Phase 2+ when multi-city fleet verification and BRTS/Metro integration go live:
- **Database:** PostgreSQL + PostGIS (historical trips, verified driver/union RBAC, `brts`/`metro` schedules gated behind `FEATURES.MULTIMODAL_TRANSIT`)
- **State / PubSub:** Redis geospatial store & horizontal WebSocket adapter
- **Tiles:** Self-hosted Protomaps (`PMTiles`) to replace public `tile.openstreetmap.org` usage in high-volume production
