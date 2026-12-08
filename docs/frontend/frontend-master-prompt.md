# CHALO Frontend Engineering Standards & Prompt Guide

> **Sync Rule Reminder:** Every frontend text tag, icon, screen layout, or CSS component update must update `docs/frontend/*.md` alongside code per [../../AGENTS.md](../../AGENTS.md).

---

## 1. Visual & Interaction Checklist

1. **Preserve Brand Identity:** Yellow (`#F2EA03`), Lime (`#A8D900`), Green (`#22A147` / `#187C35`), Cream (`#FDF6E3`), Dark Ink (`#151515`), `Outfit` font.
2. **Keep Apps Strictly Decoupled:**
   - Commuter UI (`src/main.js` + `index.html`) holds Passenger + Driver workflows inside `max-width: 430px`.
   - Admin Portal (`src/admin/adminApp.js` + `admin.html`) renders full-width desktop management UI at `/admin`. Never import admin code into `src/main.js`.
3. **Icons & Marker Consistency:**
   - Use ONLY `src/utils/icons.js` (`28+` explicit-sized SVGs and verified portrait assets `/icons/dp.jpg`, `/icons/Auto%20Rickshaw.svg`).
   - Do not use emojis inside UI labels, buttons, or drawer menus.
   - Keep moving map shuttle pins compact (`24x24` peer, `28x28` active/self) across ALL maps (`map.js`, `tracking.js`, `shuttleDashboard.js`).
4. **Overlay & Viewport Discipline:**
   - Mount Vyara floating chat FAB ONLY on passenger explore screens (`map`, `set-route`, `faqs`).
   - Protect narrow viewports (`360px` width, short screens) using `min-width: 0`, `text-overflow: ellipsis`, scrollable drawers, and `clamp()` hero spacing.
   - Include visible `:focus-visible` indicators and inline destructive confirmation (2-click confirm in Admin delete).
5. **Attribution Compliance:**
   - Keep `© OpenStreetMap • Valhalla` attribution visible on map screens (`map.js`, `shuttleDashboard.js`, `tracking.js`, `/admin`).
