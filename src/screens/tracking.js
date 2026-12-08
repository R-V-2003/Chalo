// P08 — Live Tracking & Boarding Screen (Figma v2 Match + Ephemeral P2P Room)
import { icons } from '../utils/icons.js';
import { router } from '../utils/router.js';
import { locationService } from '../services/location.js';
import { localProfile } from '../services/localProfile.js';
import { realtime } from '../services/realtime.js';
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

export function createTrackingScreen(params = {}) {
  const { route, driver = null, waitRequest = null } = params;
  if (!route) {
    router.back();
    return null;
  }

  let activeDriver = driver;
  const pickupStopName = waitRequest?.pickupStop || route.stops?.[0]?.name || 'Nearby Stop';

  const screen = document.createElement('div');
  screen.className = 'screen map-screen tracking-screen-v2';
  screen.id = 'tracking-screen';

  screen.innerHTML = `
    <div id="tracking-map-container" style="width:100%;height:100%;z-index:1;"></div>

    <div class="tracking-top-banner">
      <span id="track-banner-text">${activeDriver ? `● Wait Pin Sent • ${activeDriver.name} Sees Pin` : '● Wait Pin Active • Waiting for Online Driver'}</span>
      <strong id="track-dist-badge">${activeDriver?.etaMin ? `${activeDriver.etaMin} min` : 'Waiting GPS'}</strong>
    </div>

    <div class="map-osm-badge" style="top:64px;">© OpenStreetMap • Valhalla</div>

    <div class="bottom-sheet passenger-sheet" id="tracking-sheet">
      <div class="bottom-sheet-content">
        <h2 class="track-eta-heading" id="track-eta-heading">${activeDriver ? `Arriving in ${activeDriver.etaMin || 2} min` : 'Waiting for a live driver...'}</h2>

        <div class="track-driver-cream-row">
          <div class="sdc-left">
            <div class="sdc-avatar" id="track-driver-avatar">${activeDriver ? icons.driverPhoto : icons.shuttleMini}</div>
            <div>
              <div class="sdc-name" id="track-driver-name">${activeDriver ? activeDriver.name : 'Incoming Union Shuttles'}</div>
              <div class="sdc-plate" id="track-driver-plate">${activeDriver ? `${activeDriver.vehicleNumber || 'Live Shuttle'} • ${route.name}` : `Listening on ${route.name}`}</div>
            </div>
          </div>
          <span class="tm-v">₹${route.fare}</span>
        </div>

        <p class="track-room-note" id="track-room-note">
          Direct Ephemeral Room Active • Pin clears automatically after boarding
        </p>

        <div class="track-actions-row">
          <button class="btn-cta-green" id="btn-track-boarded">I've Boarded</button>
          <button class="btn-track-cancel" id="btn-track-cancel">Cancel</button>
        </div>
      </div>
    </div>
  `;

  let trackMap = null;
  let driverMarker = null;
  let waitBeatTimer = null;
  let unsub = null;
  let unsubWaits = null;

  function cleanup() {
    if (waitBeatTimer) { clearInterval(waitBeatTimer); waitBeatTimer = null; }
    if (unsub) { unsub(); unsub = null; }
    if (unsubWaits) { unsubWaits(); unsubWaits = null; }
    if (trackMap) { try { trackMap.remove(); } catch {} trackMap = null; }
  }

  setTimeout(() => {
    const mapEl = screen.querySelector('#tracking-map-container');
    if (!mapEl || typeof L === 'undefined') return;

    const pos = locationService.getPosition();
    trackMap = L.map(mapEl, { zoomControl: false, attributionControl: false }).setView([pos.lat, pos.lng], 14.5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(trackMap);

    if (route.path && route.path.length >= 2) {
      L.polyline(route.path, { color: route.color || '#22A147', weight: 5, opacity: 0.9 }).addTo(trackMap);
    }

    const paxMarker = L.marker([pos.lat, pos.lng], {
      icon: L.divIcon({
        className: '',
        html: '<div class="user-marker"><div class="user-marker-pulse"></div><div class="user-marker-dot"></div></div>',
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      }),
      zIndexOffset: 900,
    }).addTo(trackMap);

    function ensureDriverMarker(lat, lng) {
      if (!trackMap) return;
      if (!driverMarker) {
        driverMarker = L.marker([lat, lng], {
          icon: L.divIcon({
            className: '',
            html: `<div class="shuttle-map-pin driver-self">${icons.shuttleMini}</div>`,
            iconSize: [28, 28],
            iconAnchor: [14, 14],
          }),
          zIndexOffset: 1000,
        }).addTo(trackMap);
      } else {
        driverMarker.setLatLng([lat, lng]);
      }
    }

    if (activeDriver?.lat && activeDriver?.lng) {
      ensureDriverMarker(activeDriver.lat, activeDriver.lng);
      trackMap.fitBounds(L.latLngBounds([[pos.lat, pos.lng], [activeDriver.lat, activeDriver.lng]]), { padding: [70, 70] });
    } else if (route.path && route.path.length >= 2) {
      trackMap.fitBounds(L.latLngBounds([pos, ...route.path].map(p => Array.isArray(p) ? p : [p.lat, p.lng])), { padding: [55, 55] });
    }

    // Re-send wait request heartbeat while active & listen for real live driver coordinates
    realtime.subscribe(route.id);
    waitBeatTimer = setInterval(() => {
      const uPos = locationService.getPosition();
      realtime.sendWaitRequest({
        routeId: route.id,
        lat: uPos.lat,
        lng: uPos.lng,
        pickupStop: pickupStopName,
      });
    }, 25000);

    const etaHeading = screen.querySelector('#track-eta-heading');
    const distBadge = screen.querySelector('#track-dist-badge');
    const noteEl = screen.querySelector('#track-room-note');
    const nameEl = screen.querySelector('#track-driver-name');
    const plateEl = screen.querySelector('#track-driver-plate');
    const avatarEl = screen.querySelector('#track-driver-avatar');

    function updateDistanceUI(dLat, dLng, peer) {
      const uPos = locationService.getPosition();
      const dM = Math.round(haversineMeters(uPos.lat, uPos.lng, dLat, dLng));
      const eta = Math.max(1, Math.round(dM / 350));
      const dName = peer?.name || activeDriver?.name || 'Shuttle Driver';
      if (etaHeading) etaHeading.textContent = dM < 60 ? 'Shuttle is right at your pickup!' : `Arriving in ${eta} min (${dM}m away)`;
      if (distBadge) distBadge.textContent = dM < 1000 ? `${dM}m` : `${(dM / 1000).toFixed(1)}km`;
      if (noteEl) noteEl.textContent = `Live P2P GPS active from ${dName} • Zero server DB`;
      if (nameEl && peer?.name) nameEl.textContent = peer.name;
      if (plateEl && peer) plateEl.textContent = `${peer.vehicleNumber || 'Live Shuttle'} • ${route.name}`;
      if (avatarEl && peer) avatarEl.innerHTML = icons.driverPhoto;
    }

    unsubWaits = realtime.onWaitRequests(() => {
      const waits = realtime.getWaitRequests(route.id);
      const myPeerId = localProfile.get().peerId;
      const mine = waits.find(w => w.peerId === myPeerId);
      const bannerEl = screen.querySelector('#track-banner-text');
      if (bannerEl && mine?.acknowledged) {
        bannerEl.textContent = `● ${mine.driverName || activeDriver?.name || 'Driver'} acknowledged your pin!`;
      }
    });

    unsub = realtime.onShuttles(() => {
      const peers = realtime.getLiveShuttles(route.id);
      const match = activeDriver?.peerId ? peers.find(p => p.peerId === activeDriver.peerId) : peers[0];
      if (match) {
        activeDriver = match;
        ensureDriverMarker(match.lat, match.lng);
        updateDistanceUI(match.lat, match.lng, match);
      }
    });

    const initialPeers = realtime.getLiveShuttles(route.id);
    const initialMatch = activeDriver?.peerId ? initialPeers.find(p => p.peerId === activeDriver.peerId) : initialPeers[0];
    if (initialMatch) {
      activeDriver = initialMatch;
      ensureDriverMarker(initialMatch.lat, initialMatch.lng);
      updateDistanceUI(initialMatch.lat, initialMatch.lng, initialMatch);
    }

    screen.querySelector('#btn-track-boarded')?.addEventListener('click', () => {
      realtime.cancelWaitRequest(route.id);
      showToast('Enjoy your shared shuttle ride! Wait pin cleared.');
      cleanup();
      router.navigate('map');
    });

    screen.querySelector('#btn-track-cancel')?.addEventListener('click', () => {
      realtime.cancelWaitRequest(route.id);
      showToast('Wait request cancelled');
      cleanup();
      router.navigate('map');
    });

    const observer = new MutationObserver(() => {
      if (!document.body.contains(screen)) {
        realtime.cancelWaitRequest(route.id);
        cleanup();
        observer.disconnect();
      }
    });
    observer.observe(document.getElementById('app'), { childList: true });
    void paxMarker;
  }, 50);

  return screen;
}
