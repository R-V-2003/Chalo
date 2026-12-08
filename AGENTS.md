# CHALO Agent Guidelines & Living Documentation Rule

These workspace rules apply to **all** AI agents and developers working inside `chalo/`.

---

## 1. Mandatory Living Documentation Sync Rule

**RULE:** Whenever you make **any** change to CHALO — even small UI copy/text tag changes, branding updates, layout/CSS token tweaks, new components or screens, flow deviations from the original spec, technology/library swaps, database schema edits, API route changes, realtime protocol events, or deployment/env updates — you **MUST update all impacted `.md` documentation files in the SAME change/task before replying to the user**.

An incoming AI reading only the Markdown documentation must be able to understand the **exact current implementation, flows, tokens, schemas, and commands** without crawling the codebase.

### Trigger → Required Documentation Map

| What Changed | Files That MUST Be Updated Together |
| :--- | :--- |
| **UI copy, text tags, screen IDs, buttons, badges, or flows** | `docs/frontend/user-flow.md`, `docs/frontend/frontend-architecture.md` |
| **Colors, gradients, typography, spacing, icons, or CSS components** | `docs/frontend/ui-design-system.md` |
| **HTTP API endpoints, payloads, headers (`x-admin-key`), or WebSocket `/ws` events** | `api-design.md`, `docs/API.md` |
| **SQLite tables, columns, migrations, or localStorage data structures** | `docs/DATABASE.md` |
| **Routing algorithm, Valhalla/OSRM integration, Vyara AI, or server modules** | `backend-architecture.md`, `docs/ARCHITECTURE.md`, `system-design.md` |
| **Libraries, map engines, AI models, Docker, or environment variables** | `tech-stack.md`, `DEPLOYMENT.md`, `.env.example` |
| **Product scope, Admin Portal entry points, scripts, or setup commands** | `README.md`, `PROJECT_DETAILS.md`, `master-prompt.md`, `docs/frontend/frontend-master-prompt.md` |

> Never document planned or deleted features (e.g., PostgreSQL/NestJS/Google Maps/React) as "currently running" — clearly separate **Live Implementation** from **Future Phase Hooks** (`FEATURES.*`).

---

## 2. Core CHALO Architecture & Invariants

1. **Product Scope (Shuttle-First Prototype):**
   - Active routes default to shared fixed-route shuttles (`mode = 'shuttle'`). Future modes (`brts`, `metro`) stay gated behind `FEATURES.MULTIMODAL_TRANSIT`.
2. **Privacy & Storage Split (Zero PII Server DB):**
   - Server SQLite (`data/chalo.db`) stores **only** `routes`, `stops`, and `path_points`. Never add user/driver account, password, or GPS history tables without explicit approval.
   - Passenger & Driver identity (`peerId`, `name`, `role`, `vehicleNumber`, `seatsFree`) lives in browser `localStorage` via `src/services/localProfile.js`.
   - Live driver GPS and passenger wait requests stay purely in RAM inside `server/realtime.js` (`/ws`) with short TTLs (`25s` shuttle, `120s` wait).
3. **Standalone Admin Portal (`/admin`):**
   - Route curation (`POST`/`PATCH`/`DELETE /api/routes`) is **Admin / Union Lead only** via `x-admin-key`.
   - Keep Admin UI strictly isolated in the separate `/admin` (`admin.html` + `src/admin/`) web console — never mix Admin forms or route-add buttons into Passenger or Driver commuter views.
4. **Street Routing & Turn-by-Turn:**
   - Walking/transfer legs and Admin stop snapping use the 2-stage hybrid engine (`server/services/routingEngine.js` + `server/services/streetRouter.js`) with **Valhalla primary (`pedestrian` / `auto`) → OSRM backup → offline fallback**.
   - Keep OpenStreetMap + Valhalla ODbL attribution visible on map views.
5. **AI Assistant (`Vyara`):**
   - Branded **Vyara** using `/icons/dp.jpg` avatar, powered by Groq (`GROQ_MODEL`) grounded in live `/api/chat` geospatial & street-routed plans with `Shuttle First`, `Cheapest ₹`, and `Fastest` filters.
   - Only mount the floating Vyara widget on passenger map/explore contexts (hide on Driver Mode, Setup, Splash, Location, Tracking, and `/admin`).

---

## 3. UI/UX & Component Quality Standards

- **Icons:** Every inline `<svg>` in `src/utils/icons.js` MUST specify explicit `width` and `height` attributes, and flex wrappers must lock dimensions (`flex-shrink: 0`). Never use raw Unicode emojis inside UI buttons, badges, or controls.
- **Markers:** Keep shuttle map markers compact (`24px x 24px` peers, `28px x 28px` active self/tracked marker) using `icons.shuttleMini`.
- **Touch Targets & Contrast:** Interactive controls meet at least `40px–44px` tap targets, maintain readable contrast (`>= 4.5:1`), and guard narrow `360px` viewports against text/pill overflow (`min-width: 0`, `text-overflow: ellipsis`).
- **Verification:** Always run `npm run build` and `npm test` after changes before marking work complete.
