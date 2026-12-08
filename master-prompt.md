# MASTER PROMPT — CHALO ARCHITECTURE & ENGINEERING GUIDE

> **Notice:** Updated to reflect the live **v2 Shuttle Prototype + Separate `/admin` Web Portal + Valhalla Street Routing + Vyara AI**. Follow [AGENTS.md](./AGENTS.md) on every change so documentation stays 100% synchronized with code.

---

## Product Mission

Digitize India's informal shared auto/shuttle corridors around three commuter promises:
1. **Where can I walk to catch a shared shuttle right now?** (Gali-level Turn-by-Turn walking directions to corridor boarding)
2. **Which shared corridor / 1-transfer crossing reaches my destination best, cheapest, or fastest?**
3. **Where is the shuttle live and how many seats are free?**

Positioning: **Find → Track → Ride** (Shared fixed corridors at shared fares `₹6–₹15`).

---

## Active Boundaries (Prototype Guardrails)

- **Zero PII DB Policy:** Do NOT persist commuter/driver accounts, phone numbers, or GPS breadcrumb logs in SQLite. Keep device state in `localStorage` (`localProfile.js`) and transient live telemetry in `/ws` RAM (`server/realtime.js`).
- **Shuttle-First Visibility:** Keep `FEATURES.MULTIMODAL_TRANSIT = false` by default so commuters only see active shuttles; retain backend/UI extension seams (`mode`, `buildFutureThreeLegOptions`) cleanly for Phase 2 BRTS/Metro integration.
- **Standalone Admin Isolation:** Corridor management lives exclusively in `/admin` (`admin.html` + `src/admin/adminApp.js`) behind `x-admin-key`. Never re-inject route creation into Passenger or Driver commuter apps.
- **Map & AI Integrity:**
  - Street walk/transfer routes use **Valhalla** (`streetRouter.js`) with OSRM & fallback resilience, never reverted to un-routed straight bird's-eye lines.
  - **Vyara** (`/api/chat`) must remain strictly grounded in `/api/plan` facts without inventing routes, stops, or fares.
