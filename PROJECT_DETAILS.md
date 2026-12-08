# CHALO — Project Details & Implementation Reference

CHALO is a shuttle-first shared mobility prototype for **Ahmedabad, India**. It solves unknown shuttle corridors, unpredictable pickup waiting, and hidden fares without storing user/driver personal data in a central database.

---

## Core Design Principles (v2 Live Edition — `main` vs `demo`)

- **`main` Branch (Clean Real-Data Edition):** SQLite initializes completely empty (`0` corridors) and zero simulated shuttles or placeholder driver plates exist in the bundle. Operators add real routes at `/admin`, real drivers broadcast live GPS + seats, and commuters share real wait pins.
- **`demo` Branch (Showcase Edition):** Pre-seeded with 4 Ahmedabad corridors, animated demo shuttles, and the Driver `Drive Sim` toggle for zero-setup walkthroughs.

1. **Shuttle-First Prototype (`MULTIMODAL_TRANSIT: false`):**
   - Active routes operate strictly as fixed-corridor shared shuttles (`mode = 'shuttle'`).
   - Future public transport (`brts`, `metro`, 3-leg `Shuttle -> BRTS/Metro -> Shuttle` transfers) exists behind `FEATURES.MULTIMODAL_TRANSIT` in `server/config/features.js`.
2. **Zero-PII Device-Local Profiles (`localProfile.js`):**
   - Passenger and Driver display names, chosen mode (`passenger` or `shuttle`), vehicle plate (`vehicleNumber`), open seats (`seatsFree`), active corridor, and ride reviews live exclusively in browser `localStorage`.
3. **Ephemeral Peer-to-Peer Realtime (`/ws`):**
   - Live driver GPS broadcasts (`seatsFree`, coordinates, plate) and passenger wait pins live in server RAM rooms keyed by `routeId` with automatic expiry (`25s` driver TTL, `120s` passenger wait TTL), paired with `BroadcastChannel` for instant multi-tab sync.
4. **2-Stage Hybrid Street & Gali Routing:**
   - **Stage 1 (`routingEngine.js`):** Continuous perpendicular projection onto corridor polylines (`path_points`), computing direct and 1-transfer shuttle crossings ranked by `best`, `cheapest`, or `fastest`.
   - **Stage 2 (`streetRouter.js`):** Queries **Valhalla** (`costing: 'pedestrian'`), falling back to **OSRM** and Haversine offline fallback, converting straight walk lines into curved gali-by-gali street geometry and interactive turn-by-turn directions.
5. **Separated Applications:**
   - **Commuter & Driver Mobile SPA (`/`, `index.html`):** Contains zero admin UI or route creation logic.
   - **Standalone Union & Ops Web Portal (`/admin`, `admin.html`):** Separate full-width desktop dashboard guarded by `x-admin-key`, providing corridor CRUD, pause/activate toggles, Union filtering, live RAM telemetry counts, and **Valhalla Road-Snapping**.
6. **Vyara AI Assistant (`POST /api/chat`):**
   - Conversational shuttle guide (`/icons/dp.jpg` avatar) powered by Groq (`qwen/qwen3.8-27b`), multi-turn history, and 3 preference comparisons.

---

## Key Directory Layout

```text
chalo/
├── index.html                   # Commuter Mobile Entry (Passenger + Driver)
├── admin.html                   # Standalone Union/Admin Web Console Entry
├── vite.config.js               # Multi-page Vite config + /api & /ws proxy
├── server/
│   ├── index.js                 # Express + /ws HTTP server & static SPA serving
│   ├── db.js                    # Route-only SQLite (routes, stops, path_points)
│   ├── realtime.js              # Pure Node RFC 6455 WebSocket relay
│   ├── config/features.js       # Feature flags (MULTIMODAL_TRANSIT, BHAYA_AI)
│   ├── services/
│   │   ├── placeResolver.js     # Ahmedabad landmarks + Nominatim lookup
│   │   ├── routingEngine.js     # Projection, 1-transfer planner & Stage-2 enrichment
│   │   └── streetRouter.js      # Valhalla/OSRM street geometry + maneuvers + LRU cache
│   └── routes/                  # apiRoutes.js, apiStops.js, apiPlan.js, apiChat.js
├── src/
│   ├── main.js                  # Commuter router registration (redirects #admin -> /admin)
│   ├── admin/                   # Separate Admin Web Portal (adminApp.js, admin.css)
│   ├── components/              # drawer.js, chatWidget.js (Vyara UI)
│   ├── screens/                 # splash, location, auth, map, trip, tracking, shuttleDashboard, secondary
│   ├── services/                # localProfile.js, location.js, realtime.js
│   └── utils/                   # icons.js, router.js, storage.js, toast.js
├── tests/                       # Node native test runner suites (routingEngine, serverRealtime, streetRouter)
├── Dockerfile & render.yaml       # Render Cloud Docker deploy & self-hosted container config
├── docker-compose.yml             # Self-hosted Node + Gujarat Valhalla container stack
├── .github/workflows/ci.yml       # Node 22 build & integration test CI workflow
└── AGENTS.md                    # Mandatory documentation sync & quality rules
```
