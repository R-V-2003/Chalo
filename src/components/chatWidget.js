// P09 — Vyara AI Assistant (Face Avatar /icons/dp.jpg + Groq Grounded Multi-Turn + 3 Filters)
import { api } from '../api.js';
import { icons } from '../utils/icons.js';
import { router } from '../utils/router.js';
import { locationService } from '../services/location.js';
import { localProfile } from '../services/localProfile.js';

let chatContainer = null;
let messagesArea = null;
let chatInput = null;
let isOpen = false;
let currentPref = 'best'; // 'best' | 'cheapest' | 'fastest'
let lastPlanContext = null;
let chatHistory = []; // multi-turn memory

function formatTextHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>')
    .replace(/(₹\d+)/g, '<strong class="nav-fare-inline">$1</strong>');
}

function appendUserMessage(text) {
  const b = document.createElement('div');
  b.className = 'chat-msg chat-msg-user';
  b.textContent = text;
  messagesArea.appendChild(b);
  messagesArea.scrollTop = messagesArea.scrollHeight;
}

function appendBotResponse({ reply, plans = [], origin = null, destination = null, appliedPreference = 'best' }) {
  const wrap = document.createElement('div');
  wrap.className = 'chat-msg chat-msg-bot';

  let html = `<div class="vyara-reply-text">${formatTextHtml(reply)}</div>`;

  if (Array.isArray(plans) && plans.length > 0) {
    lastPlanContext = { origin, destination, options: plans, appliedPreference };
    const topPlan = plans[0];
    html += `
      <div class="vyara-plan-card">
        <div class="bpc-top">
          <span class="bpc-badge-pill">Vyara Pick • ${appliedPreference === 'cheapest' ? 'Cheapest' : appliedPreference === 'fastest' ? 'Fastest' : 'Shuttle First'}</span>
          <span class="bpc-metrics">${topPlan.totalDurationMin} min • ₹${topPlan.totalFareInr}</span>
        </div>
        <div class="bpc-title">${topPlan.title}</div>
        <div class="bpc-steps">
          ${topPlan.steps.map((s, i) => `<div class="bpc-step">${i + 1}. ${s.summary}</div>`).join('')}
        </div>
        <button class="btn-show-on-map" data-plan-idx="0">Show Step-by-Step on Map</button>
      </div>
    `;
  }

  wrap.innerHTML = html;

  wrap.querySelector('.btn-show-on-map')?.addEventListener('click', () => {
    if (!lastPlanContext) return;
    closeChat();
    if (router.currentScreen === 'map') {
      window.dispatchEvent(new CustomEvent('chalo-show-plan', {
        detail: { planData: lastPlanContext, planOption: lastPlanContext.options[0] },
      }));
    } else {
      router.navigate('map', { planData: lastPlanContext, planOption: lastPlanContext.options[0] });
    }
  });

  messagesArea.appendChild(wrap);
  messagesArea.scrollTop = messagesArea.scrollHeight;
}

async function sendMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return;

  if (chatInput) chatInput.value = '';
  appendUserMessage(text);

  const typing = document.createElement('div');
  typing.className = 'chat-msg chat-msg-bot chat-typing';
  typing.textContent = 'Vyara is finding your best shuttle route...';
  messagesArea.appendChild(typing);
  messagesArea.scrollTop = messagesArea.scrollHeight;

  try {
    const pos = locationService.getPosition();
    const res = await api.chat(text, pos, currentPref, chatHistory);
    typing.remove();

    chatHistory.push({ role: 'user', content: text, origin: res.origin, destination: res.destination });
    chatHistory.push({ role: 'assistant', content: res.reply, origin: res.origin, destination: res.destination });
    if (chatHistory.length > 10) chatHistory = chatHistory.slice(-10);

    appendBotResponse(res);
  } catch (err) {
    typing.remove();
    appendBotResponse({ reply: `Could not reach Vyara server (${err.message}).` });
  }
}

function buildPanel() {
  const panel = document.createElement('div');
  panel.className = 'chat-panel';
  panel.id = 'chat-panel';

  const prof = localProfile.get();

  panel.innerHTML = `
    <div class="chat-panel-header">
      <div class="vyara-hdr-left">
        <div class="vyara-av-ring">
          ${icons.vyaraFace}
          <span class="vyara-online-dot"></span>
        </div>
        <div>
          <div class="vyara-hdr-title">Vyara</div>
          <div class="vyara-hdr-sub">AI Shuttle Assistant • Ahmedabad</div>
        </div>
      </div>
      <button class="hdr-circle-btn" id="chat-close-btn" aria-label="Close Vyara">${icons.close}</button>
    </div>

    <div class="vyara-pref-bar" id="vyara-pref-bar">
      <button class="filter-chip active" data-pref="best">Shuttle First</button>
      <button class="filter-chip" data-pref="cheapest">Cheapest ₹</button>
      <button class="filter-chip" data-pref="fastest">Fastest</button>
    </div>

    <div class="chat-messages" id="chat-messages">
      <div class="chat-msg chat-msg-bot">
        Kem Cho ${prof.name.split(' ')[0]}! Main hoon <strong>Vyara</strong>. Tell me where you want to go and I'll calculate exact walking meters, nearest boarding shuttle, transfers, and fares.
      </div>
    </div>

    <div class="chat-quick-row">
      <button class="chat-quick-chip" data-q="Which shuttle corridors are closest to me?">Routes near me</button>
      <button class="chat-quick-chip" data-q="Show me the cheapest shuttle options near me">Cheapest options</button>
      <button class="chat-quick-chip" data-q="Fastest shuttle route from my location right now">Fastest shuttle</button>
    </div>

    <div class="chat-composer">
      <input type="text" id="chat-input-box" placeholder="Ask Vyara for any destination or fare..." autocomplete="off" />
      <button id="chat-send-btn" class="chat-send-circle" aria-label="Send">${icons.send}</button>
    </div>
  `;

  messagesArea = panel.querySelector('#chat-messages');
  chatInput = panel.querySelector('#chat-input-box');

  panel.querySelector('#chat-close-btn')?.addEventListener('click', closeChat);

  panel.querySelectorAll('#vyara-pref-bar .filter-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      currentPref = btn.dataset.pref;
      panel.querySelectorAll('#vyara-pref-bar .filter-chip').forEach(c =>
        c.classList.toggle('active', c === btn)
      );
    });
  });

  panel.querySelectorAll('.chat-quick-chip').forEach(chip => {
    chip.addEventListener('click', () => sendMessage(chip.dataset.q));
  });

  panel.querySelector('#chat-send-btn')?.addEventListener('click', () => sendMessage(chatInput.value));
  chatInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendMessage(chatInput.value);
  });

  return panel;
}

export function createChatWidget() {
  if (chatContainer) return chatContainer;
  chatContainer = document.createElement('div');
  chatContainer.className = 'chat-widget';
  chatContainer.id = 'chat-widget';

  // Floating Vyara Face Pill (uses user's portrait avatar /icons/dp.jpg cleanly)
  const fab = document.createElement('button');
  fab.className = 'chat-fab';
  fab.id = 'chat-fab-btn';
  fab.title = 'Ask Vyara AI';
  fab.innerHTML = `
    <span class="chat-fab-avatar-wrap">
      ${icons.vyaraFace}
      <span class="chat-fab-online-dot"></span>
    </span>
    <span class="chat-fab-name-tag">Vyara</span>
  `;

  const panel = buildPanel();
  fab.addEventListener('click', () => (isOpen ? closeChat() : openChat()));

  window.addEventListener('chalo-ask-vyara', (e) => {
    openChat();
    if (e.detail?.prompt) {
      setTimeout(() => sendMessage(e.detail.prompt), 250);
    }
  });

  chatContainer.appendChild(fab);
  chatContainer.appendChild(panel);
  document.body.appendChild(chatContainer);

  const PASSENGER_CHAT_SCREENS = new Set(['map', 'set-route', 'faqs']);
  function syncVisibility(screenName) {
    const visible = PASSENGER_CHAT_SCREENS.has(screenName);
    chatContainer.style.display = visible ? 'block' : 'none';
    if (!visible && isOpen) closeChat();
  }
  syncVisibility(router.currentScreen);
  window.addEventListener('chalo-route-change', (e) => {
    syncVisibility(e.detail?.name || router.currentScreen);
  });

  return chatContainer;
}

export function openChat() {
  isOpen = true;
  chatContainer?.querySelector('.chat-fab')?.classList.add('hidden');
  chatContainer?.querySelector('.chat-panel')?.classList.add('open');
  setTimeout(() => chatInput?.focus(), 200);
}

export function closeChat() {
  isOpen = false;
  chatContainer?.querySelector('.chat-fab')?.classList.remove('hidden');
  chatContainer?.querySelector('.chat-panel')?.classList.remove('open');
}
