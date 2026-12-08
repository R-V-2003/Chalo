# CHALO Backend Architecture

> **Active Prototype State (`v2`):** Lightweight modular Node.js + Express backend designed for low-latency corridor planning, ephemeral realtime telemetry, and simple production scaling via Docker + Valhalla.

---

## 1. Module Responsibilities (`server/`)

```text
server/
├── index.js                 # Express app setup, static dist/ serving (/ & /admin), HTTP + WS server bootstrap
├── db.js                    # Route-only SQLite wrapper (starts empty on main; better-sqlite3 -> node:sqlite fallback)
├── realtime.js              # Pure Node RFC 6455 WebSocket server + getSnapshot() telemetry API
├── config/features.js       # Prototype flags (APP_EDITION: 'live', MULTIMODAL_TRANSIT: false, EPHEMERAL_REALTIME: true, BHAYA_AI: true)
├── services/
│   ├── placeResolver.js     # Resolves Ahmedabad landmarks + Nominatim geocode queries
│   ├── streetRouter.js      # Valhalla (primary) -> OSRM (backup) -> straight fallback + 600-entry LRU cache
│   └── routingEngine.js     # Stage-1 polyline projection + Stage-2 street enrichment + preference ranking
└── routes/
    ├── apiRoutes.js         # Route CRUD + /admin/verify + /admin/telemetry + PATCH toggle + x-admin-key RBAC
    ├── apiStops.js          # Read-only route stops endpoint
    ├── apiPlan.js           # POST /api/plan (2-stage hybrid), POST /api/plan/snap, GET /api/places/search
    └── apiChat.js           # POST /api/chat (Vyara AI powered by Groq + verified transit context)
```

---

## 2. Routing & Street-Snapping Guarantees

1. **Always Returns Valid Geometry:** Even if public Valhalla/OSRM rate-limits or times out (`3800ms`), `streetRouter.js` gracefully degrades from Valhalla → OSRM → Haversine straight segment without throwing `500`.
2. **Coordinate Grid Quantization:** Cache keys quantize `(lat, lng)` to 4 decimal places (`~11m`), so switching between `Shuttle First`, `Cheapest ₹`, and `Fastest` returns cached Valhalla walk paths in `< 1ms`.
3. **Strict Future Flag Isolation:** `db.getActiveTransitRoutes()` excludes `brts` and `metro` modes unless `FEATURES.MULTIMODAL_TRANSIT` is explicitly enabled.

---

## 3. Vyara AI Grounding Architecture (`server/routes/apiChat.js`)

- Uses Groq Chat Completions (`GROQ_MODEL || 'qwen/qwen3.8-27b'`).
- Extracts origin/destination across direct text patterns, landmark matching, Nominatim geocode, or previous `history` turns (`getLastMentionedPlaces`) so follow-up questions (`"What about cheapest?"`) keep active trip context.
- Checks live SQLite corridors first; returns a direct `/admin` publish guidance message immediately if zero corridors exist (`nearbyCorridors.length === 0`).
- Feeds pre-verified `bestValue`, `cheapest`, `fastest` options and `maneuvers` directly in JSON context, strips `<think>...</think>` blocks and raw emojis, and falls back to `formatDeterministicReply` if offline or unconfigured.
