# CHALO Database & Client Storage Specification

CHALO follows a **Zero-PII Route-Only Database** design in v2. Central persistence holds **only** verified transit geometry and metadata.

---

## 1. Server SQLite Schema (`data/chalo.db`)

Engine: `better-sqlite3` with seamless Node 22 built-in `node:sqlite` fallback (`WAL` mode, `busy_timeout = 5000`, foreign keys enabled).

### Table 1: `routes`
| Column | Type | Default / Constraint | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Unique corridor ID |
| `name` | `TEXT` | `NOT NULL` | Display corridor title (e.g., `Gujarat University to Thaltej`) |
| `fare` | `INTEGER` | `NOT NULL DEFAULT 10` | Shared corridor fare in INR (₹) |
| `distance` | `REAL` | `NOT NULL DEFAULT 0` | Corridor length in km |
| `duration` | `TEXT` | `NOT NULL DEFAULT '10 min'` | Typical full-corridor ride duration |
| `color` | `TEXT` | `NOT NULL DEFAULT '#22A147'` | Polyline accent hex |
| `mode` | `TEXT` | `NOT NULL DEFAULT 'shuttle'` | `'shuttle'`, `'brts'`, or `'metro'` (filtered by `MULTIMODAL_TRANSIT`) |
| `city` | `TEXT` | `NOT NULL DEFAULT 'Ahmedabad'` | City namespace |
| `union_name` | `TEXT` | `NOT NULL DEFAULT 'Ahmedabad Auto Union'` | Assigned auto/shuttle union coordinator name |
| `is_active` | `INTEGER` | `NOT NULL DEFAULT 1` | `1` visible to commuters/drivers, `0` paused in Admin Portal |
| `frequency_min` | `INTEGER` | `NOT NULL DEFAULT 6` | Average shuttle headway in minutes |
| `speed_kmh` | `REAL` | `NOT NULL DEFAULT 24` | Speed estimate for ETA computation |
| `created_at` | `DATETIME` | `CURRENT_TIMESTAMP` | Creation timestamp |

### Table 2: `stops`
| Column | Type | Constraint | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Unique stop ID |
| `route_id` | `INTEGER` | `FK -> routes(id) ON DELETE CASCADE` | Parent corridor |
| `name` | `TEXT` | `NOT NULL` | Stop display label |
| `lat`, `lng` | `REAL` | `NOT NULL` | WGS 84 coordinates |
| `distance_label` | `TEXT` | `NOT NULL DEFAULT '0 m'` | Offset / timing label along route |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Monotonic stop order |

### Table 3: `path_points`
| Column | Type | Constraint | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Point ID |
| `route_id` | `INTEGER` | `FK -> routes(id) ON DELETE CASCADE` | Parent corridor |
| `lat`, `lng` | `REAL` | `NOT NULL` | Road-snapped polyline vertex |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Vertex sequence index |

> **Dropped Legacy Tables & Clean `main` Initialization:** `users`, `drivers`, `driver_locations`, `wait_requests`, `trips`, `reviews` are automatically removed on startup if carried over from pre-v2 prototypes (`dropLegacyTables()`). On the **`main` branch (Live Edition)**, SQLite initializes completely empty (`0` rows) so corridors appear strictly after publishing via `/admin`. On the **`demo` branch**, `seedIfEmpty()` populates 4 sample Ahmedabad corridors on an empty DB.

---

## 2. Client-Side Device Storage (`localStorage` via `src/services/localProfile.js`)

All personal identity and app state remain strictly on the user's device:
- `chalo_local_profile`:
  - `peerId` (`"peer-<random>"`), `name` (default `'Commuter'`), `role` (`"passenger"` | `"shuttle"`), `city`, `vehicleNumber` (default `''` on `main`), `seatsFree` (`0..3`), `activeRouteId`, `setupDone`, `favorites`
- `chalo_local_reviews`: Locally authored corridor ratings/feedback grouped by `routeId`
- `sessionStorage['chalo_union_admin_key']`: Admin console session passcode (never stored on public user app)

---

## 3. Ephemeral Telemetry State (Server RAM Only — `server/realtime.js`)

- `shuttles` Map (`${routeId}:${peerId}`): `{ peerId, routeId, name, vehicleNumber, seatsFree, lat, lng, heading, updatedAt }` — expires after **`25s`** without heartbeat.
- `waitRequests` Map (`${routeId}:${peerId}`): `{ requestId, peerId, routeId, passengerName, pickupStop, lat, lng, acknowledged, driverName, updatedAt }` — expires after **`120s`** without refresh.

---

## 4. Future Scaling Schema (Phase 2 Reference)
When migrating beyond the prototype to multi-city regulated operations, migrate `routes`, `stops`, and `path_points` to **PostgreSQL + PostGIS** (`SRID 4326` `LineString`/`Point` + GIST spatial indices) and introduce immutable `route_versions` and Redis geospatial keys (`vehicle:{id}:location`).
