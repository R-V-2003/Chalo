# CHALO Frontend Architecture

## 1. Two Strictly Separated Entry Points

CHALO ships two distinct browser bundles via Vite multi-page configuration (`vite.config.js`):

1. **Commuter & Driver Mobile App (`/`, `index.html` → `src/main.js`):**
   - Mobile-first frame (`max-width: 430px` centered shell).
   - Serves **Passenger** (`P01`–`P09`, `D03` Drawer, Secondary settings) and **Driver** (`D01`–`D02`) experiences.
   - Contains **zero admin code** (visiting `/#admin` or `/?admin=1` redirects cleanly to `/admin`).
2. **Standalone Union & Ops Admin Portal (`/admin`, `admin.html` → `src/admin/adminApp.js`):**
   - Full-width desktop responsive web workspace (`max-width: 1480px` 2-column layout).
   - Authenticated via server-verified `x-admin-key` (`GET /api/routes/admin/verify`).
   - Provides live KPIs, directory management (inspect, pause/activate, edit, inline-confirm delete), Union filtering, stop sequencing, and **Valhalla Snap-to-Roads**.

---

## 2. Screen & Component Inventory

| ID | File | Role & Key Capabilities |
| :--- | :--- | :--- |
| **P01** | `src/screens/splash.js` | Brand hero, checks `navigator.permissions.query({ name: 'geolocation' })` to skip redundant GPS prompt |
| **P02** | `src/screens/location.js` | Blurred Leaflet underlay + white brand card + yellow pin icon + 5 Ahmedabad quick-pick fallback hubs |
| **P03** | `src/screens/auth.js` | Zero-DB Local Profile setup (Name, City, Passenger vs Driver mode selector, required auto plate in Driver mode) |
| **P04–P06** | `src/screens/map.js` | Explore map (`0`-corridors empty state + Refresh, dynamic stop quick-hub chips, compact horizontal corridor cards with walk min + nearest board stop + `82x58` mini-maps, swipeable `48px` handle), 3-filter Breakdown (`Shuttle First`, `Cheapest ₹`, `Fastest`), **Valhalla Turn-by-Turn Street Guide** + click-to-fly turn corners, live peer shuttle cards with open seats + `"Broadcast Wait Pin"` fallback when `0` drivers online |
| **P07** | `src/screens/trip.js` | Cream/Gold card, fare/time/walk summary, `REQUEST TO WAIT` (live shuttle) or `BROADCAST WAIT PIN` (corridor wait for incoming drivers), local reviews |
| **P08** | `src/screens/tracking.js` | Live shuttle ETA tracking & `"Waiting for a live driver..."` corridor wait state with `/ws` heartbeat, Driver ack updates, `I've Boarded` / `Cancel` |
| **P09** | `src/components/chatWidget.js` | **Vyara AI** floating portrait avatar (`/icons/dp.jpg` + `Vyara` pill) + multi-turn chat sheet. Visible ONLY on passenger explore/map screens (`map`, `set-route`, `faqs`) |
| **D01–D02** | `src/screens/shuttleDashboard.js` | **D01:** Auto-plate validation, corridor search & Union filter chips, empty-DB Refresh notice, stop preview, sticky `GO ONLINE` bar. **D02:** Numbered corridor stops map, Next-Stop tracker, real GPS live streaming (`Live GPS Active`), **Open Seats (`3/2/1/Full`)** broadcast pills, interactive **Waiting Commuters** list with Valhalla `Guide` path & `Picked Up` pin clearance |
| **D03** | `src/components/drawer.js` | Side navigation drawer (`max 312px`), `18px` chevrons, Passenger ↔ Driver mode switch, no admin links |
| **Sec** | `src/screens/secondary.js` | Local Profile, Active Corridors (`set-route`), Settings, Support, FAQs |
| **Admin** | `src/admin/adminApp.js` | Standalone Desktop Portal (`/admin`) |

---

## 3. Core Services (`src/`)

- `src/api.js`: Typed wrapper over `/api/*` endpoints (includes `verifyAdmin`, `getAdminTelemetry`, `getAdminRoutes`, `updateRoute`, `snapRoadPath`).
- `src/services/localProfile.js`: Persists device profile & seat count (`seatsFree`) cleanly in `localStorage`.
- `src/services/location.js`: Browser GPS watcher with Ahmedabad center fallback.
- `src/services/realtime.js`: Dual `/ws` + `BroadcastChannel` realtime client handling `shuttles:update`, `wait:update`, `driver:ackWait`.
- `src/utils/icons.js`: Centralized explicit-sized SVG registry + portrait assets (`dp.jpg`, `Auto Rickshaw.svg`). Zero raw Unicode emojis.
