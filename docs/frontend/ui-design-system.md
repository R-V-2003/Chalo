# CHALO UI Design System (`v2 Live Tokens`)

All styling in `src/style.css` (Commuter App) and `src/admin/admin.css` (Standalone Web Admin Portal) uses centralized CSS custom properties.

---

## 1. Color Palette & Gradients

```css
:root {
  --yellow: #F2EA03;
  --yellow-cta: #F5D020;
  --lime: #A8D900;
  --green: #58C41A;
  --green-dark: #22A147;
  --green-darker: #187C35;
  --gradient-brand: linear-gradient(155deg, #F2EA03 0%, #A8D900 52%, #58C41A 100%);
  --gradient-sheet: linear-gradient(180deg, #E8F520 0%, #76B900 100%);
  --gradient-drawer: linear-gradient(165deg, #FFFBE0 0%, #EFF7D6 55%, #DCF1CC 100%);
  --cream: #FDF6E3;
  --gold: #D4A843;
  --white: #FFFFFF;
  --bg: #F5F5F5;
  --text: #151515;
  --text-sec: #5A5A5A;
  --border: #E6E4DD;
  --danger: #D64545;
  --star: #F5C518;
  --star-empty: #D0D0D0;
}
```

### Signature Visual Surfaces
- **Splash & Setup Hero:** `--gradient-brand` (`155deg` yellow → lime → green).
- **Passenger & Driver Bottom Sheet:** `--gradient-sheet` vertical fade (`#E8F520` top → `#76B900` bottom) with centered `#E8F520` collapse/expand tab (`84px x 28px`, expanded `48px` hit target + touch swipe down/up) housing dynamic `chevronDown` / `chevronUp`.
- **Explore Corridor Card (`.route-card-compact`):** Horizontal split layout (`flex-direction: row`) pairing left metadata (`₹` fare pill, title, walk time + nearest boarding stop, live shuttle count) with a compact `82px x 58px` inline route mini-map (`.rc-minimap-compact`) and `16px` right chevron so 3 corridors + quick-hub pills fit above the fold.
- **Trip Detail Card (`P07`):** `--cream` fill with `1.5px solid --gold` border.
- **Standalone Admin Portal (`/admin`):** Light high-contrast workspace (`#F4F5F0` canvas, `#FFFFFF` cards, `--green` / `--yellow` brand actions), corridor color swatch selector (`ROUTE_COLORS`), toolbar area geocoder, and live fleet telemetry dots on the Ops map.

---

## 2. Typography & Responsive Sizing Standards

- **Font Family:** `'Outfit', 'Inter', -apple-system, sans-serif` (imported cleanly in both `index.html` and `admin.html`).
- **Base Scale:** `16px` body root; titles `1.02rem–1.65rem` (`800` weight); metadata `0.72rem–0.85rem` (`600–700`).
- **Narrow Viewport Safeguards (`<= 360px`):**
  - Top header pills (`.city-pill`, `.online-status-pill`) enforce `max-width: min(215px, 52vw)`, `white-space: nowrap`, `overflow: hidden`, `text-overflow: ellipsis` so icons never push off-screen.
  - Splash layout uses `padding: clamp(48px, 12vh, 108px) 24px 28px` to preserve visible bottom CTAs on short viewports.
  - Accessibility: Visible `2px solid var(--text)` `:focus-visible` outlines across all interactive controls.

---

## 3. Uniform Icon & Map Marker Sizes (`src/utils/icons.js`)

| Component | Strict Size | Asset / SVG Source |
| :--- | :--- | :--- |
| Inline Navigation / Menu / Back | `20px x 20px` | `icons.menu`, `icons.gps`, `icons.arrowLeft`, `icons.chevronDown`, `icons.chevronUp` |
| Side Drawer Chevrons | `16px x 16px` SVG inside `18px x 18px` wrapper | `icons.chevronRight` inside `.drawer-chevron` |
| Turn-by-Turn Street Arrows | `15px x 15px` SVG inside `24px x 24px` circle | `turnLeft`, `turnRight`, `turnSlightLeft`, `turnSlightRight`, `turnStraight`, `turnUturn` |
| Peer Map Shuttle Marker | `24px x 24px` circle (`13px` SVG) | `icons.shuttleMini` inside `.shuttle-map-pin` |
| Active Driver / Tracked Shuttle | `28px x 28px` yellow ring (`15px` SVG) | `icons.shuttleMini` inside `.shuttle-map-pin.driver-self` |
| Vyara AI Floating Avatar FAB | `56px x 56px` circular + `Vyara` tag pill | `/icons/dp.jpg` inside `.chat-fab` |
| Numbered Corridor Stop Badges | `22px x 22px` (Driver) / `24px x 24px` (Admin) | Circular `#22A147` index badge |

> **Zero Emoji Policy:** Never render raw Unicode pictographs inside interactive UI chrome, drawer rows, buttons, or Vyara AI messages.
