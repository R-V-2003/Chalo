// D01 Driver Corridor Selector & D02 Complete Driver Live Map Dashboard (Zero Server DB)
import { icons } from '../utils/icons.js';
import { locationService } from '../services/location.js';
import { api } from '../api.js';
import { localProfile } from '../services/localProfile.js';
import { realtime } from '../services/realtime.js';
import { openDrawer, createDrawer } from '../components/drawer.js';
import { showToast } from '../utils/toast.js';

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDist(m) {
  return m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)} km`;
}

export function createShuttleDashboardScreen() {
  const screen = document.createElement('div');
  screen.className = 'screen driver-dashboard-screen';
  screen.id = 'shuttle-dashboard';

  const prof = localProfile.get();

  screen.innerHTML = `
    <div id="driver-view-root" class="driver-view-root">
      <div class="loading-box"><div class="map-loading-spinner"></div><p>Loading driver corridors...</p></div>
    </div>
  `;

  let driverMap = null;
  let driverMarker = null;
  let routeLayers = [];
  let waitMarkers = [];
  let guideLayers = [];
  let broadcastTimer = null;
  let unsubWaits = null;
  let selectedRouteId = prof.activeRouteId;
  let activeSearch = '';
  let activeUnion = 'all';
  let allRoutes = [];

  function cleanupDriverSession() {
    if (broadcastTimer) { clearInterval(broadcastTimer); broadcastTimer = null; }
    if (unsubWaits) { unsubWaits(); unsubWaits = null; }
    routeLayers = [];
    waitMarkers = [];
    guideLayers = [];
    if (driverMap) { try { driverMap.remove(); } catch {} driverMap = null; }
  }

  function renderCorridorPicker() {
    cleanupDriverSession();
    const curProf = localProfile.get();
    if (!selectedRouteId && allRoutes.length > 0) {
      selectedRouteId = allRoutes[0].id;
    }

    const unions = ['all', ...new Set(allRoutes.map(r => r.union_name).filter(Boolean))];
    const filtered = allRoutes.filter(r => {
      const unionMatch = activeUnion === 'all' || r.union_name === activeUnion;
      const q = activeSearch.trim().toLowerCase();
      const textMatch = !q || r.name.toLowerCase().includes(q) || (r.stops || []).some(s => s.name.toLowerCase().includes(q));
      return unionMatch && textMatch;
    });

    const chosenRoute = allRoutes.find(r => r.id === Number(selectedRouteId)) || filtered[0] || allRoutes[0];
    if (chosenRoute) selectedRouteId = chosenRoute.id;

    const root = screen.querySelector('#driver-view-root');
    root.innerHTML = `
      <div class="d01-wrap">
        <div class="d01-hero">
          <div class="d01-top-bar">
            <button class="hdr-circle-btn" id="d01-menu" aria-label="Menu">${icons.menu}</button>
            <span class="badge-local-pill">Local-First Driver</span>
          </div>
          <h1>Driver Shift Setup</h1>
          <p>Select your verified union corridor and stream live GPS directly to nearby commuters.</p>
        </div>

        <div class="d01-sheet">
          <div class="d01-profile-card">
            <div class="sdc-avatar">${icons.driverPhoto}</div>
            <div class="d01-prof-meta">
              <div class="sdc-name">${curProf.name}</div>
              <div class="d01-plate-row">
                <input type="text" id="d01-plate-input" class="d01-plate-input" value="${curProf.vehicleNumber || ''}" placeholder="Enter plate (e.g. GJ 01 AB 4321)" maxlength="16" aria-label="Auto registration plate" />
                <button class="d01-plate-save" id="d01-plate-save">Save Plate</button>
              </div>
            </div>
          </div>

          <div class="d01-filter-wrap">
            <div class="where-search-pill d01-search-pill">
              <span class="where-icon">${icons.search}</span>
              <input type="text" id="d01-route-search" class="where-input" value="${activeSearch}" placeholder="Filter corridor or stop..." autocomplete="off" />
            </div>
            ${unions.length > 1 ? `
              <div class="d01-union-chips">
                ${unions.map(u => `
                  <button class="filter-chip ${activeUnion === u ? 'active' : ''}" data-union="${u}">
                    ${u === 'all' ? 'All Unions' : u.replace(' Auto Union', '')}
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div class="sub-label">SELECT ACTIVE SHUTTLE CORRIDOR (${filtered.length})</div>
          <div class="d01-routes-list" id="d01-routes-list">
            ${allRoutes.length === 0 ? `
              <div class="empty-plan-card">
                <strong>No active corridors published yet.</strong><br/>
                Ask your union lead or admin to publish a route in the <strong>Admin Ops Portal (/admin)</strong> before starting a shift.
                <div style="margin-top:10px;">
                  <button class="btn-chip-back" id="d01-refresh-routes" type="button">Refresh Corridors</button>
                </div>
              </div>
            ` : filtered.length === 0 ? `
              <div class="empty-plan-card">No matching corridor found. Clear search filter to view all routes.</div>
            ` : filtered.map(r => {
              const stopsPreview = (r.stops || []).map(s => s.name).slice(0, 4).join(' → ');
              return `
                <button class="d01-route-card ${Number(selectedRouteId) === r.id ? 'selected' : ''}" data-route-id="${r.id}">
                  <div class="d01-card-left">
                    <div class="d01-r-name">${r.name}</div>
                    <div class="d01-r-meta">${r.distance} km • ${(r.stops || []).length} stops • Every ${r.frequency_min || 6} min</div>
                    ${stopsPreview ? `<div class="d01-r-stops">${stopsPreview}${(r.stops || []).length > 4 ? ' ...' : ''}</div>` : ''}
                  </div>
                  <span class="rc-fare-pill">₹${r.fare}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="d01-sticky-cta">
          <button class="btn-cta-ink" id="btn-go-online" ${!chosenRoute ? 'disabled' : ''}>
            ${chosenRoute ? `GO ONLINE • ${chosenRoute.name}` : 'SELECT A CORRIDOR'}
          </button>
        </div>
      </div>
    `;

    root.querySelector('#d01-menu')?.addEventListener('click', openDrawer);

    root.querySelector('#d01-plate-save')?.addEventListener('click', () => {
      const val = root.querySelector('#d01-plate-input')?.value?.trim().toUpperCase();
      if (!val) { showToast('Enter a valid auto plate'); return; }
      localProfile.save({ vehicleNumber: val });
      showToast(`Plate updated locally: ${val}`);
    });

    root.querySelector('#d01-route-search')?.addEventListener('input', (e) => {
      activeSearch = e.target.value;
      renderCorridorPicker();
    });

    root.querySelectorAll('.d01-union-chips .filter-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        activeUnion = btn.dataset.union;
        renderCorridorPicker();
      });
    });

    root.querySelectorAll('.d01-route-card').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedRouteId = Number(btn.dataset.routeId);
        const picked = allRoutes.find(r => r.id === selectedRouteId);
        root.querySelectorAll('.d01-route-card').forEach(c =>
          c.classList.toggle('selected', Number(c.dataset.routeId) === selectedRouteId)
        );
        const goBtn = root.querySelector('#btn-go-online');
        if (goBtn && picked) goBtn.textContent = `GO ONLINE • ${picked.name}`;
      });
    });

    root.querySelector('#d01-refresh-routes')?.addEventListener('click', async () => {
      try {
        allRoutes = await api.getRoutes();
        renderCorridorPicker();
        showToast(allRoutes.length > 0 ? `Loaded ${allRoutes.length} corridor(s)` : 'Still waiting for admin to publish corridors');
      } catch (err) {
        showToast(`Could not refresh: ${err.message}`);
      }
    });

    root.querySelector('#btn-go-online')?.addEventListener('click', () => {
      const chosen = allRoutes.find(r => r.id === Number(selectedRouteId)) || allRoutes[0];
      if (!chosen) return;
      const plateInput = root.querySelector('#d01-plate-input');
      const typedPlate = (plateInput?.value || '').trim().toUpperCase();
      if (!typedPlate) {
        showToast('Enter your auto registration plate before going online');
        plateInput?.focus();
        return;
      }
      if (typedPlate !== (localProfile.get().vehicleNumber || '').toUpperCase()) {
        localProfile.save({ vehicleNumber: typedPlate });
      }
      localProfile.setActiveRouteId(chosen.id);
      renderOnlineMap(chosen);
      showToast(`ONLINE on ${chosen.name}`);
    });
  }

  function renderOnlineMap(route) {
    cleanupDriverSession();
    const root = screen.querySelector('#driver-view-root');
    const curProf = localProfile.get();
    let seatsFree = Number.isFinite(Number(curProf.seatsFree)) ? Number(curProf.seatsFree) : 3;

    root.innerHTML = `
      <div class="map-screen" style="position:relative;width:100%;height:100%;">
        <div id="driver-map-container" style="width:100%;height:100%;z-index:1;"></div>

        <div class="map-header">
          <button class="hdr-circle-btn" id="d02-menu" aria-label="Menu">${icons.menu}</button>
          <div class="online-status-pill" title="${route.name}">ONLINE • ${route.name}</div>
          <button class="btn-locate" id="d02-recenter" aria-label="Recenter">${icons.gps}</button>
        </div>

        <div class="map-osm-badge">© OpenStreetMap • Valhalla</div>

        <div class="bottom-sheet driver-sheet driver-sheet-v2" id="driver-sheet">
          <button class="bottom-sheet-handle" id="driver-sheet-toggle" aria-label="Collapse or expand driver sheet">
            ${icons.chevronDown}
          </button>
          <div class="bottom-sheet-content">
            <div class="d02-next-stop-bar" id="d02-next-stop-bar">
              <div>
                <div class="d02-ns-kicker">NEXT CORRIDOR STOP</div>
                <div class="d02-ns-name" id="d02-ns-name">${route.stops?.[0]?.name || route.name}</div>
              </div>
              <div class="d02-ns-right">
                <span class="pill-yellow">₹${route.fare}</span>
                <span class="badge-green-soft">Live GPS Active</span>
              </div>
            </div>

            <div class="d02-seats-row">
              <span class="d02-seats-lbl">Open Seats:</span>
              <div class="d02-seat-pills" id="d02-seat-pills">
                ${[3, 2, 1, 0].map(n => `
                  <button class="d02-seat-btn ${seatsFree === n ? 'active' : ''}" data-seats="${n}">
                    ${n === 0 ? 'Full' : `${n} Seat${n > 1 ? 's' : ''}`}
                  </button>
                `).join('')}
              </div>
            </div>

            <div class="d02-sheet-hdr">
              <h2 id="wait-count-title">Waiting Commuters (0)</h2>
              <span class="badge-green-soft">${curProf.vehicleNumber || 'Live Shuttle'}</span>
            </div>

            <div class="wait-requests-list" id="wait-requests-list"></div>

            <button class="btn-cta-danger" id="btn-go-offline">END SHIFT (GO OFFLINE)</button>
          </div>
        </div>
      </div>
    `;

    root.querySelector('#d02-menu')?.addEventListener('click', openDrawer);

    const dSheet = root.querySelector('#driver-sheet');
    const dToggle = root.querySelector('#driver-sheet-toggle');
    dToggle?.addEventListener('click', () => {
      const isCollapsed = dSheet.classList.toggle('collapsed');
      dToggle.innerHTML = isCollapsed ? icons.chevronUp : icons.chevronDown;
      dToggle.setAttribute('aria-label', isCollapsed ? 'Expand driver sheet' : 'Collapse driver sheet');
    });

    setTimeout(() => {
      const mapEl = root.querySelector('#driver-map-container');
      if (!mapEl || typeof L === 'undefined') return;

      const startPt = route.path?.[0] || [locationService.getPosition().lat, locationService.getPosition().lng];
      let driverPos = { lat: startPt[0], lng: startPt[1] };

      driverMap = L.map(mapEl, { zoomControl: false, attributionControl: false }).setView([driverPos.lat, driverPos.lng], 14);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(driverMap);

      if (route.path && route.path.length >= 2) {
        const line = L.polyline(route.path, { color: '#187C35', weight: 5, opacity: 0.9 }).addTo(driverMap);
        routeLayers.push(line);
        driverMap.fitBounds(line.getBounds(), { padding: [46, 46] });
      }

      // Render numbered corridor stop pins so Driver clearly tracks upcoming stops
      (route.stops || []).forEach((st, idx) => {
        const stopPin = L.marker([st.lat, st.lng], {
          icon: L.divIcon({
            className: '',
            html: `<div class="driver-stop-badge">${idx + 1}</div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11],
          }),
        })
          .bindTooltip(`${idx + 1}. ${st.name}`, { direction: 'top' })
          .addTo(driverMap);
        routeLayers.push(stopPin);
      });

      driverMarker = L.marker([driverPos.lat, driverPos.lng], {
        icon: L.divIcon({
          className: '',
          html: `<div class="shuttle-map-pin driver-self">${icons.shuttleMini}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
        zIndexOffset: 1000,
      }).addTo(driverMap);

      function updateNextStopLabel() {
        const stops = route.stops || [];
        if (stops.length === 0) return;
        let closest = stops[0];
        let minD = Infinity;
        stops.forEach(s => {
          const d = haversineMeters(driverPos.lat, driverPos.lng, s.lat, s.lng);
          if (d < minD) {
            minD = d;
            closest = s;
          }
        });
        const nsEl = root.querySelector('#d02-ns-name');
        if (nsEl) nsEl.textContent = `${closest.name} (${formatDist(minD)})`;
      }

      function sendGpsBeat() {
        realtime.broadcastDriverLocation({
          routeId: route.id,
          lat: driverPos.lat,
          lng: driverPos.lng,
          heading: 45,
          seatsFree,
        });
        updateNextStopLabel();
      }

      function clearGuideLayers() {
        guideLayers.forEach(l => { try { driverMap.removeLayer(l); } catch {} });
        guideLayers = [];
      }

      async function guideDriverToPassenger(waitReq) {
        clearGuideLayers();
        try {
          const snapped = await api.snapRoadPath(
            [
              [driverPos.lat, driverPos.lng],
              [waitReq.lat, waitReq.lng],
            ],
            'auto'
          );
          const pts = Array.isArray(snapped?.path) && snapped.path.length >= 2
            ? snapped.path
            : [[driverPos.lat, driverPos.lng], [waitReq.lat, waitReq.lng]];
          const gLine = L.polyline(pts, {
            color: '#151515',
            weight: 4,
            dashArray: '6 5',
            opacity: 0.9,
          }).addTo(driverMap);
          guideLayers.push(gLine);
          driverMap.fitBounds(L.latLngBounds(pts), { padding: [55, 55] });
          realtime.ackWaitRequest({ routeId: route.id, passengerPeerId: waitReq.peerId, status: 'acknowledged' });
          showToast(`Guided to ${waitReq.passengerName} (${formatDist(snapped?.distanceM || 200)})`);
        } catch {
          driverMap.flyTo([waitReq.lat, waitReq.lng], 15.5, { duration: 0.5 });
        }
      }

      realtime.subscribe(route.id);
      sendGpsBeat();
      broadcastTimer = setInterval(sendGpsBeat, 4000);

      root.querySelectorAll('#d02-seat-pills .d02-seat-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          seatsFree = Number(btn.dataset.seats);
          localProfile.save({ seatsFree });
          root.querySelectorAll('#d02-seat-pills .d02-seat-btn').forEach(b =>
            b.classList.toggle('active', Number(b.dataset.seats) === seatsFree)
          );
          sendGpsBeat();
          showToast(seatsFree === 0 ? 'Marked Shuttle Full' : `Broadcast ${seatsFree} open seat(s)`);
        });
      });

      locationService.onUpdate(p => {
        if (driverMap && driverMarker) {
          driverPos = { lat: p.lat, lng: p.lng };
          driverMarker.setLatLng([driverPos.lat, driverPos.lng]);
          sendGpsBeat();
        }
      });

      root.querySelector('#d02-recenter')?.addEventListener('click', () => {
        driverMap.flyTo([driverPos.lat, driverPos.lng], 14.5, { duration: 0.7 });
      });

      function renderWaits() {
        waitMarkers.forEach(m => { try { driverMap.removeLayer(m); } catch {} });
        waitMarkers = [];

        const requests = realtime.getWaitRequests(route.id);
        const titleEl = root.querySelector('#wait-count-title');
        const listEl = root.querySelector('#wait-requests-list');
        if (titleEl) titleEl.textContent = `Waiting Commuters (${requests.length})`;

        if (requests.length === 0) {
          clearGuideLayers();
          listEl.innerHTML = `
            <div class="wait-empty-box">
              No active wait requests on <strong>${route.name}</strong> yet. When a passenger taps <em>REQUEST TO WAIT</em>, their live pickup pin &amp; distance appear here.
            </div>
          `;
        } else {
          listEl.innerHTML = requests.map((w, idx) => {
            const dM = Math.round(haversineMeters(driverPos.lat, driverPos.lng, w.lat, w.lng));
            const marker = L.marker([w.lat, w.lng], {
              icon: L.divIcon({
                className: '',
                html: `<div class="driver-wait-pin"><span>${w.passengerName.split(' ')[0]} • ${formatDist(dM)}</span></div>`,
                iconSize: [100, 26],
                iconAnchor: [50, 26],
              }),
              zIndexOffset: 950,
            }).addTo(driverMap);
            waitMarkers.push(marker);

            return `
              <div class="wait-request-card" data-wait-idx="${idx}">
                <div class="wrc-main">
                  <div class="wrc-name">${w.passengerName} ${w.acknowledged ? '<span class="wrc-ack-tag">ACK</span>' : ''}</div>
                  <div class="wrc-stop">${w.pickupStop} • ${formatDist(dM)} ahead</div>
                </div>
                <div class="wrc-actions">
                  <button class="wrc-btn-guide" data-guide-idx="${idx}">Guide</button>
                  <button class="wrc-btn-pickup" data-pickup-idx="${idx}">Picked Up</button>
                </div>
              </div>
            `;
          }).join('');

          listEl.querySelectorAll('[data-guide-idx]').forEach(btn => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const w = requests[Number(btn.dataset.guideIdx)];
              if (w) guideDriverToPassenger(w);
            });
          });

          listEl.querySelectorAll('[data-pickup-idx]').forEach(btn => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const w = requests[Number(btn.dataset.pickupIdx)];
              if (!w) return;
              realtime.ackWaitRequest({ routeId: route.id, passengerPeerId: w.peerId, status: 'picked_up' });
              if (seatsFree > 0) {
                seatsFree -= 1;
                localProfile.save({ seatsFree });
                root.querySelectorAll('#d02-seat-pills .d02-seat-btn').forEach(b =>
                  b.classList.toggle('active', Number(b.dataset.seats) === seatsFree)
                );
                sendGpsBeat();
              }
              showToast(`Picked up ${w.passengerName}`);
              renderWaits();
            });
          });
        }
      }

      renderWaits();
      unsubWaits = realtime.onWaitRequests(renderWaits);

      root.querySelector('#btn-go-offline')?.addEventListener('click', () => {
        realtime.goOffline(route.id);
        localProfile.setActiveRouteId(null);
        selectedRouteId = null;
        showToast('Shift ended • You are OFFLINE');
        renderCorridorPicker();
      });
    }, 50);
  }

  setTimeout(async () => {
    if (!document.querySelector('#drawer')) {
      const created = createDrawer();
      document.body.appendChild(created.overlay);
      document.body.appendChild(created.drawer);
    }
    try {
      allRoutes = await api.getRoutes();
      const active = allRoutes.find(r => r.id === Number(localProfile.get().activeRouteId));
      if (active) renderOnlineMap(active);
      else renderCorridorPicker();
    } catch (err) {
      screen.querySelector('#driver-view-root').innerHTML =
        `<div class="empty-plan-card" style="margin:24px;color:#D64545;">Could not load routes (${err.message}).</div>`;
    }

    const observer = new MutationObserver(() => {
      if (!document.body.contains(screen)) {
        if (localProfile.get().activeRouteId) {
          realtime.goOffline(localProfile.get().activeRouteId);
        }
        cleanupDriverSession();
        observer.disconnect();
      }
    });
    observer.observe(document.getElementById('app'), { childList: true });
  }, 50);

  return screen;
}
