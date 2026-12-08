// P04 Explore Home Map, P05 Route Finder & Breakdown, P06 Expanded Corridor & Live Shuttles
import { icons } from '../utils/icons.js';
import { router } from '../utils/router.js';
import { locationService } from '../services/location.js';
import { api } from '../api.js';
import { openDrawer, createDrawer } from '../components/drawer.js';
import { realtime } from '../services/realtime.js';
import { FEATURES } from '../config/features.js';
import { showToast } from '../utils/toast.js';

const DEMO_DRIVERS = [
  { name: 'Rameshbhai Patel', vehicleNumber: 'GJ 01 BX 1234', rating: 4.8, totalRides: 1580 },
  { name: 'Mahesh K.', vehicleNumber: 'GJ 01 AZ 8812', rating: 4.6, totalRides: 940 },
  { name: 'Sureshbhai', vehicleNumber: 'GJ 01 CK 5678', rating: 4.7, totalRides: 1210 },
  { name: 'Vikram Singh', vehicleNumber: 'GJ 01 MT 4321', rating: 4.9, totalRides: 2140 },
];

const EXPLORE_QUICK_HUBS = [
  { name: 'Iskcon', query: 'Iskcon Temple' },
  { name: 'Thaltej', query: 'Thaltej' },
  { name: 'Navrangpura', query: 'Navrangpura' },
  { name: 'Paldi', query: 'Paldi' },
  { name: 'Satellite Rd', query: 'Satellite Road' },
];

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatMeters(m) {
  if (m < 1000) return `${Math.round(m)}m`;
  return `${(m / 1000).toFixed(1)} km`;
}

function getTurnIcon(turn) {
  switch (turn) {
    case 'left':
    case 'sharp-left':
      return icons.turnLeft;
    case 'slight-left':
      return icons.turnSlightLeft;
    case 'right':
    case 'sharp-right':
      return icons.turnRight;
    case 'slight-right':
      return icons.turnSlightRight;
    case 'uturn':
      return icons.turnUturn;
    case 'arrive':
      return icons.locationPinFilled;
    default:
      return icons.turnStraight;
  }
}

function nearestRouteDistanceM(lat, lng, route) {
  const pts = route.path && route.path.length ? route.path : (route.stops || []).map(s => [s.lat, s.lng]);
  let minD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = haversineMeters(lat, lng, pts[i][0], pts[i][1]);
    if (d < minD) minD = d;
  }
  return minD === Infinity ? 9999 : Math.round(minD);
}

function nearestStopInfo(lat, lng, route, fallbackDistM) {
  const stops = route.stops || [];
  if (stops.length === 0) {
    const min = fallbackDistM <= 40 ? 0 : Math.max(1, Math.round(fallbackDistM / 78));
    return { stopName: route.name.split(' to ')[0], walkMin: min };
  }
  let best = stops[0];
  let bestD = Infinity;
  for (const s of stops) {
    const d = haversineMeters(lat, lng, s.lat, s.lng);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  const effectiveM = Math.min(fallbackDistM, bestD);
  const walkMin = effectiveM <= 40 ? 0 : Math.max(1, Math.round(effectiveM / 78));
  return { stopName: best.name, walkMin };
}

export function createMapScreen(initialParams = {}) {
  const screen = document.createElement('div');
  screen.className = 'screen map-screen';
  screen.id = 'map-screen';

  screen.innerHTML = `
    <div id="map-container" style="width:100%;height:100%;z-index:1;"></div>

    <div class="map-header" id="map-top-bar">
      <button class="hdr-circle-btn" id="btn-map-menu" aria-label="Open menu">
        ${icons.menu}
      </button>

      <div class="city-pill" id="btn-city-pill">
        <span class="city-pin-dot">${icons.locationPinFilled}</span>
        <span>Ahmedabad</span>
      </div>

      <button class="btn-locate" id="btn-map-recenter" aria-label="Recenter map">
        ${icons.gps}
      </button>
    </div>

    <div class="map-osm-badge">© OpenStreetMap • Valhalla</div>

    <div class="pin-mode-banner" id="pin-mode-banner" style="display:none;">
      <span>Tap anywhere on map to mark destination</span>
      <button id="btn-cancel-pin-mode">Cancel</button>
    </div>

    <div class="bottom-sheet passenger-sheet" id="passenger-sheet">
      <button class="bottom-sheet-handle" id="sheet-toggle" aria-label="Collapse or expand sheet">
        ${icons.chevronDown}
      </button>
      <div class="bottom-sheet-content" id="sheet-content">
        <div class="loading-box"><div class="map-loading-spinner"></div><p>Loading Ahmedabad corridors...</p></div>
      </div>
    </div>
  `;

  let map = null;
  let userMarker = null;
  let corridorLayers = [];
  let planLayers = [];
  let shuttleEntries = []; // { route, marker, pathIndex, isLivePeer }
  let miniMaps = [];
  let routesData = [];
  let viewMode = 'explore'; // 'explore' | 'finder' | 'corridor'
  let activeCorridor = null;
  let activePreference = initialParams.preference || 'best';
  let activeDestination = initialParams.destination || null;
  let activePlanData = initialParams.planData || null;
  let isPinMode = false;
  let demoTick = 0;
  let demoTimer = null;
  let unsubRealtime = null;

  function syncSheetArrow() {
    const sheet = screen.querySelector('#passenger-sheet');
    const toggle = screen.querySelector('#sheet-toggle');
    if (!sheet || !toggle) return;
    const isCollapsed = sheet.classList.contains('collapsed');
    toggle.innerHTML = isCollapsed ? icons.chevronUp : icons.chevronDown;
    toggle.setAttribute('aria-label', isCollapsed ? 'Expand routes sheet' : 'Collapse routes sheet');
  }

  function ensureSheetExpanded() {
    const sheet = screen.querySelector('#passenger-sheet');
    if (sheet && sheet.classList.contains('collapsed')) {
      sheet.classList.remove('collapsed');
      syncSheetArrow();
    }
  }

  function cleanupMapState() {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    if (unsubRealtime) { unsubRealtime(); unsubRealtime = null; }
    miniMaps.forEach(m => { try { m.remove(); } catch {} });
    miniMaps = [];
    if (map) { try { map.remove(); } catch {} map = null; }
  }

  function clearLayers(list) {
    list.forEach(l => { try { if (map) map.removeLayer(l); } catch {} });
    list.length = 0;
  }

  function getShuttlesForRoute(route, tickOffset = 0) {
    const livePeers = realtime.getLiveShuttles(route.id);
    if (livePeers.length > 0) {
      return livePeers.map((p, idx) => ({
        isLivePeer: true,
        peerId: p.peerId,
        name: p.name,
        vehicleNumber: p.vehicleNumber,
        seatsFree: p.seatsFree !== undefined ? Number(p.seatsFree) : 3,
        lat: p.lat,
        lng: p.lng,
        heading: p.heading || 0,
        etaMin: Math.max(1, Math.round(haversineMeters(
          locationService.getPosition().lat,
          locationService.getPosition().lng,
          p.lat,
          p.lng
        ) / 360)),
        rating: 4.8,
        idx,
      }));
    }

    if (!FEATURES.DEMO_SIMULATED_SHUTTLES) return [];
    const pts = route.path && route.path.length > 2 ? route.path : (route.stops || []).map(s => [s.lat, s.lng]);
    if (pts.length === 0) return [];
    const baseDriver = DEMO_DRIVERS[(route.id - 1) % DEMO_DRIVERS.length];
    const altDriver = DEMO_DRIVERS[route.id % DEMO_DRIVERS.length];
    const idx1 = (Math.floor(pts.length * 0.22) + tickOffset) % pts.length;
    const idx2 = (Math.floor(pts.length * 0.65) + tickOffset) % pts.length;
    const p1 = pts[idx1];
    const p2 = pts[idx2];
    return [
      {
        isLivePeer: false,
        name: baseDriver.name,
        vehicleNumber: baseDriver.vehicleNumber,
        lat: p1[0],
        lng: p1[1],
        pathIndex: idx1,
        etaMin: 3,
        rating: baseDriver.rating,
        idx: 0,
      },
      {
        isLivePeer: false,
        name: altDriver.name,
        vehicleNumber: altDriver.vehicleNumber,
        lat: p2[0],
        lng: p2[1],
        pathIndex: idx2,
        etaMin: 8,
        rating: altDriver.rating,
        idx: 1,
      },
    ];
  }

  function renderCorridorPolylines(highlightRouteId = null) {
    if (!map) return;
    clearLayers(corridorLayers);

    routesData.forEach(route => {
      if (!route.path || route.path.length < 2) return;
      const isHighlight = highlightRouteId && String(highlightRouteId) === String(route.id);
      const line = L.polyline(route.path, {
        color: isHighlight ? '#187C35' : (route.color || '#22A147'),
        weight: isHighlight ? 5.5 : highlightRouteId ? 2.5 : 4,
        opacity: highlightRouteId && !isHighlight ? 0.28 : 0.88,
      }).addTo(map);
      line.on('click', () => openCorridor(route));
      corridorLayers.push(line);
    });
  }

  function renderShuttleMarkers(targetRoute = null) {
    if (!map) return;
    shuttleEntries.forEach(e => { try { map.removeLayer(e.marker); } catch {} });
    shuttleEntries = [];
    const routesToShow = targetRoute ? [targetRoute] : routesData;

    routesToShow.forEach(route => {
      const shuttles = getShuttlesForRoute(route, demoTick);
      shuttles.forEach(sh => {
        const iconHtml = `
          <div class="shuttle-map-pin ${sh.isLivePeer ? 'live-peer' : ''}" title="${sh.name} (${sh.vehicleNumber})">
            ${icons.shuttleMini}
            ${targetRoute ? `<span class="shuttle-pin-eta">${sh.etaMin}m</span>` : ''}
          </div>
        `;
        const marker = L.marker([sh.lat, sh.lng], {
          icon: L.divIcon({
            className: '',
            html: iconHtml,
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          }),
          zIndexOffset: sh.isLivePeer ? 600 : 400,
        }).addTo(map);
        marker.on('click', () => router.navigate('trip', { route, shuttle: sh }));
        shuttleEntries.push({ route, marker, pathIndex: sh.pathIndex || 0, isLivePeer: sh.isLivePeer });
      });
    });
  }

  function updateTopBarForMode() {
    const menuBtn = screen.querySelector('#btn-map-menu');
    if (!menuBtn) return;
    if (viewMode === 'corridor' || viewMode === 'finder') {
      menuBtn.innerHTML = icons.arrowLeft;
      menuBtn.setAttribute('aria-label', 'Back to all routes');
    } else {
      menuBtn.innerHTML = icons.menu;
      menuBtn.setAttribute('aria-label', 'Open menu');
    }
  }

  // ========= MODE 1: EXPLORE HOME (P04) =========
  function renderExploreSheet() {
    viewMode = 'explore';
    activeCorridor = null;
    updateTopBarForMode();
    ensureSheetExpanded();
    realtime.subscribe('all');
    clearLayers(planLayers);
    renderCorridorPolylines(null);
    renderShuttleMarkers(null);

    const content = screen.querySelector('#sheet-content');
    const pos = locationService.getPosition();

    miniMaps.forEach(m => { try { m.remove(); } catch {} });
    miniMaps = [];

    const sorted = [...routesData].sort(
      (a, b) => nearestRouteDistanceM(pos.lat, pos.lng, a) - nearestRouteDistanceM(pos.lat, pos.lng, b)
    );

    content.innerHTML = `
      <div class="search-trigger-wrap">
        <div class="where-search-pill">
          <span class="where-icon">${icons.search}</span>
          <input type="text" id="dest-search-input" class="where-input" placeholder="Where do you want to go?" autocomplete="off" />
          <button class="pin-dest-btn" id="btn-toggle-pin" title="Pick destination on map">
            <span class="pin-btn-ico">${icons.locationPinFilled}</span>
            <span>Pin</span>
          </button>
        </div>
        <div class="explore-quick-hubs" id="explore-quick-hubs">
          ${EXPLORE_QUICK_HUBS.map((h, i) => `
            <button class="explore-hub-chip" data-hub-idx="${i}">${h.name}</button>
          `).join('')}
        </div>
        <div class="place-autocomplete" id="place-autocomplete" style="display:none;"></div>
      </div>

      <div class="sheet-section-hdr">
        <h2>Nearby Shuttle Corridors</h2>
        <span class="badge-green-soft">${sorted.length} Active</span>
      </div>

      <div class="corridor-cards-list" id="corridor-cards-list">
        ${sorted.map(route => {
          const liveCount = realtime.getLiveShuttles(route.id).length;
          const activeLabel = liveCount > 0
            ? `${liveCount} Live Driver${liveCount > 1 ? 's' : ''}`
            : `2 Shuttles • Every ${route.frequency_min || 6} min`;
          const walkM = nearestRouteDistanceM(pos.lat, pos.lng, route);
          const stopInfo = nearestStopInfo(pos.lat, pos.lng, route, walkM);
          const walkStr = stopInfo.walkMin === 0 ? 'At stop' : `${stopInfo.walkMin} min walk (${formatMeters(walkM)})`;
          return `
            <div class="route-card-v2 route-card-compact" data-route-id="${route.id}">
              <div class="rc-compact-left">
                <div class="rc-top-row">
                  <span class="rc-fare-pill">₹${route.fare}</span>
                  <span class="rc-name">${route.name}</span>
                </div>
                <div class="rc-board-hint">${walkStr} • Board ${stopInfo.stopName}</div>
                <div class="rc-bottom-row">
                  <span class="rc-live-status"><span class="live-dot-tiny"></span>${activeLabel}</span>
                  <span class="rc-meta-dist">${route.distance} km</span>
                </div>
              </div>
              <div class="rc-compact-right">
                <div class="rc-minimap rc-minimap-compact" id="minimap-${route.id}"></div>
                <span class="rc-compact-chev">${icons.chevronRight}</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    setTimeout(() => {
      sorted.forEach(route => {
        const el = content.querySelector(`#minimap-${route.id}`);
        if (!el || typeof L === 'undefined' || !route.path?.length) return;
        const mm = L.map(el, {
          zoomControl: false, attributionControl: false,
          dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
          touchZoom: false, boxZoom: false, keyboard: false,
        });
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(mm);
        const line = L.polyline(route.path, { color: route.color || '#22A147', weight: 4 }).addTo(mm);
        mm.fitBounds(line.getBounds(), { padding: [8, 8] });
        miniMaps.push(mm);
      });
    }, 60);

    const searchInput = content.querySelector('#dest-search-input');
    const autoBox = content.querySelector('#place-autocomplete');
    let searchTimer = null;

    async function loadSuggestions(q) {
      try {
        const data = await api.searchPlaces(q, true);
        const places = data.places || [];
        if (places.length === 0) {
          autoBox.style.display = 'none';
          return;
        }
        autoBox.style.display = 'block';
        autoBox.innerHTML = places.map((p, idx) => `
          <button class="place-item" data-idx="${idx}">
            <span class="place-item-icon">${icons.locationPinFilled}</span>
            <span class="place-item-text">
              <strong>${p.name}</strong>
              ${p.fullName ? `<small>${p.fullName}</small>` : ''}
            </span>
            <span class="place-item-kind">${p.kind === 'stop' ? 'Shuttle Stop' : 'Place'}</span>
          </button>
        `).join('');

        autoBox.querySelectorAll('.place-item').forEach(btn => {
          btn.addEventListener('click', () => {
            const picked = places[Number(btn.dataset.idx)];
            autoBox.style.display = 'none';
            runRouteFinder(picked, activePreference);
          });
        });
      } catch {}
    }

    searchInput?.addEventListener('focus', () => loadSuggestions(searchInput.value));
    searchInput?.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => loadSuggestions(searchInput.value), 200);
    });
    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        autoBox.style.display = 'none';
      } else if (e.key === 'Enter' && searchInput.value.trim()) {
        e.preventDefault();
        autoBox.style.display = 'none';
        const val = searchInput.value.trim();
        const toMatch = val.match(/^(.+?)\s+(?:to|->)\s+(.+)$/i);
        if (toMatch) {
          api.planJourney({ origin: toMatch[1].trim(), destination: toMatch[2].trim(), preference: activePreference })
            .then(planData => runRouteFinder(planData.destination, activePreference, planData))
            .catch(err => showToast(err.message));
        } else {
          runRouteFinder(val, activePreference);
        }
      }
    });

    content.querySelectorAll('.explore-hub-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const hub = EXPLORE_QUICK_HUBS[Number(chip.dataset.hubIdx)];
        if (hub) runRouteFinder(hub.query, activePreference);
      });
    });

    content.querySelector('#btn-toggle-pin')?.addEventListener('click', () => {
      isPinMode = !isPinMode;
      const banner = screen.querySelector('#pin-mode-banner');
      if (banner) banner.style.display = isPinMode ? 'flex' : 'none';
      if (isPinMode) {
        screen.querySelector('#passenger-sheet')?.classList.add('collapsed');
        syncSheetArrow();
        showToast('Tap anywhere on map to set destination');
      }
    });

    content.querySelectorAll('.route-card-v2').forEach(card => {
      card.addEventListener('click', () => {
        const rId = Number(card.dataset.routeId);
        const found = routesData.find(r => r.id === rId);
        if (found) openCorridor(found);
      });
    });
  }

  // ========= MODE 2: ROUTE FINDER & BREAKDOWN (P05) =========
  async function runRouteFinder(destinationInput, preference = 'best', precomputedPlan = null) {
    viewMode = 'finder';
    activeCorridor = null;
    activePreference = preference;
    updateTopBarForMode();
    ensureSheetExpanded();

    const content = screen.querySelector('#sheet-content');
    if (!precomputedPlan) {
      content.innerHTML = `<div class="loading-box"><div class="map-loading-spinner"></div><p>Calculating shortest shuttle breakdown...</p></div>`;
    }

    try {
      const originPos = locationService.getPosition();
      const planData =
        precomputedPlan ||
        (await api.planJourney({
          origin: { name: 'My Location', lat: originPos.lat, lng: originPos.lng },
          destination: destinationInput,
          preference,
        }));

      activePlanData = planData;
      activeDestination = planData.destination;
      renderFinderResults(planData);
      drawPlanOnMap(planData.options?.[0], planData.origin, planData.destination);
    } catch (err) {
      showToast(err.message || 'Could not calculate route to destination');
      renderExploreSheet();
    }
  }

  function drawPlanOnMap(option, origin, dest) {
    if (!map) return;
    clearLayers(corridorLayers);
    clearLayers(planLayers);
    shuttleEntries.forEach(e => { try { map.removeLayer(e.marker); } catch {} });
    shuttleEntries = [];

    const boundsPts = [];
    if (origin) boundsPts.push([origin.lat, origin.lng]);
    if (dest) {
      boundsPts.push([dest.lat, dest.lng]);
      const destM = L.marker([dest.lat, dest.lng], {
        icon: L.divIcon({
          className: '',
          html: `<div>${icons.destPin}</div>`,
          iconSize: [24, 32],
          iconAnchor: [12, 32],
        }),
      }).addTo(map);
      planLayers.push(destM);
    }

    if (option && Array.isArray(option.steps)) {
      option.steps.forEach(step => {
        if ((step.type === 'walk' || step.type === 'transfer') && step.fromPoint && step.toPoint) {
          const walkPts =
            Array.isArray(step.pathSlice) && step.pathSlice.length >= 2
              ? step.pathSlice
              : [step.fromPoint, step.toPoint];

          const walkLine = L.polyline(walkPts, {
            color: '#151515',
            weight: 4,
            dashArray: '5 6',
            lineCap: 'round',
            opacity: 0.85,
          }).addTo(map);
          planLayers.push(walkLine);
          boundsPts.push(...walkPts);

          // Highlight key street turns along the walking path
          const keyTurns = (step.maneuvers || []).filter(m => m.point && m.turn !== 'depart' && m.turn !== 'arrive');
          keyTurns.forEach(m => {
            const turnDot = L.circleMarker(m.point, {
              radius: 4.5,
              fillColor: '#FFFFFF',
              color: '#151515',
              weight: 2,
              fillOpacity: 1,
            })
              .bindPopup(`<strong>${m.instruction}</strong>${m.distanceM ? `<br/><span>${m.distanceM} m</span>` : ''}`)
              .addTo(map);
            planLayers.push(turnDot);
          });
        } else if (step.type === 'ride' && Array.isArray(step.pathSlice) && step.pathSlice.length >= 2) {
          const rideLine = L.polyline(step.pathSlice, {
            color: step.color || '#187C35',
            weight: 6,
            opacity: 0.95,
          }).addTo(map);
          planLayers.push(rideLine);
          boundsPts.push(...step.pathSlice);

          [step.pathSlice[0], step.pathSlice[step.pathSlice.length - 1]].forEach((pt, idx) => {
            const dot = L.circleMarker(pt, {
              radius: 6,
              fillColor: idx === 0 ? '#F2EA03' : '#22A147',
              color: '#151515',
              weight: 2,
              fillOpacity: 1,
            }).addTo(map);
            planLayers.push(dot);
          });

          const firstRoute = routesData.find(r => r.id === step.routeId);
          if (firstRoute) renderShuttleMarkers(firstRoute);
        }
      });
    }

    if (boundsPts.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPts), { padding: [48, 48] });
    }
  }

  function renderFinderResults(planData) {
    const content = screen.querySelector('#sheet-content');
    const options = planData.options || [];
    const pref = planData.appliedPreference || activePreference;

    content.innerHTML = `
      <div class="finder-od-card">
        <div class="od-row">
          <span class="od-dot green"></span>
          <span class="od-text">${planData.origin?.name || 'My Location'}</span>
        </div>
        <div class="od-divider"></div>
        <div class="od-row">
          <span class="od-dot red"></span>
          <span class="od-text">${planData.destination?.name || 'Destination'}</span>
          <button class="od-clear-btn" id="btn-finder-clear">Change</button>
        </div>
      </div>

      <div class="filter-chips-bar">
        <button class="filter-chip ${pref === 'best' ? 'active' : ''}" data-pref="best">Shuttle First</button>
        <button class="filter-chip ${pref === 'cheapest' ? 'active' : ''}" data-pref="cheapest">Cheapest ₹</button>
        <button class="filter-chip ${pref === 'fastest' ? 'active' : ''}" data-pref="fastest">Fastest</button>
      </div>

      <div class="sheet-section-hdr">
        <h2>Recommended Breakdown (${options.length})</h2>
        <span class="badge-muted">${planData.streetRouted ? 'Street Turn-by-Turn' : `${formatMeters(planData.directDistanceM || 0)} straight`}</span>
      </div>

      <div class="breakdown-list">
        ${options.length === 0 ? `
          <div class="empty-plan-card">
            No nearby shuttle route found for this pair. Try browsing all corridors or asking Vyara.
          </div>
        ` : options.map((opt, idx) => {
          const walkStart = opt.steps.find(s => s.type === 'walk');
          const rides = opt.steps.filter(s => s.type === 'ride');
          const walkEnd = [...opt.steps].reverse().find(s => s.type === 'walk' && s !== walkStart);

          // Flatten street turn-by-turn steps across walk/transfer legs
          const streetTurns = [];
          (opt.steps || []).forEach(s => {
            if ((s.type === 'walk' || s.type === 'transfer') && Array.isArray(s.maneuvers) && s.maneuvers.length > 0) {
              const tag = s.type === 'transfer' ? 'Transfer' : (s === walkStart ? 'Walk to Pickup' : 'Walk to Drop');
              s.maneuvers.forEach(m => {
                streetTurns.push({ ...m, phaseTag: tag });
              });
            }
          });

          return `
            <div class="breakdown-card ${idx === 0 ? 'top-pick' : ''}" data-opt-idx="${idx}">
              <div class="bd-head">
                <span class="bd-badge">${opt.badge}</span>
                <span class="bd-metrics">${opt.totalDurationMin} min • ₹${opt.totalFareInr}</span>
              </div>
              <div class="bd-title">${opt.title}</div>
              <div class="bd-steps-strip">
                ${walkStart ? `<span class="bd-ico-inline">${icons.walk} Walk ${formatMeters(walkStart.distanceM)}</span><span class="bd-arr">${icons.chevronRight}</span>` : ''}
                ${rides.map(r => `<span class="bd-shuttle-pill">${icons.shuttleMini} ${r.fromLabel} → ${r.toLabel}</span>`).join(`<span class="bd-arr">${icons.chevronRight}</span>`)}
                ${walkEnd ? `<span class="bd-arr">${icons.chevronRight}</span><span class="bd-ico-inline">${icons.walk} Walk ${formatMeters(walkEnd.distanceM)}</span>` : ''}
              </div>
              <div class="bd-sub-steps">
                ${opt.steps.map(s => `<div class="bd-step-line">• ${s.summary}</div>`).join('')}
              </div>
              ${streetTurns.length > 0 ? `
                <button class="tbt-toggle-btn" data-tbt-toggle="${idx}">
                  <span>Turn-by-Turn Street Guide (${streetTurns.length} steps)</span>
                  <span class="tbt-chev">${icons.chevronDown}</span>
                </button>
                <div class="tbt-panel" id="tbt-panel-${idx}" style="display:none;">
                  ${streetTurns.map(m => `
                    <div class="tbt-row" ${Array.isArray(m.point) ? `data-turn-lat="${m.point[0]}" data-turn-lng="${m.point[1]}"` : ''}>
                      <span class="tbt-ico">${getTurnIcon(m.turn)}</span>
                      <div class="tbt-text">
                        <div class="tbt-instr">${m.instruction}</div>
                        <div class="tbt-meta">${m.phaseTag}${m.streetName ? ` • ${m.streetName}` : ''}</div>
                      </div>
                      <span class="tbt-dist">${m.distanceM > 0 ? formatMeters(m.distanceM) : ''}</span>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              <div class="bd-actions">
                <button class="btn-bd-preview" data-preview-idx="${idx}">Preview on Map</button>
                <button class="btn-bd-board" data-board-idx="${idx}">View Live Shuttles</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    content.querySelector('#btn-finder-clear')?.addEventListener('click', () => {
      activeDestination = null;
      activePlanData = null;
      renderExploreSheet();
    });

    content.querySelectorAll('.filter-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const nextPref = chip.dataset.pref;
        if (nextPref && activeDestination) {
          runRouteFinder(activeDestination, nextPref);
        }
      });
    });

    content.querySelectorAll('[data-tbt-toggle]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = btn.dataset.tbtToggle;
        const panel = content.querySelector(`#tbt-panel-${idx}`);
        if (!panel) return;
        const isHidden = panel.style.display === 'none';
        panel.style.display = isHidden ? 'flex' : 'none';
        const chev = btn.querySelector('.tbt-chev');
        if (chev) chev.innerHTML = isHidden ? icons.chevronUp : icons.chevronDown;
        const opt = options[Number(idx)];
        if (isHidden && opt) drawPlanOnMap(opt, planData.origin, planData.destination);
      });
    });

    content.querySelectorAll('.tbt-row[data-turn-lat]').forEach(row => {
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        const lat = Number(row.dataset.turnLat);
        const lng = Number(row.dataset.turnLng);
        if (map && Number.isFinite(lat) && Number.isFinite(lng)) {
          map.flyTo([lat, lng], 17, { duration: 0.45 });
        }
      });
    });

    content.querySelectorAll('[data-preview-idx]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const opt = options[Number(btn.dataset.previewIdx)];
        if (opt) drawPlanOnMap(opt, planData.origin, planData.destination);
      });
    });

    content.querySelectorAll('[data-board-idx]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const opt = options[Number(btn.dataset.boardIdx)];
        const firstRide = opt?.steps?.find(s => s.type === 'ride');
        const route = routesData.find(r => r.id === firstRide?.routeId);
        if (route) openCorridor(route, opt);
      });
    });
  }

  // ========= MODE 3: EXPANDED CORRIDOR & LIVE SHUTTLES (P06) =========
  function openCorridor(route, selectedPlanOption = null) {
    viewMode = 'corridor';
    activeCorridor = route;
    updateTopBarForMode();
    ensureSheetExpanded();
    clearLayers(planLayers);
    renderCorridorPolylines(route.id);
    renderShuttleMarkers(route);
    realtime.subscribe(route.id);

    if (map && route.path?.length >= 2) {
      map.fitBounds(L.polyline(route.path).getBounds(), { padding: [44, 44] });
    }

    const shuttles = getShuttlesForRoute(route, demoTick);
    const content = screen.querySelector('#sheet-content');

    content.innerHTML = `
      <div class="corridor-header-block">
        <div class="corridor-title-row">
          <h2>${route.name}</h2>
          <button class="btn-chip-back" id="btn-corridor-back">All Routes</button>
        </div>
        <div class="corridor-pills-row">
          <span class="pill-yellow">₹${route.fare} Fixed</span>
          <span class="pill-neutral">Every ${route.frequency_min || 6} min</span>
          <span class="pill-green-soft">${shuttles.length} Shuttles Active</span>
        </div>
      </div>

      <div class="sub-label">ACTIVE SHUTTLES (TAP TO REQUEST TO WAIT)</div>
      <div class="live-shuttles-list">
        ${shuttles.map((sh, i) => `
          <div class="shuttle-driver-card ${i === 0 ? 'featured' : ''}" data-shuttle-idx="${i}">
            <div class="sdc-left">
              <div class="sdc-avatar">${icons.driverPhoto}</div>
              <div>
                <div class="sdc-name">${sh.name} ${sh.isLivePeer ? '<span class="live-p2p-tag">LIVE P2P</span>' : ''}</div>
                <div class="sdc-plate">${sh.vehicleNumber} • ${sh.isLivePeer ? (sh.seatsFree === 0 ? 'Shuttle Full' : `${sh.seatsFree ?? 3} seats free`) : `Rating ${sh.rating || 4.8}`}</div>
              </div>
            </div>
            <div class="sdc-right">
              <span class="sdc-eta">${sh.etaMin} min away</span>
              <span class="sdc-chevron">${icons.chevronRight}</span>
            </div>
          </div>
        `).join('')}
      </div>

      <div class="sub-label" style="margin-top:6px;">CORRIDOR STOPS</div>
      <div class="corridor-stops-list">
        ${(route.stops || []).map((st, idx) => `
          <div class="stop-row-v2">
            <div class="stop-row-left">
              <span class="stop-dot ${idx === 0 ? 'start' : idx === route.stops.length - 1 ? 'end' : ''}"></span>
              <span class="stop-row-name">${st.name}</span>
            </div>
            <span class="stop-row-eta">${st.distance_label || `${idx * 4} min`}</span>
          </div>
        `).join('')}
      </div>
    `;

    content.querySelector('#btn-corridor-back')?.addEventListener('click', () => {
      if (activePlanData) {
        viewMode = 'finder';
        updateTopBarForMode();
        renderFinderResults(activePlanData);
        drawPlanOnMap(activePlanData.options?.[0], activePlanData.origin, activePlanData.destination);
      } else {
        renderExploreSheet();
      }
    });

    content.querySelectorAll('.shuttle-driver-card').forEach(card => {
      card.addEventListener('click', () => {
        const sh = shuttles[Number(card.dataset.shuttleIdx)];
        router.navigate('trip', { route, shuttle: sh, planOption: selectedPlanOption });
      });
    });
  }

  // ========= INITIALIZE MAP =========
  setTimeout(async () => {
    const mapEl = screen.querySelector('#map-container');
    if (!mapEl || typeof L === 'undefined') return;

    const pos = locationService.getPosition();
    map = L.map(mapEl, { zoomControl: false, attributionControl: false }).setView([pos.lat, pos.lng], 13.5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);

    userMarker = L.marker([pos.lat, pos.lng], {
      icon: L.divIcon({
        className: '',
        html: '<div class="user-marker"><div class="user-marker-pulse"></div><div class="user-marker-dot"></div></div>',
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      }),
      zIndexOffset: 900,
    }).addTo(map);

    locationService.onUpdate(p => {
      if (userMarker) userMarker.setLatLng([p.lat, p.lng]);
    });

    if (!document.querySelector('#drawer')) {
      const created = createDrawer();
      document.body.appendChild(created.overlay);
      document.body.appendChild(created.drawer);
    }

    screen.querySelector('#btn-map-menu')?.addEventListener('click', () => {
      if (viewMode === 'corridor') {
        if (activePlanData) {
          viewMode = 'finder';
          updateTopBarForMode();
          renderFinderResults(activePlanData);
          drawPlanOnMap(activePlanData.options?.[0], activePlanData.origin, activePlanData.destination);
        } else {
          renderExploreSheet();
        }
      } else if (viewMode === 'finder') {
        activeDestination = null;
        activePlanData = null;
        renderExploreSheet();
      } else {
        openDrawer();
      }
    });

    screen.querySelector('#btn-map-recenter')?.addEventListener('click', () => {
      const cur = locationService.getPosition();
      map.flyTo([cur.lat, cur.lng], 14, { duration: 0.7 });
    });

    screen.querySelector('#btn-cancel-pin-mode')?.addEventListener('click', () => {
      isPinMode = false;
      screen.querySelector('#pin-mode-banner').style.display = 'none';
      ensureSheetExpanded();
    });

    const sheet = screen.querySelector('#passenger-sheet');
    const toggleBtn = screen.querySelector('#sheet-toggle');
    toggleBtn?.addEventListener('click', () => {
      sheet.classList.toggle('collapsed');
      syncSheetArrow();
    });
    let touchStartY = null;
    toggleBtn?.addEventListener('touchstart', (e) => {
      touchStartY = e.touches?.[0]?.clientY ?? null;
    }, { passive: true });
    toggleBtn?.addEventListener('touchend', (e) => {
      if (touchStartY === null) return;
      const dy = (e.changedTouches?.[0]?.clientY ?? touchStartY) - touchStartY;
      touchStartY = null;
      if (dy > 28 && !sheet.classList.contains('collapsed')) {
        sheet.classList.add('collapsed');
        syncSheetArrow();
      } else if (dy < -28 && sheet.classList.contains('collapsed')) {
        sheet.classList.remove('collapsed');
        syncSheetArrow();
      }
    }, { passive: true });
    syncSheetArrow();

    map.on('click', (e) => {
      if (!isPinMode) return;
      isPinMode = false;
      screen.querySelector('#pin-mode-banner').style.display = 'none';
      runRouteFinder({
        name: `Pinned Spot (${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)})`,
        lat: e.latlng.lat,
        lng: e.latlng.lng,
      }, activePreference);
    });

    try {
      routesData = await api.getRoutes();
      realtime.subscribe('all');

      if (initialParams.planData && initialParams.planOption) {
        activePlanData = initialParams.planData;
        activeDestination = initialParams.planData.destination;
        viewMode = 'finder';
        updateTopBarForMode();
        renderFinderResults(initialParams.planData);
        drawPlanOnMap(initialParams.planOption, initialParams.planData.origin, initialParams.planData.destination);
      } else if (initialParams.routeId) {
        const match = routesData.find(r => r.id === Number(initialParams.routeId));
        if (match) openCorridor(match);
        else renderExploreSheet();
      } else {
        renderExploreSheet();
      }

      // Smoothly move demo shuttles along road paths every 2.2s
      demoTimer = setInterval(() => {
        demoTick = (demoTick + 2) % 500;
        shuttleEntries.forEach(entry => {
          if (entry.isLivePeer) return;
          const pts = entry.route.path || [];
          if (pts.length > 0) {
            entry.pathIndex = (entry.pathIndex + 2) % pts.length;
            entry.marker.setLatLng(pts[entry.pathIndex]);
          }
        });
      }, 2200);
    } catch (err) {
      screen.querySelector('#sheet-content').innerHTML =
        `<div class="empty-plan-card" style="color:#D64545;">Could not load routes (${err.message}).</div>`;
    }

    unsubRealtime = realtime.onShuttles(() => {
      if (viewMode === 'corridor' && activeCorridor) renderShuttleMarkers(activeCorridor);
      else if (viewMode === 'explore') renderShuttleMarkers(null);
    });

    const handleShowPlan = (e) => {
      const { planData, planOption } = e.detail || {};
      if (!planData) return;
      activePlanData = planData;
      activeDestination = planData.destination;
      viewMode = 'finder';
      updateTopBarForMode();
      ensureSheetExpanded();
      renderFinderResults(planData);
      drawPlanOnMap(planOption || planData.options?.[0], planData.origin, planData.destination);
    };
    window.addEventListener('chalo-show-plan', handleShowPlan);

    const observer = new MutationObserver(() => {
      if (!document.body.contains(screen)) {
        window.removeEventListener('chalo-show-plan', handleShowPlan);
        cleanupMapState();
        observer.disconnect();
      }
    });
    observer.observe(document.getElementById('app'), { childList: true });
  }, 50);

  return screen;
}
