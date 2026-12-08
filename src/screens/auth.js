// P03 — Local Quick Setup (Zero Server DB User/Driver Accounts)
import { icons } from '../utils/icons.js';
import { router } from '../utils/router.js';
import { localProfile } from '../services/localProfile.js';
import { showToast } from '../utils/toast.js';

export function createAuthScreen() {
  const prof = localProfile.get();
  const screen = document.createElement('div');
  screen.className = 'screen setup-screen';
  screen.id = 'setup-screen';

  screen.innerHTML = `
    <div class="setup-header-band">
      <div class="setup-top-copy">
        <h1>Quick Local Profile</h1>
        <p>Saved only on your device • Shared directly when you ride</p>
      </div>
    </div>

    <form id="local-setup-form" class="setup-sheet">
      <div class="setup-field-card">
        <label class="setup-field-label" for="setup-name">YOUR DISPLAY NAME (LOCAL)</label>
        <input type="text" id="setup-name" class="setup-input" value="${prof.setupDone ? prof.name : ''}" placeholder="Enter your name (e.g. Rohan)" required />
      </div>

      <div class="setup-field-card">
        <label class="setup-field-label" for="setup-city">CITY CORRIDORS</label>
        <select id="setup-city" class="setup-input">
          <option value="Ahmedabad, Gujarat" selected>Ahmedabad, Gujarat</option>
        </select>
      </div>

      <div class="setup-role-label">CHOOSE MODE</div>
      <div class="role-selector">
        <label class="role-option">
          <input type="radio" name="setup-role" value="passenger" ${prof.role !== 'shuttle' ? 'checked' : ''} />
          <div class="role-card">
            <div class="role-icon-box">${icons.users}</div>
            <div class="role-name">Passenger</div>
            <div class="role-desc">Find routes &amp; live shuttles</div>
          </div>
        </label>
        <label class="role-option">
          <input type="radio" name="setup-role" value="shuttle" ${prof.role === 'shuttle' ? 'checked' : ''} />
          <div class="role-card">
            <div class="role-icon-box">${icons.route}</div>
            <div class="role-name">Shuttle Driver</div>
            <div class="role-desc">Broadcast live GPS directly</div>
          </div>
        </label>
      </div>

      <div class="setup-field-card" id="driver-plate-group" style="display:${prof.role === 'shuttle' ? 'block' : 'none'};">
        <label class="setup-field-label" for="setup-plate">AUTO NUMBER PLATE (LOCAL)</label>
        <input type="text" id="setup-plate" class="setup-input" value="${prof.setupDone && prof.vehicleNumber ? prof.vehicleNumber : ''}" placeholder="Enter auto plate (e.g. GJ 01 AB 4321)" maxlength="16" ${prof.role === 'shuttle' ? 'required' : ''} />
      </div>

      <div class="privacy-pill-card">
        <strong>Privacy Note:</strong> Only shuttle corridors live in the server DB. Your name &amp; live GPS are shared directly peer-to-peer during an active ride.
      </div>

      <button type="submit" class="btn-cta-green" id="btn-setup-continue">
        ${prof.role === 'shuttle' ? 'Continue as Shuttle Driver' : 'Continue as Passenger'}
      </button>
    </form>
  `;

  setTimeout(() => {
    const form = screen.querySelector('#local-setup-form');
    const plateGroup = screen.querySelector('#driver-plate-group');
    const plateInput = form.querySelector('#setup-plate');
    const submitBtn = screen.querySelector('#btn-setup-continue');
    const roleInputs = form.querySelectorAll('input[name="setup-role"]');

    roleInputs.forEach(radio => {
      radio.addEventListener('change', () => {
        const isDriver = radio.value === 'shuttle';
        plateGroup.style.display = isDriver ? 'block' : 'none';
        if (plateInput) plateInput.required = isDriver;
        submitBtn.textContent = isDriver ? 'Continue as Shuttle Driver' : 'Continue as Passenger';
      });
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = form.querySelector('#setup-name').value.trim() || 'Commuter';
      const city = form.querySelector('#setup-city').value;
      const role = form.querySelector('input[name="setup-role"]:checked')?.value || 'passenger';
      const vehicleNumber = (form.querySelector('#setup-plate')?.value || '').trim().toUpperCase();

      localProfile.save({
        name,
        city,
        role,
        vehicleNumber,
        setupDone: true,
      });

      showToast(`Ready as ${name} (${role === 'shuttle' ? 'Driver' : 'Passenger'})`);
      router.navigate(role === 'shuttle' ? 'shuttle-dashboard' : 'map');
    });
  }, 0);

  return screen;
}
