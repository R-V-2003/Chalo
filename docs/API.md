# CHALO HTTP & WebSocket API Specification

**Base URL:** Same origin (`/api` & `/ws`, e.g., `http://localhost:5050`)
**Admin Header:** Protected Admin/Union write routes require `x-admin-key: <ADMIN_KEY>` (returns `403` otherwise).

---

## 1. Health & Diagnostics

### `GET /api/health`
Returns server status, database tables (`['path_points', 'routes', 'stops']`), active corridor count, active feature flags, street-routing engine config (`enabled`, `valhallaUrl`), and live RAM stats (`activeShuttles`, `activeWaitRequests`).

---

## 2. Corridors & Stops (`server/routes/apiRoutes.js`, `apiStops.js`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/routes` | Public | Returns active routes (`is_active = 1`) with `stops[]` and `path[]`. Filters: `?city=`, `?union=`, `?includeFuture=true`. With valid `x-admin-key` + `?all=true`, returns paused routes too. |
| `GET` | `/api/routes/:id` | Public | Single corridor details including stops and road-aligned path. |
| `GET` | `/api/stops/:routeId` | Public | Ordered stop list for a route (`stops` router). |
| `GET` | `/api/routes/admin/verify` | **Admin Key** | Validates `x-admin-key` and returns `{ authorized: true, unions: [...] }`. |
| `GET` | `/api/routes/admin/telemetry` | **Admin Key** | Returns live RAM fleet telemetry `{ shuttles: [...], waitRequests: [...] }` for the `/admin` Ops Map. |
| `POST` | `/api/routes` | **Admin Key** | Creates new corridor (`name`, `union_name`, `fare`, `distance`, `duration`, `frequency_min`, `mode`, `stops[2+]`, `path[]`). |
| `PATCH` | `/api/routes/:id` | **Admin Key** | Updates `name`, `fare`, `duration`, `union_name`, `is_active` (`0` \| `1`), `frequency_min`, `mode`, or replaces `stops`/`path`. |
| `DELETE` | `/api/routes/:id` | **Admin Key** | Permanently deletes a corridor (cascades `stops` & `path_points`). |

---

## 3. Journey Planning, Street Routing & Place Search (`server/routes/apiPlan.js`)

### `POST /api/plan`
Computes **Stage-1** shuttle projection & 1-transfer options + **Stage-2** Valhalla/OSRM street-level walk geometry & turn-by-turn maneuvers.
- **Body:** `{ "origin": { "lat": 23.038, "lng": 72.546 } | "Navrangpura", "destination": { ... } | "Thaltej", "preference": "best" | "cheapest" | "fastest" }`
- **Response:**
  - `origin`, `destination`, `directDistanceM`, `appliedPreference`, `streetRouted`, `streetProvider` (`"valhalla" | "osrm" | "fallback"`)
  - `options[]`: Ranked plans containing `totalFareInr`, `totalDurationMin`, `totalWalkMeters`, `transferCount`, `badge`, and `steps[]` (each walk/transfer step includes `pathSlice[]` coordinates and `maneuvers[]`: `{ turn, instruction, streetName, distanceM, durationSec, point }`)

### `POST /api/plan/snap`
Snaps an ordered list of `[lat, lng]` coordinates onto city roads/galis using Valhalla (`auto` or `pedestrian` profile) → OSRM fallback. Used by Union Admin Console (`Snap to Roads`) and Driver `Guide` navigation.
- **Body:** `{ "points": [[lat1, lng1], [lat2, lng2], ...], "profile": "auto" | "pedestrian" }`
- **Response:** `{ "provider": "valhalla" | "osrm" | "fallback", "path": [[lat, lng], ...], "distanceM": 7483, "durationMin": 27, "maneuvers": [...] }`

### `GET /api/places/search?q=<query>&geocode=true|false`
Searches local Ahmedabad hubs and optionally geocodes via Nominatim.

---

## 4. Vyara AI Assistant (`server/routes/apiChat.js`)

### `POST /api/chat`
- **Body:** `{ "message": "...", "userLocation": { "lat", "lng" }, "preference": "best" | "cheapest" | "fastest", "history": [...] }`
- **Behavior:** Checks active SQLite corridors first (returning a concise `/admin` setup notice immediately if `0` corridors are published without unnecessary Groq latency). Otherwise detects preference & follow-up origin/destination context (`history`), runs Stage-1 + street-enriched planner (`bestValue`, `cheapest`, `fastest`), and calls Groq (`GROQ_MODEL`, default `qwen/qwen3.8-27b`) with deterministic offline fallback.
- **Response:** `{ "assistantName": "Vyara", "reply": "...", "appliedPreference": "...", "origin": {...}, "destination": {...}, "plans": [...] }`

---

## 5. Realtime WebSocket Protocol (`/ws` — `server/realtime.js`)

Client-to-server & broadcast JSON messages over `ws://.../ws` (plus same-origin `BroadcastChannel`):

| Event `type` | Sender | Key Fields | Effect |
| :--- | :--- | :--- | :--- |
| `subscribe` | Client | `routeId` (`"all"` or id), `peerId` | Joins route room & receives immediate `room:snapshot` |
| `driver:update` | Driver | `routeId`, `peerId`, `name`, `vehicleNumber`, `seatsFree`, `lat`, `lng`, `heading` | Updates driver position + seats in RAM (`25s` TTL) & broadcasts `shuttles:update` |
| `driver:offline` | Driver | `routeId`, `peerId` | Removes driver immediately & broadcasts `shuttles:update` |
| `driver:ackWait` | Driver | `routeId`, `passengerPeerId`, `driverName`, `status` (`"acknowledged"` \| `"picked_up"`) | Marks pin `acknowledged: true` OR removes picked-up pin & broadcasts `wait:update` |
| `passenger:wait` | Passenger | `routeId`, `peerId`, `passengerName`, `pickupStop`, `lat`, `lng` | Publishes live pickup pin in RAM (`120s` TTL) & broadcasts `wait:update` |
| `passenger:cancel` | Passenger | `routeId`, `peerId` | Clears waiting pin & broadcasts `wait:update` |
| `webrtc:signal` | Peer | `routeId`, signaling payload | Optional peer signaling relay |
