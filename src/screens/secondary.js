// Secondary Screens — Local Profile, Favorite Corridors, Settings, Support, FAQs
import { icons } from '../utils/icons.js';
import { router } from '../utils/router.js';
import { showToast } from '../utils/toast.js';
import { api } from '../api.js';
import { localProfile } from '../services/localProfile.js';

export function createProfileScreen() {
  const screen = document.createElement('div');
  screen.className = 'screen settings-screen';
  const prof = localProfile.get();

  screen.innerHTML = `
    <div class="settings-header">
      <button class="settings-back-btn" id="profile-back">${icons.arrowLeft}</button>
      <h2>Local Profile</h2>
      <button class="settings-action-btn" id="btn-edit-local">Edit</button>
    </div>
    <div class="settings-body">
      <div class="profile-hero-card">
        <div class="profile-av-box">${prof.role === 'shuttle' ? icons.driverPhoto : `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`}</div>
        <h3 id="prof-disp-name">${prof.name}</h3>
        <span class="pill-green-soft">${prof.role === 'shuttle' ? 'Shuttle Driver (Local)' : 'Passenger (Local)'}</span>
      </div>

      <div class="settings-group">
        <div class="settings-group-title">Device-Only Details</div>
        <div class="settings-item">
          <span class="settings-item-label">Display Name</span>
          <span class="settings-item-value">${prof.name}</span>
        </div>
        <div class="settings-item">
          <span class="settings-item-label">Active Role</span>
          <span class="settings-item-value">${prof.role === 'shuttle' ? 'Shuttle Driver' : 'Passenger'}</span>
        </div>
        <div class="settings-item">
          <span class="settings-item-label">City</span>
          <span class="settings-item-value">${prof.city}</span>
        </div>
        <div class="settings-item">
          <span class="settings-item-label">Server DB Storage</span>
          <span class="settings-item-value" style="color:var(--green-dark);font-weight:700;">None (Zero PII)</span>
        </div>
      </div>

      <button class="btn-cta-yellow" id="btn-goto-setup">Update Local Setup / Switch Role</button>
    </div>
  `;

  setTimeout(() => {
    screen.querySelector('#profile-back')?.addEventListener('click', () => router.back());
    screen.querySelector('#btn-edit-local')?.addEventListener('click', () => router.navigate('setup'));
    screen.querySelector('#btn-goto-setup')?.addEventListener('click', () => router.navigate('setup'));
  }, 0);
  return screen;
}

export function createSettingsScreen() {
  const screen = document.createElement('div');
  screen.className = 'screen settings-screen';
  screen.innerHTML = `
    <div class="settings-header">
      <button class="settings-back-btn" id="settings-back">${icons.arrowLeft}</button>
      <h2>Settings</h2>
    </div>
    <div class="settings-body">
      <div class="settings-group">
        <div class="settings-group-title">Prototype Preferences</div>
        <div class="settings-item"><span class="settings-item-label">Mode</span><span class="settings-item-value">Shuttle Prototype v2</span></div>
        <div class="settings-item"><span class="settings-item-label">Region</span><span class="settings-item-value">Ahmedabad, India</span></div>
        <div class="settings-item"><span class="settings-item-label">Currency</span><span class="settings-item-value">₹ (INR)</span></div>
        <div class="settings-item"><span class="settings-item-label">Data Storage</span><span class="settings-item-value">Local Device + Route-Only DB</span></div>
      </div>
      <button class="btn-track-cancel" id="btn-clear-local" style="width:100%;">Reset Local Device Data</button>
    </div>
  `;
  setTimeout(() => {
    screen.querySelector('#settings-back')?.addEventListener('click', () => router.back());
    screen.querySelector('#btn-clear-local')?.addEventListener('click', () => {
      localProfile.clear();
      showToast('Local profile cleared');
      router.navigate('setup');
    });
  }, 0);
  return screen;
}

export function createSupportScreen() {
  const screen = document.createElement('div');
  screen.className = 'screen settings-screen';
  screen.innerHTML = `
    <div class="settings-header">
      <button class="settings-back-btn" id="support-back">${icons.arrowLeft}</button>
      <h2>Support</h2>
    </div>
    <div class="settings-body">
      <div class="settings-group">
        <div class="settings-group-title">Help Desk</div>
        <div class="settings-item" id="s-call"><span class="settings-item-label">Helpline</span><span class="settings-item-value">1800-123-4567</span></div>
        <div class="settings-item"><span class="settings-item-label">Email</span><span class="settings-item-value">support@chalo.app</span></div>
      </div>
    </div>
  `;
  setTimeout(() => {
    screen.querySelector('#support-back')?.addEventListener('click', () => router.back());
    screen.querySelector('#s-call')?.addEventListener('click', () => showToast('Calling 1800-123-4567...'));
  }, 0);
  return screen;
}

export function createFAQsScreen() {
  const screen = document.createElement('div');
  screen.className = 'screen settings-screen';
  const faqs = [
    { q: 'Does CHALO store my personal data on a server?', a: 'No. In this shuttle prototype, your name, role, and location preferences live locally on your device and are shared only transiently with peers during an active ride.' },
    { q: 'How does Vyara calculate Shuttle First / Cheapest / Fastest?', a: 'Vyara and the Route Finder project your origin and destination onto active shuttle corridors, calculate walking meters and 1-transfer crossings, and rank by your selected filter.' },
    { q: 'Who can add or edit shuttle routes?', a: 'Shuttle routes are curated and published only by Chalo Admin or authorized Union leads so commuters always see verified corridors.' },
  ];
  screen.innerHTML = `
    <div class="settings-header">
      <button class="settings-back-btn" id="faqs-back">${icons.arrowLeft}</button>
      <h2>FAQs</h2>
    </div>
    <div class="settings-body">
      <div class="settings-group">
        ${faqs.map(f => `
          <div class="settings-item" style="flex-direction:column;align-items:flex-start;gap:6px;">
            <strong>${f.q}</strong>
            <span style="font-size:0.85rem;color:var(--text-sec);line-height:1.45;">${f.a}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
  setTimeout(() => screen.querySelector('#faqs-back')?.addEventListener('click', () => router.back()), 0);
  return screen;
}

export function createSetRouteScreen() {
  const screen = document.createElement('div');
  screen.className = 'screen settings-screen';
  screen.innerHTML = `
    <div class="settings-header">
      <button class="settings-back-btn" id="setroute-back">${icons.arrowLeft}</button>
      <h2>Active Shuttle Corridors</h2>
    </div>
    <div class="settings-body" id="setroute-list">
      <div class="loading-box"><div class="map-loading-spinner"></div></div>
    </div>
  `;
  setTimeout(async () => {
    screen.querySelector('#setroute-back')?.addEventListener('click', () => router.back());
    const list = screen.querySelector('#setroute-list');
    try {
      const routes = await api.getRoutes();
      list.innerHTML = routes.map(r => `
        <button class="d01-route-card" data-id="${r.id}">
          <div>
            <div class="d01-r-name">${r.name}</div>
            <div class="d01-r-meta">${r.distance} km • Every ${r.frequency_min || 6} min</div>
          </div>
          <span class="rc-fare-pill">₹${r.fare}</span>
        </button>
      `).join('');
      list.querySelectorAll('.d01-route-card').forEach(btn => {
        btn.addEventListener('click', () => {
          const rId = Number(btn.dataset.id);
          router.navigate('map', { routeId: rId });
        });
      });
    } catch (err) {
      list.innerHTML = `<div class="empty-plan-card">${err.message}</div>`;
    }
  }, 0);
  return screen;
}
