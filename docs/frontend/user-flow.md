# CHALO Application User & Admin Flows

---

## 1. Passenger Commuter Flow (`/` — Mobile SPA)

```text
P01 Splash (checks navigator.permissions geolocation)
  ├─ granted ──▶ P03 Local Setup (or P04 Explore Map if already configured)
  └─ prompt/denied ──▶ P02 Location (GPS button OR 5 Ahmedabad quick-pick hubs)
         ▼
P03 Quick Local Setup (Name, City, Role: Passenger / Driver — localStorage only)
         ▼
P04 Explore Map
  ├─ Yellow-Green Sheet (48px-hit Up/Down chevron tab toggle + touch swipe down/up)
  ├─ Destination Search ("X to Y" or place autocomplete), "Pin" trigger & 1-tap Hub Chips (Iskcon, Thaltej, Navrangpura, Paldi, Satellite Rd)
  ├─ Compact Corridor Cards (Fare ₹, walk min + nearest Board Stop, live shuttles, inline side mini-map, chevron)
  └─ Floating Vyara Face FAB (/icons/dp.jpg) ──▶ P09 Vyara AI Multi-Turn Sheet
         ▼
P05 Route Finder & Street Turn-by-Turn Breakdown
  ├─ Filters: [Shuttle First] | [Cheapest ₹] | [Fastest]
  ├─ Curved Valhalla gali/street walk polyline on map + junction turn dots
  └─ Expandable "Turn-by-Turn Street Guide" (click any turn row to fly map to corner)
         ▼
P06 Expanded Corridor & Live Shuttles (Tap any live driver with open seat count)
         ▼
P07 Trip Details (Cream/Gold Card, Fixed Fare ₹, Pickup walk, "REQUEST TO WAIT", local review)
         ▼
P08 Live Tracking (Live ETA countdown, Driver acknowledgement status, "I've Boarded" / "Cancel")
```

---

## 2. Shuttle Driver Flow (`D01`–`D02` via Setup or Drawer `Switch to Driver Mode`)

```text
D01 Driver Shift Setup
  ├─ Edit local Auto Registration Plate inline
  ├─ Search corridor / filter by Union chips
  ├─ Preview route distance, headway, stops & fare
  └─ Sticky bottom CTA: [GO ONLINE • <Route>]
         ▼
D02 Driver Live Shift Map Dashboard
  ├─ Top header: Menu | ONLINE • <Route> | Recenter GPS (+ OSM/Valhalla badge)
  ├─ Map: Green route polyline + numbered Corridor Stop markers + Driver self pin (28x28)
  ├─ Next Corridor Stop auto-distance readout + [Drive Sim] toggle
  ├─ Live Open Seats Bar: [3 Seats] [2 Seats] [1 Seat] [Full] ──▶ broadcasts over /ws
  ├─ Waiting Commuters List (from Passenger P07/P08 pins):
  │    ├─ [Guide] ──▶ Valhalla auto route drawn to passenger + marks ACK on passenger UI
  │    └─ [Picked Up] ──▶ Clears wait pin via /ws & decrements open seats
  └─ [END SHIFT (GO OFFLINE)] ──▶ Broadcasts driver:offline & returns to D01
```

*(Note: Floating Vyara AI widget automatically hides on Driver, Setup, Trip, and Tracking views so action CTAs remain unobstructed.)*

---

## 3. Standalone Union & Ops Admin Flow (`/admin` Web Portal)

```text
Navigate to /admin (completely separate desktop layout from Commuter App)
  ▼
Passcode Gate (verifies x-admin-key against GET /api/routes/admin/verify)
  ▼
Ops Workspace
  ├─ Live KPI Strip: Corridors Active/Total | Mapped Stops | Live Shuttles & Waiting (RAM) | Valhalla Status
  ├─ Tab 1 — Directory:
  │    ├─ Filter by Union & Search text
  │    ├─ Inspect corridor geometry & stops on full-height map
  │    ├─ Pause / Activate (PATCH /api/routes/:id)
  │    ├─ Edit metadata / stops OR 2-click Delete confirmation
  └─ Tab 2 — Publish / Edit Corridor:
       ├─ Select preset Union or custom Union name, Mode (shuttle / brts / metro), Fare ₹, Headway
       ├─ Click map to sequence Stops + Rename inline
       ├─ Click [Snap to Roads (Valhalla)] (/api/plan/snap) to generate real street curve
       └─ Publish / Save Changes to SQLite routes + stops + path_points
```
