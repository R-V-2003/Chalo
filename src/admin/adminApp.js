// Standalone CHALO Union & Operations Admin Console
// Completely separate from Commuter Mobile Bundle (/admin entry point)
import { api } from '../api.js';

const PRESET_UNIONS = [
  'West Ahmedabad Auto Union',
  'Central Ahmedabad Auto Union',
  'North Corridor Union',
  'East Ring Road Auto Union',
];

const ROUTE_COLORS = ['#22A147', '#EA4335', '#1D72E8', '#F59E0B', '#7C3AED'];

const KEY_STORAGE = 'chalo_union_admin_key';

let adminKey = sessionStorage.getItem(KEY_STORAGE) || '';
let activeTab = 'directory'; // 'directory' | 'editor'
let routes = [];
let healthStats = null;
let telemetry = { shuttles: [], waitRequests: [] };
let selectedUnionFilter = 'all';
let searchText = '';
let inspectedRouteId = null;
let pendingDeleteId = null;

// Editor state
let editingId = null;
let formState = createBlankForm();
let drawingMode = 'stops'; // 'stops' | 'curve'
let stops = [];
let roadPath = [];

// Leaflet layers
let map = null;
let mapLayers = [];

function createBlankForm() {
  return {
    name: '',
    union_name: PRESET_UNIONS[0],
    customUnion: '',
    mode: 'shuttle',
    fare: 10,
    duration: '15 min',
    frequency_min: 6,
    color: '#22A147',
  };
}

function showToast(msg) {
  const el = document.getElementById('toast-box');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('visible');
  setTimeout(() => el.classList.remove('visible'), 2600);
}

function calcDistanceKm(pts) {
  let km = 0;
  for (let i = 1; i < pts.length; i++) {
    const R = 6371;
    const dLat = ((pts[i][0] - pts[i - 1][0]) * Math.PI) / 180;
    const dLng = ((pts[i][1] - pts[i - 1][1]) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((pts[i - 1][0] * Math.PI) / 180) *
        Math.cos((pts[i][0] * Math.PI) / 180) *
        Math.sin(dLng / 2) ** 2;
    km += R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  return Math.round(km * 10) / 10;
}

function renderAuthGate(errMessage = '') {
  const root = document.getElementById('admin-root');
  root.innerHTML = `
    <div class="admin-auth-shell">
      <form class="admin-auth-card" id="admin-login-form">
        <div class="auth-brand-row">
          <div class="auth-brand-badge">C</div>
          <div>
            <h1 style="font-size:1.25rem;font-weight:900;">CHALO Admin Portal</h1>
            <div style="font-size:0.78rem;color:var(--text-sec);font-weight:700;">Union Route &amp; Operations Control</div>
          </div>
        </div>
        <p class="auth-sub">
          Separate from passenger and shuttle driver apps. Only verified Chalo Ops admins or auto-union coordinators can publish or modify shuttle corridors.
        </p>
        ${errMessage ? `<div class="auth-error">${errMessage}</div>` : ''}
        <div>
          <label class="form-label" for="admin-key-input">ADMIN / UNION PASSCODE</label>
          <input type="password" id="admin-key-input" class="input-field" placeholder="Enter key (dev default: chalo-union-2026)" required />
        </div>
        <button type="submit" class="btn-primary" style="justify-content:center;padding:12px 16px;" id="admin-verify-btn">
          Verify &amp; Open Console
        </button>
        <div style="text-align:center;">
          <a href="/" class="btn-outline" style="display:inline-block;">Open Passenger / Driver App</a>
        </div>
      </form>
    </div>
  `;

  document.getElementById('admin-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('admin-key-input');
    const btn = document.getElementById('admin-verify-btn');
    const candidate = input?.value?.trim();
    if (!candidate) return;

    btn.disabled = true;
    btn.textContent = 'Verifying...';
    try {
      await api.verifyAdmin(candidate);
      adminKey = candidate;
      sessionStorage.setItem(KEY_STORAGE, adminKey);
      await loadInitialData();
    } catch (err) {
      renderAuthGate(err.message || 'Invalid admin passcode');
    }
  });
}

async function loadInitialData() {
  try {
    const [allRoutes, health, live] = await Promise.all([
      api.getAdminRoutes(adminKey),
      api.health().catch(() => null),
      api.getAdminTelemetry(adminKey).catch(() => ({ shuttles: [], waitRequests: [] })),
    ]);
    routes = allRoutes;
    healthStats = health;
    telemetry = live || { shuttles: [], waitRequests: [] };
    if (!inspectedRouteId && routes.length > 0) inspectedRouteId = routes[0].id;
    renderDashboard();
  } catch (err) {
    sessionStorage.removeItem(KEY_STORAGE);
    adminKey = '';
    renderAuthGate(err.message || 'Session expired. Re-enter admin key.');
  }
}

function clearMapLayers() {
  mapLayers.forEach(l => { try { if (map) map.removeLayer(l); } catch {} });
  mapLayers = [];
}

function syncMapGraphics() {
  if (!map || typeof L === 'undefined') return;
  clearMapLayers();

  if (activeTab === 'directory') {
    routes.forEach(r => {
      const pts = r.path?.length >= 2 ? r.path : (r.stops || []).map(s => [s.lat, s.lng]);
      if (pts.length < 2) return;
      const isSelected = Number(inspectedRouteId) === r.id;
      const line = L.polyline(pts, {
        color: isSelected ? '#151515' : (r.color || '#22A147'),
        weight: isSelected ? 6 : 3.5,
        opacity: r.is_active === 0 ? 0.35 : isSelected ? 0.95 : 0.45,
        dashArray: r.is_active === 0 ? '6 6' : null,
      })
        .on('click', () => {
          inspectedRouteId = r.id;
          renderLeftPanel();
          syncMapGraphics();
        })
        .addTo(map);
      mapLayers.push(line);

      if (isSelected) {
        (r.stops || []).forEach((s, idx) => {
          const m = L.marker([s.lat, s.lng], {
            icon: L.divIcon({
              className: '',
              html: `<div class="stop-badge-num">${idx + 1}</div>`,
              iconSize: [24, 24],
              iconAnchor: [12, 12],
            }),
          })
            .bindTooltip(`${idx + 1}. ${s.name}`, { permanent: false, direction: 'top' })
            .addTo(map);
          mapLayers.push(m);
        });
        map.fitBounds(line.getBounds(), { padding: [48, 48] });
      }
    });

    // Live P2P Shuttles & Waiting Commuters overlay on Operations Map
    (telemetry.shuttles || []).forEach(s => {
      const m = L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: '',
          html: '<div class="admin-live-shuttle-dot"></div>',
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        }),
        zIndexOffset: 900,
      })
        .bindTooltip(`Shuttle: ${s.name} (${s.vehicleNumber}) • ${s.seatsFree ?? 3} seats`, { direction: 'top' })
        .addTo(map);
      mapLayers.push(m);
    });

    (telemetry.waitRequests || []).forEach(w => {
      const m = L.marker([w.lat, w.lng], {
        icon: L.divIcon({
          className: '',
          html: '<div class="admin-live-wait-dot"></div>',
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        }),
        zIndexOffset: 950,
      })
        .bindTooltip(`Waiting: ${w.passengerName} @ ${w.pickupStop}`, { direction: 'top' })
        .addTo(map);
      mapLayers.push(m);
    });
  } else {
    // Editor canvas preview
    const previewPts = roadPath.length >= 2 ? roadPath : stops.map(s => [s.lat, s.lng]);
    if (previewPts.length >= 2) {
      const line = L.polyline(previewPts, {
        color: roadPath.length >= 2 ? (formState.color || '#22A147') : '#666666',
        weight: roadPath.length >= 2 ? 5 : 3,
        dashArray: roadPath.length >= 2 ? null : '6 5',
      }).addTo(map);
      mapLayers.push(line);
    }
    stops.forEach((s, idx) => {
      const m = L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: '',
          html: `<div class="stop-badge-num">${idx + 1}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      })
        .bindTooltip(`${idx + 1}. ${s.name}`, { direction: 'top' })
        .addTo(map);
      mapLayers.push(m);
    });
  }
}

function renderDashboard() {
  const root = document.getElementById('admin-root');
  const activeCount = routes.filter(r => r.is_active !== 0).length;
  const totalStops = routes.reduce((acc, r) => acc + (r.stops?.length || 0), 0);
  const liveShuttles = healthStats?.realtime?.activeShuttles ?? 0;
  const waitingCommuters = healthStats?.realtime?.activeWaitRequests ?? 0;

  root.innerHTML = `
    <div class="admin-shell">
      <header class="admin-topbar">
        <div class="topbar-left">
          <div class="topbar-logo">CHALO OPS</div>
          <div class="topbar-title">
            <h1>Union &amp; Corridor Admin Portal</h1>
            <p>Manage verified corridors, road snapping, and live telemetry</p>
          </div>
        </div>
        <div class="topbar-actions">
          <button class="btn-outline" id="btn-refresh-ops">Refresh Stats</button>
          <a href="/" target="_blank" class="btn-outline">Open Commuter App</a>
          <button class="btn-yellow" id="btn-new-corridor">+ New Corridor</button>
          <button class="btn-outline" id="btn-admin-logout" style="color:var(--danger);">Lock</button>
        </div>
      </header>

      <section class="kpi-strip">
        <div class="kpi-card">
          <span class="kpi-lbl">Corridors</span>
          <span class="kpi-val">${activeCount} / ${routes.length}</span>
          <span class="kpi-sub">Active / Total Configured</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-lbl">Mapped Stops</span>
          <span class="kpi-val">${totalStops}</span>
          <span class="kpi-sub">Indexed Across Ahmedabad</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-lbl">Live Shuttles (RAM)</span>
          <span class="kpi-val">${liveShuttles}</span>
          <span class="kpi-sub">${waitingCommuters} Commuters Waiting</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-lbl">Street Engine</span>
          <span class="kpi-val" style="font-size:1.05rem;">${healthStats?.streetRouting?.enabled ? 'Valhalla + OSRM' : 'Fallback'}</span>
          <span class="kpi-sub">Route-Only SQLite (Zero PII)</span>
        </div>
      </section>

      <main class="admin-workspace">
        <aside class="left-panel">
          <div class="panel-tabs">
            <button class="panel-tab ${activeTab === 'directory' ? 'active' : ''}" id="tab-directory">Directory (${routes.length})</button>
            <button class="panel-tab ${activeTab === 'editor' ? 'active' : ''}" id="tab-editor">${editingId ? 'Edit Corridor' : 'Publish Corridor'}</button>
          </div>
          <div class="panel-body" id="admin-left-body"></div>
        </aside>

        <section class="right-map-card">
          <div class="map-toolbar">
            <span class="map-toolbar-hint" id="map-toolbar-hint">
              ${activeTab === 'directory' ? 'Click any corridor card or polyline to inspect stops & geometry' : 'Click on map to add numbered stops sequentially'}
            </span>
            <div class="map-toolbar-btns" id="map-toolbar-btns"></div>
          </div>
          <div id="admin-leaflet-map"></div>
        </section>
      </main>
    </div>
  `;

  document.getElementById('btn-refresh-ops')?.addEventListener('click', loadInitialData);
  document.getElementById('btn-admin-logout')?.addEventListener('click', () => {
    sessionStorage.removeItem(KEY_STORAGE);
    adminKey = '';
    renderAuthGate();
  });
  document.getElementById('tab-directory')?.addEventListener('click', () => {
    activeTab = 'directory';
    renderDashboard();
  });
  document.getElementById('tab-editor')?.addEventListener('click', () => {
    activeTab = 'editor';
    renderDashboard();
  });
  document.getElementById('btn-new-corridor')?.addEventListener('click', () => {
    editingId = null;
    formState = createBlankForm();
    stops = [];
    roadPath = [];
    drawingMode = 'stops';
    activeTab = 'editor';
    renderDashboard();
  });

  // Init or re-attach Leaflet map safely
  setTimeout(() => {
    const mapEl = document.getElementById('admin-leaflet-map');
    if (mapEl && typeof L !== 'undefined') {
      if (map) { try { map.remove(); } catch {} map = null; }
      map = L.map(mapEl).setView([23.0339, 72.5562], 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap • Valhalla',
      }).addTo(map);

      map.on('click', (e) => {
        if (activeTab !== 'editor') return;
        const { lat, lng } = e.latlng;
        if (drawingMode === 'stops') {
          const n = stops.length + 1;
          stops.push({ name: `Stop ${n}`, lat, lng, distance_label: `${(n - 1) * 4} min` });
          roadPath = []; // clear stale path so stops or new snap controls preview
        } else {
          roadPath.push([lat, lng]);
        }
        renderLeftPanel();
        renderMapToolbar();
        syncMapGraphics();
      });

      syncMapGraphics();
    }
  }, 40);

  renderLeftPanel();
  renderMapToolbar();
}

function renderMapToolbar() {
  const box = document.getElementById('map-toolbar-btns');
  const hint = document.getElementById('map-toolbar-hint');
  if (!box || !hint) return;

  const jumpHtml = `
    <div class="admin-jump-wrap">
      <input type="text" id="admin-jump-q" class="admin-jump-input" placeholder="Jump map to area..." />
      <button class="btn-outline" id="btn-admin-jump">Go</button>
    </div>
  `;

  if (activeTab === 'directory') {
    hint.textContent = 'Click a corridor or live dot on map to inspect';
    box.innerHTML = `${jumpHtml}<button class="btn-outline" id="btn-fit-all">Reset City View</button>`;
    box.querySelector('#btn-fit-all')?.addEventListener('click', () => {
      if (map) map.setView([23.0339, 72.5562], 13);
    });
  } else {
    hint.textContent =
      drawingMode === 'stops'
        ? `Click map to place Stop #${stops.length + 1}`
        : 'Click map points to manually override road curve';
    box.innerHTML = `
      ${jumpHtml}
      <div class="mode-pill-group">
        <button class="mode-pill ${drawingMode === 'stops' ? 'active' : ''}" id="t-mode-stops">Place Stops</button>
        <button class="mode-pill ${drawingMode === 'curve' ? 'active' : ''}" id="t-mode-curve">Custom Curve</button>
      </div>
      <button class="btn-yellow" id="btn-admin-snap" ${stops.length < 2 ? 'disabled' : ''}>Snap to Roads (Valhalla)</button>
      <button class="btn-outline" id="btn-admin-undo">Undo</button>
    `;

    box.querySelector('#t-mode-stops')?.addEventListener('click', () => {
      drawingMode = 'stops';
      renderMapToolbar();
    });
  }

  async function runAreaJump() {
    const q = box.querySelector('#admin-jump-q')?.value?.trim();
    if (!q || !map) return;
    try {
      const res = await api.searchPlaces(q, true);
      const hit = res?.places?.[0];
      if (hit) {
        map.flyTo([hit.lat, hit.lng], 15, { duration: 0.6 });
        showToast(`Centered on ${hit.name}`);
      } else {
        showToast('Area not found in Ahmedabad');
      }
    } catch {
      showToast('Area lookup failed');
    }
  }
  box.querySelector('#btn-admin-jump')?.addEventListener('click', runAreaJump);
  box.querySelector('#admin-jump-q')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runAreaJump();
    }
  });

  if (activeTab !== 'editor') return;
  {
    box.querySelector('#t-mode-curve')?.addEventListener('click', () => {
      drawingMode = 'curve';
      renderMapToolbar();
    });
    box.querySelector('#btn-admin-undo')?.addEventListener('click', () => {
      if (drawingMode === 'curve' && roadPath.length > 0) roadPath.pop();
      else if (stops.length > 0) stops.pop();
      renderLeftPanel();
      renderMapToolbar();
      syncMapGraphics();
    });
    box.querySelector('#btn-admin-snap')?.addEventListener('click', async () => {
      if (stops.length < 2) return;
      const btn = box.querySelector('#btn-admin-snap');
      btn.disabled = true;
      btn.textContent = 'Snapping...';
      try {
        const res = await api.snapRoadPath(
          stops.map(s => [s.lat, s.lng]),
          formState.mode === 'metro' ? 'auto' : 'auto'
        );
        if (Array.isArray(res?.path) && res.path.length >= 2) {
          roadPath = res.path;
          syncMapGraphics();
          if (map) map.fitBounds(L.polyline(roadPath).getBounds(), { padding: [45, 45] });
          showToast(`Snapped ${roadPath.length} points via ${res.provider || 'Valhalla'}`);
        }
      } catch {
        showToast('Road snap failed; using straight stops fallback');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Snap to Roads (Valhalla)';
      }
    });
  }
}

function renderLeftPanel() {
  const body = document.getElementById('admin-left-body');
  if (!body) return;

  if (activeTab === 'directory') {
    const unionOptions = ['all', ...new Set([...PRESET_UNIONS, ...routes.map(r => r.union_name).filter(Boolean)])];
    const filtered = routes.filter(r => {
      const uMatch = selectedUnionFilter === 'all' || r.union_name === selectedUnionFilter;
      const q = searchText.trim().toLowerCase();
      const tMatch = !q || r.name.toLowerCase().includes(q) || (r.union_name || '').toLowerCase().includes(q);
      return uMatch && tMatch;
    });

    body.innerHTML = `
      <div class="dir-filters">
        <input type="text" id="dir-search" class="input-field" value="${searchText}" placeholder="Search corridors or unions..." />
        <select id="dir-union" class="input-field">
          ${unionOptions.map(u => `<option value="${u}" ${selectedUnionFilter === u ? 'selected' : ''}>${u === 'all' ? 'All Auto Unions' : u}</option>`).join('')}
        </select>
      </div>

      ${filtered.length === 0 ? `
        <div style="padding:18px;text-align:center;color:var(--text-sec);font-size:0.86rem;background:var(--bg);border-radius:12px;">
          <div>${routes.length === 0 ? 'No corridors published yet.' : 'No corridors match this filter.'}</div>
          ${routes.length === 0 ? `<button class="btn-primary" style="margin-top:10px;" id="btn-empty-create">+ Publish First Corridor</button>` : ''}
        </div>
      ` : ''}

      ${filtered.map(r => {
        const isActive = r.is_active !== 0;
        const isConfirming = pendingDeleteId === r.id;
        return `
          <div class="corridor-admin-card ${inspectedRouteId === r.id ? 'selected' : ''} ${!isActive ? 'paused' : ''}" data-card-id="${r.id}">
            <div class="cac-top">
              <div>
                <div class="cac-title">${r.name}</div>
                <div class="cac-meta">${r.union_name || 'Ahmedabad Auto Union'} • ₹${r.fare} • ${(r.stops || []).length} stops • ${r.distance} km</div>
              </div>
              <span class="status-pill ${isActive ? 'active' : 'paused'}">${isActive ? 'ACTIVE' : 'PAUSED'}</span>
            </div>
            <div class="cac-actions">
              <button class="mini-btn" data-inspect="${r.id}">Inspect Map</button>
              <button class="mini-btn" data-edit="${r.id}">Edit</button>
              <button class="mini-btn" data-toggle="${r.id}">${isActive ? 'Pause' : 'Activate'}</button>
              <button class="mini-btn ${isConfirming ? 'confirm' : 'danger'}" data-delete="${r.id}">${isConfirming ? 'Confirm Delete?' : 'Delete'}</button>
            </div>
          </div>
        `;
      }).join('')}
    `;

    body.querySelector('#dir-search')?.addEventListener('input', (e) => {
      searchText = e.target.value;
      renderLeftPanel();
    });
    body.querySelector('#dir-union')?.addEventListener('change', (e) => {
      selectedUnionFilter = e.target.value;
      renderLeftPanel();
    });
    body.querySelector('#btn-empty-create')?.addEventListener('click', () => {
      editingId = null;
      formState = createBlankForm();
      stops = [];
      roadPath = [];
      drawingMode = 'stops';
      activeTab = 'editor';
      renderDashboard();
    });
    body.querySelectorAll('[data-inspect]').forEach(btn => {
      btn.addEventListener('click', () => {
        inspectedRouteId = Number(btn.dataset.inspect);
        pendingDeleteId = null;
        renderLeftPanel();
        syncMapGraphics();
      });
    });
    body.querySelectorAll('[data-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        const found = routes.find(r => r.id === Number(btn.dataset.edit));
        if (!found) return;
        editingId = found.id;
        const isPreset = PRESET_UNIONS.includes(found.union_name);
        formState = {
          name: found.name,
          union_name: isPreset ? found.union_name : '__custom__',
          customUnion: isPreset ? '' : found.union_name || '',
          mode: found.mode || 'shuttle',
          fare: found.fare || 10,
          duration: found.duration || '15 min',
          frequency_min: found.frequency_min || 6,
          color: found.color || '#22A147',
        };
        stops = (found.stops || []).map(s => ({ ...s }));
        roadPath = (found.path || []).map(p => [...p]);
        drawingMode = 'stops';
        activeTab = 'editor';
        renderDashboard();
      });
    });
    body.querySelectorAll('[data-toggle]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const r = routes.find(x => x.id === Number(btn.dataset.toggle));
        if (!r) return;
        const nextActive = r.is_active === 0 ? 1 : 0;
        await api.updateRoute(r.id, { is_active: nextActive }, adminKey);
        showToast(nextActive ? 'Corridor activated' : 'Corridor paused');
        await loadInitialData();
      });
    });
    body.querySelectorAll('[data-delete]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.delete);
        if (pendingDeleteId !== id) {
          pendingDeleteId = id;
          renderLeftPanel();
          return;
        }
        await api.deleteRoute(id, adminKey);
        pendingDeleteId = null;
        showToast('Corridor removed');
        await loadInitialData();
      });
    });
  } else {
    // Editor Form
    body.innerHTML = `
      <div>
        <label class="form-label" for="ed-union">ASSIGNED UNION</label>
        <select id="ed-union" class="input-field">
          ${PRESET_UNIONS.map(u => `<option value="${u}" ${formState.union_name === u ? 'selected' : ''}>${u}</option>`).join('')}
          <option value="__custom__" ${formState.union_name === '__custom__' ? 'selected' : ''}>+ Custom Union Name...</option>
        </select>
      </div>

      ${formState.union_name === '__custom__' ? `
        <div>
          <label class="form-label" for="ed-custom-union">CUSTOM UNION NAME</label>
          <input id="ed-custom-union" class="input-field" value="${formState.customUnion}" placeholder="e.g. South Bopal Auto Sangh" />
        </div>
      ` : ''}

      <div>
        <label class="form-label" for="ed-name">CORRIDOR NAME</label>
        <input id="ed-name" class="input-field" value="${formState.name}" placeholder="e.g. Navrangpura to Bopal" />
      </div>

      <div class="form-row-2">
        <div>
          <label class="form-label" for="ed-fare">FIXED FARE (₹)</label>
          <input id="ed-fare" type="number" min="1" class="input-field" value="${formState.fare}" />
        </div>
        <div>
          <label class="form-label" for="ed-freq">HEADWAY (MIN)</label>
          <input id="ed-freq" type="number" min="1" class="input-field" value="${formState.frequency_min}" />
        </div>
      </div>

      <div class="form-row-2">
        <div>
          <label class="form-label" for="ed-duration">EST. DURATION</label>
          <input id="ed-duration" class="input-field" value="${formState.duration}" />
        </div>
        <div>
          <label class="form-label" for="ed-mode">TRANSIT MODE</label>
          <select id="ed-mode" class="input-field">
            <option value="shuttle" ${formState.mode === 'shuttle' ? 'selected' : ''}>Shared Shuttle (Active)</option>
            <option value="brts" ${formState.mode === 'brts' ? 'selected' : ''}>BRTS (Future Flagged)</option>
            <option value="metro" ${formState.mode === 'metro' ? 'selected' : ''}>Metro (Future Flagged)</option>
          </select>
        </div>
      </div>

      <div>
        <label class="form-label">CORRIDOR MAP COLOR</label>
        <div class="color-swatches">
          ${ROUTE_COLORS.map(c => `
            <button type="button" class="color-swatch-btn ${formState.color === c ? 'active' : ''}" data-swatch="${c}" style="background:${c};" aria-label="Color ${c}"></button>
          `).join('')}
        </div>
      </div>

      <div>
        <label class="form-label">ORDERED CORRIDOR STOPS (${stops.length})</label>
        <div class="stop-editor-list">
          ${stops.length === 0 ? `<div style="font-size:0.82rem;color:var(--text-sec);padding:8px;background:var(--bg);border-radius:10px;">Click the map on the right to place at least 2 stops.</div>` : ''}
          ${stops.map((st, idx) => `
            <div class="stop-editor-row">
              <span class="stop-badge-num">${idx + 1}</span>
              <input class="input-field stop-ed-name" data-idx="${idx}" value="${st.name}" style="padding:6px 9px;" />
              <button class="mini-btn danger" data-rm-stop="${idx}">Remove</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div style="display:flex;gap:8px;margin-top:4px;">
        <button class="btn-primary" style="flex:1;justify-content:center;" id="btn-ed-save" ${stops.length < 2 ? 'disabled' : ''}>
          ${editingId ? 'Save Changes' : 'Publish Union Corridor'}
        </button>
        ${editingId ? `<button class="btn-outline" id="btn-ed-cancel">Cancel</button>` : ''}
      </div>
    `;

    body.querySelector('#ed-union')?.addEventListener('change', (e) => {
      formState.union_name = e.target.value;
      renderLeftPanel();
    });
    body.querySelector('#ed-custom-union')?.addEventListener('input', (e) => { formState.customUnion = e.target.value; });
    body.querySelector('#ed-name')?.addEventListener('input', (e) => { formState.name = e.target.value; });
    body.querySelector('#ed-fare')?.addEventListener('input', (e) => { formState.fare = Number(e.target.value) || 10; });
    body.querySelector('#ed-freq')?.addEventListener('input', (e) => { formState.frequency_min = Number(e.target.value) || 6; });
    body.querySelector('#ed-duration')?.addEventListener('input', (e) => { formState.duration = e.target.value; });
    body.querySelector('#ed-mode')?.addEventListener('change', (e) => { formState.mode = e.target.value; });
    body.querySelectorAll('[data-swatch]').forEach(btn => {
      btn.addEventListener('click', () => {
        formState.color = btn.dataset.swatch;
        body.querySelectorAll('[data-swatch]').forEach(b => b.classList.toggle('active', b === btn));
        syncMapGraphics();
      });
    });

    body.querySelectorAll('.stop-ed-name').forEach(inp => {
      inp.addEventListener('input', (e) => {
        stops[Number(e.target.dataset.idx)].name = e.target.value;
      });
    });

    body.querySelectorAll('[data-rm-stop]').forEach(btn => {
      btn.addEventListener('click', () => {
        stops.splice(Number(btn.dataset.rmStop), 1);
        roadPath = [];
        renderLeftPanel();
        renderMapToolbar();
        syncMapGraphics();
      });
    });

    body.querySelector('#btn-ed-cancel')?.addEventListener('click', () => {
      editingId = null;
      activeTab = 'directory';
      renderDashboard();
    });

    body.querySelector('#btn-ed-save')?.addEventListener('click', async () => {
      const union_name = formState.union_name === '__custom__' ? formState.customUnion.trim() : formState.union_name;
      if (!formState.name.trim() || !union_name || stops.length < 2) {
        showToast('Corridor name, union, and 2+ stops required');
        return;
      }

      const saveBtn = body.querySelector('#btn-ed-save');
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';

      try {
        let finalPath = roadPath;
        if (!Array.isArray(finalPath) || finalPath.length < 2) {
          const snapped = await api.snapRoadPath(stops.map(s => [s.lat, s.lng]), 'auto').catch(() => null);
          finalPath = snapped?.path?.length >= 2 ? snapped.path : stops.map(s => [s.lat, s.lng]);
        }
        const distance = calcDistanceKm(finalPath);
        const payload = {
          name: formState.name.trim(),
          union_name,
          fare: Number(formState.fare) || 10,
          frequency_min: Number(formState.frequency_min) || 6,
          duration: formState.duration.trim() || '15 min',
          mode: formState.mode || 'shuttle',
          color: formState.color || '#22A147',
          distance,
          stops,
          path: finalPath,
        };

        if (editingId) {
          await api.updateRoute(editingId, payload, adminKey);
          showToast('Corridor updated!');
        } else {
          await api.createRoute(payload, adminKey);
          showToast('New corridor published!');
        }
        editingId = null;
        activeTab = 'directory';
        await loadInitialData();
      } catch (err) {
        showToast(err.message);
        saveBtn.disabled = false;
        saveBtn.textContent = editingId ? 'Save Changes' : 'Publish Union Corridor';
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (adminKey) loadInitialData();
  else renderAuthGate();
});
