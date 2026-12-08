# CHALO System Design

## System Objective

Provide immediate, privacy-respecting shared shuttle discovery, gali-level turn-by-turn walking guidance, live occupancy & ETA visibility, and low-friction Union route curation in Ahmedabad — with zero login friction in prototype mode and clean upgrade paths for scale.

---

## 1. End-to-End Loops

### Passenger Loop
`Splash (Permission check) → Location (GPS or Ahmedabad Hub) → Local Setup → Map Explore → Search/Pin or Vyara AI → 2-Stage Route Breakdown + Turn-by-Turn Street Guide → Trip Details → Request to Wait (/ws RAM pin + live Driver seat & ack sync)`

### Driver Loop
`Switch to Driver Mode → D01 Shift Setup (Edit local plate, filter/search Union corridors, preview stops) → Go Online → D02 Live Map (Corridor stops, GPS broadcast, Open Seats 0–3 toggle, Wait Requests with Valhalla street Guide + Picked Up ack)`

### Admin / Union Operations Loop (`/admin`)
`Separate Web Portal (/admin) → Server-verified Passcode Gate → Live Ops KPIs & Map Telemetry Overlay → Jump Map to Area / Directory (Inspect, Pause/Activate, Edit, Delete) or Corridor Builder (Place Stops → Pick Color Swatch → Valhalla Snap to Roads → Publish)`

---

## 2. Realtime Design (`/ws` Stateful-in-RAM Rooms)

- Each route creates a logical pub/sub room (`routeId`, or `'all'` for Explore Map overview).
- **Heartbeat & Eviction:** Driver locations carry a `25s` TTL and commuter wait requests carry a `120s` TTL (`pruneExpired()` every `8s`) so stale ghosts vanish automatically without database cleanup jobs.
- **Same-Browser Testing:** `BroadcastChannel('chalo-realtime-v2')` complements `/ws` so testing Passenger + Driver in two tabs works instantly even under strict local setups.
- **Live Feedback:** Driver `driver:ackWait` supports both `"acknowledged"` (updates Passenger banner immediately) and `"picked_up"` (deletes wait pin & decrements Driver seat count).

---

## 3. Production Scaling Path

- **Compute & Routing:** Single Docker Compose stack (`chalo-app` + self-hosted Gujarat `valhalla` on ~75 MB `.osm.pbf` inside 4–8 GB RAM VPS = ₹0 per route query).
- **Multi-Instance Upgrade:** Replace in-memory `shuttles` / `waitRequests` maps with Redis hashes/GEOADD + Redis Pub/Sub; upgrade `data/chalo.db` to PostgreSQL + PostGIS when multi-city fleets launch.
