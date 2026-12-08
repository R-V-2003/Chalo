// P02 — Location Permission Screen (Blurred Live Map + Brand Card + Manual Area Quick-Pick)
import { icons } from '../utils/icons.js';
import { locationService } from '../services/location.js';
import { navigateAfterLocation } from './splash.js';
import { showToast } from '../utils/toast.js';

const MANUAL_HUBS = [
  { name: 'Gujarat Univ', lat: 23.0339, lng: 72.5467 },
  { name: 'Navrangpura', lat: 23.0330, lng: 72.5560 },
  { name: 'Paldi', lat: 23.0170, lng: 72.5650 },
  { name: 'Thaltej', lat: 23.0520, lng: 72.5080 },
  { name: 'Satellite Rd', lat: 23.0260, lng: 72.5140 },
];

export function createLocationScreen() {
  const screen = document.createElement('div');
  screen.className = 'screen location-screen';
  screen.id = 'location-screen';

  screen.innerHTML = `
    <div class="location-map-bg">
      <div id="location-bg-map" style="width:100%;height:100%;"></div>
    </div>

    <div class="location-card">
      <div class="location-pin-circle">
        ${icons.locationPinFilled}
      </div>
      <h1 class="location-title">Enable your location</h1>
      <p class="location-subtitle">Allow live location to measure walking distance to the closest shared shuttle stop near you.</p>

      <div id="location-error" class="location-error-msg" style="display:none;"></div>

      <button class="btn-cta-yellow" id="btn-use-location">Use my location</button>

      <div class="manual-hub-toggle-wrap">
        <button class="btn-link-dark" id="btn-skip-location">Or choose starting area in Ahmedabad</button>
        <div class="manual-hub-pills" id="manual-hub-pills" style="display:none;">
          ${MANUAL_HUBS.map((h, i) => `
            <button class="manual-hub-chip" data-hub-idx="${i}">${h.name}</button>
          `).join('')}
        </div>
      </div>
    </div>
  `;

  setTimeout(() => {
    const mapEl = screen.querySelector('#location-bg-map');
    if (mapEl && typeof L !== 'undefined') {
      const bgMap = L.map(mapEl, {
        zoomControl: false, attributionControl: false,
        dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false,
      }).setView([23.0339, 72.5562], 14);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(bgMap);
    }
  }, 60);

  setTimeout(() => {
    const btnUse = screen.querySelector('#btn-use-location');
    const btnSkip = screen.querySelector('#btn-skip-location');
    const pillsBox = screen.querySelector('#manual-hub-pills');
    const errorEl = screen.querySelector('#location-error');

    async function handleEnableLocation() {
      btnUse.textContent = 'Locating...';
      btnUse.disabled = true;
      errorEl.style.display = 'none';

      try {
        await locationService.requestPermission();
        if (locationService.hasPermission) {
          showToast('Live GPS enabled');
          btnUse.textContent = 'Location Found';
          setTimeout(() => navigateAfterLocation(), 400);
        } else {
          btnUse.textContent = 'Use my location';
          btnUse.disabled = false;
          errorEl.textContent = 'GPS permission denied. Pick a starting area below to continue.';
          errorEl.style.display = 'block';
          pillsBox.style.display = 'flex';
        }
      } catch {
        btnUse.textContent = 'Use my location';
        btnUse.disabled = false;
        errorEl.textContent = 'GPS unavailable on this browser. Select your area below.';
        errorEl.style.display = 'block';
        pillsBox.style.display = 'flex';
      }
    }

    btnUse?.addEventListener('click', handleEnableLocation);

    btnSkip?.addEventListener('click', () => {
      pillsBox.style.display = pillsBox.style.display === 'none' ? 'flex' : 'none';
    });

    screen.querySelectorAll('.manual-hub-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const hub = MANUAL_HUBS[Number(chip.dataset.hubIdx)];
        if (!hub) return;
        locationService.lat = hub.lat;
        locationService.lng = hub.lng;
        locationService.hasPermission = true;
        showToast(`Starting point set: ${hub.name}`);
        navigateAfterLocation();
      });
    });
  }, 0);

  return screen;
}
