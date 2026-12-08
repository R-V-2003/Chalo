// CHALO Commuter & Driver App Entry Point (Strict Zero-Admin Bundle)
import './style.css';
import { router } from './utils/router.js';
import { createSplashScreen } from './screens/splash.js';
import { createLocationScreen } from './screens/location.js';
import { createAuthScreen } from './screens/auth.js';
import { createMapScreen } from './screens/map.js';
import { createTripScreen } from './screens/trip.js';
import { createTrackingScreen } from './screens/tracking.js';
import { createShuttleDashboardScreen } from './screens/shuttleDashboard.js';
import {
  createProfileScreen,
  createSettingsScreen,
  createSupportScreen,
  createFAQsScreen,
  createSetRouteScreen,
} from './screens/secondary.js';
import { createChatWidget } from './components/chatWidget.js';
import { FEATURES } from './config/features.js';

router.register('splash', () => createSplashScreen());
router.register('location', () => createLocationScreen());
router.register('setup', () => createAuthScreen());
router.register('login', () => createAuthScreen());
router.register('map', (params) => createMapScreen(params));
router.register('trip', (params) => createTripScreen(params));
router.register('tracking', (params) => createTrackingScreen(params));
router.register('shuttle-dashboard', (params) => createShuttleDashboardScreen(params));
router.register('profile', () => createProfileScreen());
router.register('settings', () => createSettingsScreen());
router.register('support', () => createSupportScreen());
router.register('faqs', () => createFAQsScreen());
router.register('set-route', () => createSetRouteScreen());

document.addEventListener('DOMContentLoaded', () => {
  const isLegacyAdmin =
    window.location.hash === '#admin' ||
    new URLSearchParams(window.location.search).get('admin') === '1';

  if (isLegacyAdmin) {
    window.location.replace('/admin');
    return;
  }

  router.navigate('splash');
  if (FEATURES.BHAYA_AI) {
    createChatWidget();
  }

  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#admin') {
      window.location.replace('/admin');
    }
  });
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
