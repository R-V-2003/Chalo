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
  const { route, driver } = params;
  if (!route || !driver) {
    router.back();
    return null;
  }

  const screen = document.createElement('div');
  screen.className = 'screen map-screen tracking-screen-v2';
  screen.id = 'tracking-screen';

  screen.innerHTML = `
    <div id="tracking-map-container" style="width:100%;height:100%;z-index:1;"></div>

    <div class="tracking-top-banner">
      <span id="track-banner-text">● Wait Request Sent • Driver Sees Pin</span>
      <strong id="track-dist-badge">${driver.etaMin ? `${driver.etaMin} min` : '380m'}</strong>
    </div>

    <div class="map-osm-badge" style="top:64px;">© OpenStreetMap • Valhalla</div>

    <div class="bottom-sheet passenger-sheet" id="tracking-sheet">
      <div class="bottom-sheet-content">
        <h2 class="track-eta-heading" id="track-eta-heading">Arriving in ${driver.etaMin || 2} min</h2>

        <div class="track-driver-cream-row">
          <div class="sdc-left">
            <div class="sdc-avatar">${icons.driverPhoto}</div>
            <div>
              <div class="sdc-name">${driver.name}</div>
              <div class="sdc-plate">${driver.vehicleNumber || 'GJ 01 BX 1234'} • ${route.name}</div>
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
  let demoTimer = null;
  let unsub = null;
  let unsubWaits = null;

  function cleanup() {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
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

    const startLat = driver.lat || route.path?.[0]?.[0] || pos.lat + 0.004;
    const startLng = driver.lng || route.path?.[0]?.[1] || pos.lng + 0.004;

    driverMarker = L.marker([startLat, startLng], {
      icon: L.divIcon({
        className: '',
        html: `<div class="shuttle-map-pin driver-self">${icons.shuttleMini}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      }),
      zIndexOffset: 1000,
    }).addTo(trackMap);

    trackMap.fitBounds(L.latLngBounds([[pos.lat, pos.lng], [startLat, startLng]]), { padding: [70, 70] });

    // Re-send wait request heartbeat while active & listen for real live driver coordinates
    realtime.subscribe(route.id);

    const etaHeading = screen.querySelector('#track-eta-heading');
    const distBadge = screen.querySelector('#track-dist-badge');
    const noteEl = screen.querySelector('#track-room-note');

    function updateDistanceUI(dLat, dLng, livePeer) {
      const uPos = locationService.getPosition();
      const dM = Math.round(haversineMeters(uPos.lat, uPos.lng, dLat, dLng));
      const eta = Math.max(1, Math.round(dM / 350));
      if (etaHeading) etaHeading.textContent = dM < 60 ? 'Shuttle is right at your pickup!' : `Arriving in ${eta} min (${dM}m away)`;
      if (distBadge) distBadge.textContent = dM < 1000 ? `${dM}m` : `${(dM / 1000).toFixed(1)}km`;
      if (noteEl && livePeer) noteEl.textContent = `Live P2P GPS active from ${driver.name} • Zero server DB`;
    }

    unsubWaits = realtime.onWaitRequests(() => {
      const waits = realtime.getWaitRequests(route.id);
      const myPeerId = localProfile.get().peerId;
      const mine = waits.find(w => w.peerId === myPeerId);
      const bannerEl = screen.querySelector('#track-banner-text');
      if (bannerEl && mine?.acknowledged) {
        bannerEl.textContent = `● ${mine.driverName || driver.name} acknowledged your pin!`;
      }
    });

    unsub = realtime.onShuttles(() => {
      const peers = realtime.getLiveShuttles(route.id);
      const match = driver.peerId ? peers.find(p => p.peerId === driver.peerId) : peers[0];
      if (match && driverMarker) {
        driverMarker.setLatLng([match.lat, match.lng]);
        updateDistanceUI(match.lat, match.lng, true);
      }
    });

    // Smooth demo simulation along corridor when no physical peer driver is streaming
    let curLat = startLat;
    let curLng = startLng;
    demoTimer = setInterval(() => {
      const peers = realtime.getLiveShuttles(route.id);
      if (peers.length > 0) return; // Real live P2P driver takes priority
      const target = locationService.getPosition();
      curLat = curLat + (target.lat - curLat) * 0.12;
      curLng = curLng + (target.lng - curLng) * 0.12;
      if (driverMarker) driverMarker.setLatLng([curLat, curLng]);
      updateDistanceUI(curLat, curLng, false);
    }, 1800);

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
