# CHALO API Design Reference

> **Canonical Sync:** Kept aligned with [docs/API.md](./docs/API.md) and active Express/WebSocket handlers in `server/`.

## 1. Base Paths & Auth Model

- **HTTP REST Base:** `/api` (`GET /api/health`, `/api/routes`, `/api/stops/:routeId`, `/api/plan`, `/api/plan/snap`, `/api/places/search`, `/api/chat`)
- **WebSocket:** `/ws` (RFC 6455 Upgrade)
- **Public Read Access:** Commuter & Driver apps read corridors, compute routes, ask Vyara, and relay telemetry with **zero authentication tokens** (device-local identity only).
- **Protected Union Admin Access:** `GET /api/routes/admin/verify`, `GET /api/routes/admin/telemetry`, `POST /api/routes`, `PATCH /api/routes/:id`, `DELETE /api/routes/:id` require header `x-admin-key: <ADMIN_KEY>` (`403` when missing/invalid).

---

## 2. Core Journey & Street Routing Contract (`POST /api/plan`)

**Request:**
```json
{
  "origin": { "lat": 23.038, "lng": 72.546 },
  "destination": "Iskcon Temple",
  "preference": "best"
}
```
Supported preferences: `"best"` (Shuttle-First balanced walk + time + fare), `"cheapest"` (minimum fare `₹`), `"fastest"` (minimum door-to-door time).

**Response Summary:**
- `streetRouted`: `true` when Valhalla or OSRM computed real street paths
- `streetProvider`: `"valhalla" | "osrm" | "fallback"`
- `options[]`: Up to 5 ranked options, each holding `steps[]` where `'walk'` and `'transfer'` legs carry:
  - `pathSlice`: `[[lat, lng], ...]` street-aligned polyline coordinates
  - `maneuvers[]`: Turn-by-turn street instructions (`turn`, `instruction`, `streetName`, `distanceM`, `durationSec`, `point`)
  - `'ride'` legs carry `routeId`, `routeName`, `color`, `fareInr`, `durationMin`, `waitMin`, `pathSlice[]`

---

## 3. Corridor Road Snap Contract (`POST /api/plan/snap`)

Accepts `{ "points": [[lat, lng], ...], "profile": "auto" | "pedestrian" }` and returns `{ provider, path, distanceM, durationMin, maneuvers }`. Powers both Union Admin `Snap to Roads (Valhalla)` and Driver `Guide` routing to waiting commuters.

---

## 4. Realtime Telemetry Events (`/ws`)

1. **Driver Live Heartbeat (`driver:update`):** Includes `routeId`, `peerId`, `name`, `vehicleNumber`, `seatsFree` (`0..3`), `lat`, `lng`, `heading`. Broadcasts `shuttles:update`.
2. **Passenger Wait Request (`passenger:wait`):** Includes `routeId`, `peerId`, `passengerName`, `pickupStop`, `lat`, `lng`. Broadcasts `wait:update`.
3. **Driver Acknowledgement / Pickup (`driver:ackWait`):** `status: "acknowledged"` marks passenger's pin acknowledged; `status: "picked_up"` clears wait request from RAM cleanly.
4. **Disconnect / Go Offline (`driver:offline`, `passenger:cancel`):** Immediately evicts peer state from route room.
