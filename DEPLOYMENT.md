# CHALO Production Deployment Guide (Self-Hosted Valhalla + Node.js)

CHALO is pre-configured to run zero-per-request-fee turn-by-turn street/gali routing using **Valhalla** over **OpenStreetMap Gujarat** (`~70–75 MB .osm.pbf`) plus WebSocket P2P telemetry (`/ws`) and route-only SQLite (`/app/data/chalo.db`).

---

## Option A: 1-Click Cloud Deployment on Render (`render.yaml`, Zero AWS)

CHALO ships with a production [`render.yaml`](./render.yaml) Blueprint targeting [`Dockerfile`](./Dockerfile) (Node.js 22 + Express + WebSocket `/ws` + Route-Only SQLite + `/api/health` health check, Singapore region) — live at **https://chalo-app.onrender.com/**:

1. Open **https://dashboard.render.com/blueprints** and connect **`R-V-2003/Chalo`** (`main`), **or** run `render login` locally to deploy via the Render CLI.
2. When prompted for environment variables:
   - `ADMIN_KEY`: Strong passcode for unlocking `/admin`.
   - `GROQ_API_KEY`: Optional Groq key for Vyara AI natural-language replies (deterministic fallback works without it).
3. Render automatically injects `PORT` at runtime (`server/index.js` binds `process.env.PORT || 5000`), builds `index.html` + `admin.html`, exposes HTTPS + WSS (`/ws`), and serves both Commuter/Driver (`/`) and Union Admin (`/admin`).
4. **Rebuild Mobile APK (`chalo.apk`) for Cloud:** Once your Render URL is live (e.g. `https://chalo-app.onrender.com`), build with `VITE_API_BASE_URL="https://chalo-app.onrender.com" npm run build && npx cap sync android` so installed APKs connect to the live server instead of `localhost`.

*(Note: Render's `free` tier sleeps after 15 minutes of inactivity and uses an ephemeral filesystem — upgrade to a Render Disk mounted at `/app/data` or use Docker Compose on a VPS below for persistent SQLite storage across restarts.)*

---

## Option B: Self-Hosted Docker Production (VPS + Gujarat Valhalla)

On a **4 GB–8 GB RAM VPS** (e.g. Mumbai KVM 2 / Hetzner CX23) with Docker installed:

1. Copy `.env.example` to `.env` and set secrets:
   ```bash
   cp .env.example .env
   # Set ADMIN_KEY=<strong-random-secret> and optional GROQ_API_KEY
   ```
2. Start CHALO + self-hosted Gujarat Valhalla:
   ```bash
   docker compose up -d --build
   ```
   - First startup downloads `gujarat-latest.osm.pbf` (~75 MB) and builds routing tiles into `valhalla_tiles` volume (takes ~1–3 minutes once). Subsequent restarts are instant.
   - `chalo-app` automatically points `VALHALLA_URL=http://valhalla:8002` inside the private Docker network — zero per-API-call charges!

---

## Option C: Direct Node.js Deployment (Using Public OSM Valhalla During Beta)

```bash
npm install
npm run build
NODE_ENV=production PORT=5050 ADMIN_KEY="your-secret" node server/index.js
```

---

## Production Checklist Before Going Live

1. **Rotate `ADMIN_KEY`:** Never leave the dev default `chalo-union-2026` in production; only Union leads and admins should have it to access `/#admin`.
2. **HTTPS & WebSocket Reverse Proxy (Nginx / Caddy):**
   - Browser `navigator.geolocation` requires **HTTPS** on public domains (`localhost` is exempt).
   - Ensure `/ws` upgrades WebSocket connections (`Upgrade` and `Connection: upgrade` headers).
3. **OpenStreetMap Attribution (ODbL):**
   - Keep `© OpenStreetMap • Valhalla` visible on map views to satisfy ODbL attribution requirements.
4. **Backup SQLite:**
   - Persist `/app/data` volume (`chalo_data`) for Union-managed routes, stops, and road polylines.
