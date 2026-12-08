// P07 — Native Cream/Gold Trip Details & REQUEST TO WAIT (Figma v2 Match)
import { icons } from '../utils/icons.js';
import { router } from '../utils/router.js';
import { api } from '../api.js';
import { locationService } from '../services/location.js';
import { localProfile } from '../services/localProfile.js';
import { realtime } from '../services/realtime.js';
import { showToast } from '../utils/toast.js';

export function createTripScreen(params = {}) {
  const routeId = params.route?.id || params.routeId;
  if (!routeId) {
    router.back();
    return null;
  }

  const shuttle = params.shuttle || {
    name: 'Rameshbhai Patel',
    vehicleNumber: 'GJ 01 BX 1234',
    etaMin: 3,
    rating: 4.8,
    totalRides: 124,
  };

  const screen = document.createElement('div');
  screen.className = 'screen trip-screen-v2';
  screen.id = 'trip-screen';

  screen.innerHTML = `
    <div class="trip-hero-band">
      <div class="trip-top-nav">
        <button class="hdr-circle-btn" id="trip-back" aria-label="Back">${icons.arrowLeft}</button>
        <h2 class="trip-hdr-title">Trip Details</h2>
        <span class="pill-live-dot">● Live</span>
      </div>
    </div>

    <div class="trip-body-scroll">
      <div class="trip-cream-card" id="trip-cream-card">
        <div class="loading-box"><div class="map-loading-spinner"></div></div>
      </div>
    </div>
  `;

  setTimeout(async () => {
    screen.querySelector('#trip-back')?.addEventListener('click', () => router.back());

    try {
      const route = params.route || (await api.getRoute(routeId));
      const stops = route.stops || [];
      const firstStop = stops[0]?.name || 'Origin';
      const lastStop = stops[stops.length - 1]?.name || 'Destination';
      const walkStep = params.planOption?.steps?.find(s => s.type === 'walk');
      const pickupWalkText = walkStep ? `${walkStep.distanceM}m walk` : stops[0]?.distance_label || '150m walk';

      const card = screen.querySelector('#trip-cream-card');
      const localReviews = localProfile.getReviews(route.id);
      const starRating = Math.round(shuttle.rating || 4.8);

      card.innerHTML = `
        <div class="trip-avatar-ring">
          ${icons.driverPhoto}
        </div>

        <h3 class="trip-driver-title">${shuttle.name}</h3>
        <div class="trip-plate-sub">${shuttle.vehicleNumber || 'GJ 01 BX 1234'}  •  Shared Shuttle</div>
        <div class="trip-corridor-green">${route.name}</div>

        <div class="trip-stars-row" id="star-rating">
          ${[1, 2, 3, 4, 5].map(i => `
            <span class="star ${i <= starRating ? 'filled' : 'empty'}" data-rating="${i}">${icons.star}</span>
          `).join('')}
          <span class="rating-score-label">${shuttle.rating || 4.8} (${(shuttle.totalRides || 124) + localReviews.length})</span>
        </div>

        <div class="trip-metrics-row">
          <div class="trip-metric-pill">
            <span class="tm-k">FARE</span>
            <span class="tm-v">₹${route.fare}</span>
          </div>
          <div class="trip-metric-pill">
            <span class="tm-k">TRIP TIME</span>
            <span class="tm-v">${route.duration || '15 min'}</span>
          </div>
          <div class="trip-metric-pill">
            <span class="tm-k">PICKUP</span>
            <span class="tm-v">${pickupWalkText}</span>
          </div>
        </div>

        <div class="trip-board-box">
          <div class="tb-kicker">BOARDING &amp; DROP POINTS</div>
          <div class="tb-line">● <strong>Board:</strong> ${firstStop} (${pickupWalkText})</div>
          <div class="tb-line">● <strong>Alight:</strong> ${lastStop}</div>
        </div>

        <button class="btn-cta-green" id="btn-request-wait">REQUEST TO WAIT</button>
        <p class="trip-p2p-caption">Shares your live GPS pin directly with the driver • Zero server DB</p>

        <button class="btn-write-review" id="btn-write-review">Write a review</button>
        <div class="review-form" id="review-form" style="display:none;">
          <textarea class="review-textarea" id="review-text" placeholder="Share feedback on this ride (stored locally)..." maxlength="300"></textarea>
          <button class="btn-cta-yellow" id="btn-submit-review">Save Local Review</button>
        </div>
      `;

      let chosenStars = starRating;
      card.querySelectorAll('#star-rating .star').forEach(star => {
        star.addEventListener('click', () => {
          chosenStars = Number(star.dataset.rating);
          card.querySelectorAll('#star-rating .star').forEach(s => {
            const v = Number(s.dataset.rating);
            s.classList.toggle('filled', v <= chosenStars);
            s.classList.toggle('empty', v > chosenStars);
          });
        });
      });

      card.querySelector('#btn-write-review')?.addEventListener('click', () => {
        const form = card.querySelector('#review-form');
        form.style.display = form.style.display === 'none' ? 'flex' : 'none';
      });

      card.querySelector('#btn-submit-review')?.addEventListener('click', () => {
        const txt = card.querySelector('#review-text').value.trim();
        localProfile.addReview(route.id, { rating: chosenStars, text: txt });
        showToast('Thanks! Review saved locally on your device.');
        card.querySelector('#review-form').style.display = 'none';
        card.querySelector('#review-text').value = '';
      });

      card.querySelector('#btn-request-wait')?.addEventListener('click', () => {
        const pos = locationService.getPosition();
        const req = realtime.sendWaitRequest({
          routeId: route.id,
          lat: pos.lat,
          lng: pos.lng,
          pickupStop: firstStop,
        });
        showToast(`Live wait pin sent directly to ${shuttle.name}!`);
        router.navigate('tracking', { route, driver: shuttle, waitRequest: req });
      });
    } catch (err) {
      screen.querySelector('#trip-cream-card').innerHTML =
        `<div class="empty-plan-card" style="color:#D64545;">Could not load trip (${err.message}).</div>`;
    }
  }, 0);

  return screen;
}
