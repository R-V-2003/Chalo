// P01 — Splash Screen (Checks returning GPS permission seamlessly)
import { icons } from '../utils/icons.js';
import { router } from '../utils/router.js';
import { locationService } from '../services/location.js';
import { localProfile } from '../services/localProfile.js';

export function navigateAfterLocation() {
  if (localProfile.isSetup()) {
    const prof = localProfile.get();
    router.navigate(prof.role === 'shuttle' ? 'shuttle-dashboard' : 'map');
  } else {
    router.navigate('setup');
  }
}

export function createSplashScreen() {
  const screen = document.createElement('div');
  screen.className = 'screen splash-screen';
  screen.id = 'splash-screen';

  screen.innerHTML = `
    <div class="splash-logo-wrapper" id="splash-logo">
      <div class="splash-icon">${icons.autoRickshaw}</div>
      <div class="splash-title">CHALO</div>
      <p class="splash-tagline">Shared Shuttles • Real-Time Routes</p>
    </div>
    <div class="splash-bottom">
      <button class="btn-cta-yellow" id="btn-splash-start">Get Started</button>
      <span class="splash-privacy-note">No Login Server • Works Locally on Your Device</span>
    </div>
  `;

  let navigated = false;
  const goNext = async () => {
    if (navigated) return;
    navigated = true;
    try {
      if (navigator.permissions?.query) {
        const perm = await navigator.permissions.query({ name: 'geolocation' });
        if (perm.state === 'granted') {
          await locationService.requestPermission().catch(() => {});
          navigateAfterLocation();
          return;
        }
      }
    } catch {}

    if (locationService.hasPermission) {
      navigateAfterLocation();
    } else {
      router.navigate('location');
    }
  };

  setTimeout(() => {
    screen.querySelector('#splash-logo')?.classList.add('pulse');
    screen.querySelector('#btn-splash-start')?.addEventListener('click', goNext);
  }, 50);

  setTimeout(goNext, 1800);

  return screen;
}
