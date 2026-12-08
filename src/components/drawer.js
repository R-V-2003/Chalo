// D03 — Clean Side Navigation Drawer (No Add Route option — Admin/Union only)
import { icons } from '../utils/icons.js';
import { router } from '../utils/router.js';
import { localProfile } from '../services/localProfile.js';
import { showToast } from '../utils/toast.js';

let drawerEl = null;
let overlayEl = null;

function getAvatarUrl(name = 'Chalo User') {
  const initials =
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(n => n[0].toUpperCase())
      .join('') || 'C';
  return `data:image/svg+xml,${encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <rect width="64" height="64" rx="32" fill="#22A147"/>
      <text x="32" y="39" font-family="Outfit,Arial,sans-serif" font-size="22" font-weight="700" fill="white" text-anchor="middle">${initials}</text>
    </svg>
  `)}`;
}

export function createDrawer() {
  if (drawerEl && overlayEl) return { overlay: overlayEl, drawer: drawerEl };

  overlayEl = document.createElement('div');
  overlayEl.className = 'drawer-overlay';
  overlayEl.id = 'drawer-overlay';

  drawerEl = document.createElement('div');
  drawerEl.className = 'drawer';
  drawerEl.id = 'drawer';

  function renderDrawerContents() {
    const prof = localProfile.get();
    const isDriver = prof.role === 'shuttle';
    const nextRoleLabel = isDriver ? 'Switch to Passenger Mode' : 'Switch to Driver Mode';
    const avatarSrc = isDriver ? '/icons/dp.jpg' : getAvatarUrl(prof.name);

    drawerEl.innerHTML = `
      <div class="drawer-profile">
        <div class="drawer-avatar">
          <img src="${avatarSrc}" alt="${prof.name}" />
        </div>
        <div class="drawer-user-info">
          <div class="drawer-name">${prof.name}</div>
          <div class="drawer-role-tag">${isDriver ? 'Driver Mode • Local' : 'Passenger Mode • Local'}</div>
        </div>
        <button class="drawer-close-btn" id="drawer-close" aria-label="Close menu">${icons.close}</button>
      </div>

      <button class="drawer-switch-card" id="drawer-switch-mode">
        <span>${nextRoleLabel}</span>
        <span class="drawer-chevron">${icons.chevronRight}</span>
      </button>

      <nav class="drawer-menu">
        <div class="drawer-menu-item" data-page="profile">
          <span class="drawer-item-left"><span class="drawer-ico">${icons.users}</span><span>Local Profile</span></span>
          <span class="drawer-chevron">${icons.chevronRight}</span>
        </div>
        <div class="drawer-menu-item" data-page="${isDriver ? 'shuttle-dashboard' : 'set-route'}">
          <span class="drawer-item-left"><span class="drawer-ico">${icons.route}</span><span>${isDriver ? 'Select Active Route' : 'Explore Corridors'}</span></span>
          <span class="drawer-chevron">${icons.chevronRight}</span>
        </div>
        <div class="drawer-menu-item" data-page="settings">
          <span class="drawer-item-left"><span class="drawer-ico">${icons.settings}</span><span>Settings</span></span>
          <span class="drawer-chevron">${icons.chevronRight}</span>
        </div>
        <div class="drawer-menu-item" data-page="support">
          <span class="drawer-item-left"><span class="drawer-ico">${icons.support}</span><span>Support</span></span>
          <span class="drawer-chevron">${icons.chevronRight}</span>
        </div>
        <div class="drawer-menu-item" data-page="faqs">
          <span class="drawer-item-left"><span class="drawer-ico">${icons.faq}</span><span>FAQs</span></span>
          <span class="drawer-chevron">${icons.chevronRight}</span>
        </div>
      </nav>

      <div class="drawer-spacer"></div>

      <button class="drawer-reset-btn" id="drawer-reset-profile">
        Edit Local Setup
      </button>

      <div class="drawer-footer-card">
        <div class="drawer-footer-title">Ahmedabad, India  •  Currency: ₹ (INR)</div>
        <div class="drawer-footer-sub">Shuttle Corridors Managed by Union Admin</div>
      </div>
    `;

    drawerEl.querySelector('#drawer-close')?.addEventListener('click', closeDrawer);

    drawerEl.querySelector('#drawer-switch-mode')?.addEventListener('click', () => {
      const targetRole = localProfile.get().role === 'shuttle' ? 'passenger' : 'shuttle';
      localProfile.switchRole(targetRole);
      closeDrawer();
      showToast(`Switched to ${targetRole === 'shuttle' ? 'Driver' : 'Passenger'} Mode`);
      setTimeout(() => {
        router.navigate(targetRole === 'shuttle' ? 'shuttle-dashboard' : 'map');
      }, 200);
    });

    drawerEl.querySelectorAll('.drawer-menu-item[data-page]').forEach(item => {
      item.addEventListener('click', () => {
        const page = item.dataset.page;
        closeDrawer();
        setTimeout(() => router.navigate(page), 200);
      });
    });

    drawerEl.querySelector('#drawer-reset-profile')?.addEventListener('click', () => {
      closeDrawer();
      setTimeout(() => router.navigate('setup'), 200);
    });
  }

  renderDrawerContents();
  overlayEl.addEventListener('click', closeDrawer);
  window.addEventListener('chalo-profile-change', renderDrawerContents);

  return { overlay: overlayEl, drawer: drawerEl };
}

export function openDrawer() {
  if (!drawerEl) {
    const created = createDrawer();
    document.body.appendChild(created.overlay);
    document.body.appendChild(created.drawer);
  }
  overlayEl.classList.add('open');
  drawerEl.classList.add('open');
}

export function closeDrawer() {
  if (overlayEl) overlayEl.classList.remove('open');
  if (drawerEl) drawerEl.classList.remove('open');
}
