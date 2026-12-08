// Ephemeral Real-Time P2P Client (WebSocket /ws + BroadcastChannel)
// Relays live shuttle GPS (Driver -> Passenger) and wait requests (Passenger -> Driver)
// strictly through ephemeral RAM rooms without touching any SQLite user/driver tables.
import { localProfile } from './localProfile.js';

function getWsUrl() {
  const apiBase = import.meta.env.VITE_API_BASE_URL || '';
  if (apiBase && apiBase.startsWith('http')) {
    return apiBase.replace(/^http/, 'ws') + '/ws';
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

class RealtimeClient {
  constructor() {
    this.ws = null;
    this.channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('chalo-realtime-v2') : null;
    this.currentRouteId = 'all';
    this.shuttlesMap = new Map(); // key: `${routeId}:${peerId}`
    this.waitsMap = new Map();    // key: `${routeId}:${peerId}`
    this.shuttleListeners = new Set();
    this.waitListeners = new Set();
    this.reconnectTimer = null;

    if (this.channel) {
      this.channel.onmessage = (e) => {
        if (e?.data) this._handleMessage(e.data, false);
      };
    }
    this._connect();
  }

  _connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      this.ws = new WebSocket(getWsUrl());
      this.ws.onopen = () => {
        this._sendWs({
          type: 'subscribe',
          routeId: String(this.currentRouteId || 'all'),
          peerId: localProfile.get().peerId,
        });
      };
      this.ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          this._handleMessage(data, true);
        } catch {}
      };
      this.ws.onclose = () => {
        this.ws = null;
        if (!this.reconnectTimer) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this._connect();
          }, 2500);
        }
      };
      this.ws.onerror = () => {};
    } catch {}
  }

  _sendWs(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {}
    }
  }

  _emitAndSend(payload) {
    this._sendWs(payload);
    if (this.channel) {
      try {
        this.channel.postMessage(payload);
      } catch {}
    }
  }

  _handleMessage(msg, fromServer) {
    if (!msg || !msg.type) return;

    if (msg.type === 'room:snapshot') {
      const rStr = String(msg.routeId || 'all');
      if (fromServer) {
        if (rStr === 'all') {
          this.shuttlesMap.clear();
          this.waitsMap.clear();
        } else {
          for (const k of this.shuttlesMap.keys()) if (k.startsWith(`${rStr}:`)) this.shuttlesMap.delete(k);
          for (const k of this.waitsMap.keys()) if (k.startsWith(`${rStr}:`)) this.waitsMap.delete(k);
        }
      }
      (msg.shuttles || []).forEach(s => this.shuttlesMap.set(`${s.routeId}:${s.peerId}`, s));
      (msg.waitRequests || []).forEach(w => this.waitsMap.set(`${w.routeId}:${w.peerId}`, w));
      this._notifyShuttles();
      this._notifyWaits();
      return;
    }

    if (msg.type === 'shuttles:update') {
      const rStr = String(msg.routeId);
      for (const k of this.shuttlesMap.keys()) if (k.startsWith(`${rStr}:`)) this.shuttlesMap.delete(k);
      (msg.shuttles || []).forEach(s => this.shuttlesMap.set(`${s.routeId}:${s.peerId}`, s));
      this._notifyShuttles();
      return;
    }

    if (msg.type === 'wait:update') {
      const rStr = String(msg.routeId);
      for (const k of this.waitsMap.keys()) if (k.startsWith(`${rStr}:`)) this.waitsMap.delete(k);
      (msg.waitRequests || []).forEach(w => this.waitsMap.set(`${w.routeId}:${w.peerId}`, w));
      this._notifyWaits();
      return;
    }

    // BroadcastChannel direct fallback between tabs on same origin
    if (msg.type === 'driver:update') {
      const key = `${msg.routeId}:${msg.peerId}`;
      this.shuttlesMap.set(key, { ...msg, updatedAt: Date.now() });
      this._notifyShuttles();
    } else if (msg.type === 'driver:offline') {
      this.shuttlesMap.delete(`${msg.routeId}:${msg.peerId}`);
      this._notifyShuttles();
    } else if (msg.type === 'passenger:wait') {
      const key = `${msg.routeId}:${msg.peerId}`;
      this.waitsMap.set(key, { ...msg, updatedAt: Date.now() });
      this._notifyWaits();
    } else if (msg.type === 'passenger:cancel') {
      this.waitsMap.delete(`${msg.routeId}:${msg.peerId}`);
      this._notifyWaits();
    } else if (msg.type === 'driver:ackWait') {
      const key = `${msg.routeId}:${msg.passengerPeerId}`;
      if (msg.status === 'picked_up') {
        this.waitsMap.delete(key);
      } else if (this.waitsMap.has(key)) {
        this.waitsMap.set(key, {
          ...this.waitsMap.get(key),
          acknowledged: true,
          driverName: msg.driverName || 'Shuttle Driver',
          updatedAt: Date.now(),
        });
      }
      this._notifyWaits();
    }
  }

  subscribe(routeId = 'all') {
    this.currentRouteId = String(routeId || 'all');
    this._connect();
    this._sendWs({
      type: 'subscribe',
      routeId: this.currentRouteId,
      peerId: localProfile.get().peerId,
    });
  }

  broadcastDriverLocation({ routeId, lat, lng, heading = 0, seatsFree = null }) {
    const prof = localProfile.get();
    const payload = {
      type: 'driver:update',
      routeId: String(routeId),
      peerId: prof.peerId,
      name: prof.name || 'Driver',
      vehicleNumber: prof.vehicleNumber || 'GJ 01 BX 1234',
      seatsFree: seatsFree !== null ? Number(seatsFree) : Number(prof.seatsFree ?? 3),
      lat: Number(lat),
      lng: Number(lng),
      heading: Number(heading || 0),
    };
    this._emitAndSend(payload);
  }

  ackWaitRequest({ routeId, passengerPeerId, status = 'acknowledged' }) {
    const prof = localProfile.get();
    this._emitAndSend({
      type: 'driver:ackWait',
      routeId: String(routeId),
      passengerPeerId: String(passengerPeerId),
      driverName: prof.name || 'Shuttle Driver',
      status,
    });
  }

  goOffline(routeId) {
    const prof = localProfile.get();
    this._emitAndSend({
      type: 'driver:offline',
      routeId: String(routeId),
      peerId: prof.peerId,
    });
  }

  sendWaitRequest({ routeId, lat, lng, pickupStop }) {
    const prof = localProfile.get();
    const payload = {
      type: 'passenger:wait',
      requestId: `wait-${prof.peerId}-${Date.now()}`,
      routeId: String(routeId),
      peerId: prof.peerId,
      passengerName: prof.name || 'Passenger',
      pickupStop: pickupStop || 'Nearby Stop',
      lat: Number(lat),
      lng: Number(lng),
    };
    this._emitAndSend(payload);
    return payload;
  }

  cancelWaitRequest(routeId) {
    const prof = localProfile.get();
    this._emitAndSend({
      type: 'passenger:cancel',
      routeId: String(routeId),
      peerId: prof.peerId,
    });
  }

  getLiveShuttles(routeId = null) {
    const now = Date.now();
    const list = [];
    for (const [k, s] of this.shuttlesMap.entries()) {
      if (now - (s.updatedAt || now) > 30000) {
        this.shuttlesMap.delete(k);
        continue;
      }
      if (!routeId || String(s.routeId) === String(routeId)) list.push(s);
    }
    return list;
  }

  getWaitRequests(routeId = null) {
    const now = Date.now();
    const list = [];
    for (const [k, w] of this.waitsMap.entries()) {
      if (now - (w.updatedAt || now) > 125000) {
        this.waitsMap.delete(k);
        continue;
      }
      if (!routeId || String(w.routeId) === String(routeId)) list.push(w);
    }
    return list;
  }

  onShuttles(fn) {
    this.shuttleListeners.add(fn);
    return () => this.shuttleListeners.delete(fn);
  }

  onWaitRequests(fn) {
    this.waitListeners.add(fn);
    return () => this.waitListeners.delete(fn);
  }

  _notifyShuttles() {
    this.shuttleListeners.forEach(fn => {
      try { fn(); } catch {}
    });
  }

  _notifyWaits() {
    this.waitListeners.forEach(fn => {
      try { fn(); } catch {}
    });
  }
}

export const realtime = new RealtimeClient();
