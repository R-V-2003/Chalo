// Local-Only Passenger & Driver Profile Service
// Zero user/driver credentials or PII ever sent to a central database.
import { storage } from '../utils/storage.js';

const PROFILE_KEY = 'local_profile';
const REVIEWS_KEY = 'local_reviews';

function generatePeerId() {
  return 'peer-' + Math.random().toString(36).slice(2, 10);
}

export const localProfile = {
  get() {
    const existing = storage.get(PROFILE_KEY);
    if (existing && existing.peerId) return existing;
    const defaults = {
      peerId: generatePeerId(),
      name: 'Commuter',
      role: 'passenger', // 'passenger' | 'shuttle'
      city: 'Ahmedabad, Gujarat',
      vehicleNumber: 'GJ 01 BX 1234',
      seatsFree: 3,
      activeRouteId: null,
      setupDone: false,
      favorites: [],
    };
    storage.set(PROFILE_KEY, defaults);
    return defaults;
  },

  save(patch = {}) {
    const next = { ...this.get(), ...patch };
    storage.set(PROFILE_KEY, next);
    window.dispatchEvent(new CustomEvent('chalo-profile-change', { detail: next }));
    return next;
  },

  isSetup() {
    return Boolean(this.get().setupDone);
  },

  switchRole(role) {
    const normalized = role === 'shuttle' ? 'shuttle' : 'passenger';
    return this.save({ role: normalized, setupDone: true });
  },

  setActiveRouteId(routeId) {
    return this.save({ activeRouteId: routeId });
  },

  clear() {
    storage.remove(PROFILE_KEY);
    storage.remove(REVIEWS_KEY);
    const fresh = this.get();
    window.dispatchEvent(new CustomEvent('chalo-profile-change', { detail: fresh }));
    return fresh;
  },

  getReviews(routeId) {
    const all = storage.get(REVIEWS_KEY, {});
    return all[String(routeId)] || [];
  },

  addReview(routeId, { rating, text, author }) {
    const all = storage.get(REVIEWS_KEY, {});
    const key = String(routeId);
    const list = all[key] || [];
    list.unshift({
      rating: Number(rating) || 5,
      text: String(text || '').trim(),
      author: author || this.get().name,
      createdAt: new Date().toISOString(),
    });
    all[key] = list.slice(0, 20);
    storage.set(REVIEWS_KEY, all);
    return all[key];
  },
};
