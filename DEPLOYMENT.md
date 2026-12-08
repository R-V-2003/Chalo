# CHALO Production Deployment Guide (Self-Hosted Valhalla + Node.js)

CHALO is pre-configured to run zero-per-request-fee turn-by-turn street/gali routing using **Valhalla** over **OpenStreetMap Gujarat** (`~70–75 MB .osm.pbf`) plus WebSocket P2P telemetry (`/ws`) and route-only SQLite (`/app/data/chalo.db`).

---

## Option A: 1-Command Self-Hosted Docker Launch (Recommended for Production)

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

## Option B: Direct Node.js Deployment (Using Public OSM Valhalla During Beta)

```bash
npm install
npm run build
NODE_ENV=production PORT=5050 ADMIN_KEY="your-secret" node server/index.js
```

---

## Option C: AWS ECS Fargate CI/CD (`.github/workflows/aws-deploy.yml`)

Pushes to `main` trigger `.github/workflows/aws-deploy.yml`, which builds `Dockerfile` (default `PORT=5000`, matching `task-definition.json`) and deploys to ECS Fargate (`ap-south-1`, cluster `chalo-cluster`, service `chalo-service`):

1. Ensure active IAM credentials are set under **Repository Settings -> Secrets and variables -> Actions**:
   - `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` (valid active IAM user/key for ECR push + ECS deploy; expired keys fail with `The security token included in the request is invalid`).
   - `GROQ_API_KEY` (for Vyara AI `/api/chat`; workflow sets `GROQ_MODEL=qwen/qwen3.8-27b`, `STREET_ROUTING_ENABLED=true`, `VALHALLA_URL`, `OSRM_URL`).
   - `ADMIN_KEY` (recommended; overrides the dev fallback on `/admin`).
2. Note on **Mobile APK (`chalo.apk`)**: When packaging Android builds for a remote server, build with `VITE_API_BASE_URL="https://your-chalo-domain"` before `npx cap sync android` so `/api/*` and `/ws` resolve to the deployed backend instead of `localhost`.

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
