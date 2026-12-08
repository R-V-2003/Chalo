// Zero-DB Ephemeral In-Memory WebSocket Relay & WebRTC Signaling Server
// Live driver GPS and passenger wait requests stay strictly in RAM with short TTLs
// and are broadcast directly across active route rooms without touching SQLite.
const crypto = require('crypto');

const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const SHUTTLE_TTL_MS = 25000;
const WAIT_TTL_MS = 120000;

function encodeFrame(text, opcode = 0x1) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function encodeControlFrame(payloadBuf, opcode) {
  const len = Math.min(payloadBuf.length, 125);
  const header = Buffer.from([0x80 | opcode, len]);
  return Buffer.concat([header, payloadBuf.subarray(0, len)]);
}

function createRealtimeServer(httpServer) {
  const clients = new Set();
  const shuttles = new Map(); // key: `${routeId}:${peerId}`
  const waitRequests = new Map(); // key: `${routeId}:${peerId}`

  function pruneExpired() {
    const now = Date.now();
    const touchedRoutes = new Set();
    for (const [k, s] of shuttles.entries()) {
      if (now - s.updatedAt > SHUTTLE_TTL_MS) {
        shuttles.delete(k);
        touchedRoutes.add(String(s.routeId));
      }
    }
    for (const [k, w] of waitRequests.entries()) {
      if (now - w.updatedAt > WAIT_TTL_MS) {
        waitRequests.delete(k);
        touchedRoutes.add(String(w.routeId));
      }
    }
    touchedRoutes.forEach(rId => broadcastSnapshot(rId));
  }

  const pruneTimer = setInterval(pruneExpired, 8000);
  if (pruneTimer.unref) pruneTimer.unref();

  function getShuttlesForRoute(routeId) {
    const rStr = String(routeId);
    const list = [];
    for (const s of shuttles.values()) {
      if (rStr === 'all' || String(s.routeId) === rStr) list.push(s);
    }
    return list;
  }

  function getWaitRequestsForRoute(routeId) {
    const rStr = String(routeId);
    const list = [];
    for (const w of waitRequests.values()) {
      if (rStr === 'all' || String(w.routeId) === rStr) list.push(w);
    }
    return list;
  }

  function sendJson(client, obj) {
    if (!client.socket.destroyed) {
      try {
        client.socket.write(encodeFrame(JSON.stringify(obj)));
      } catch {}
    }
  }

  function broadcastToRoute(routeId, payloadObj, excludeClient = null) {
    const rStr = String(routeId);
    const frame = encodeFrame(JSON.stringify(payloadObj));
    for (const client of clients) {
      if (client === excludeClient || client.socket.destroyed) continue;
      if (client.routeId === rStr || client.routeId === 'all' || rStr === 'all') {
        try {
          client.socket.write(frame);
        } catch {}
      }
    }
  }

  function broadcastSnapshot(routeId) {
    broadcastToRoute(routeId, {
      type: 'room:snapshot',
      routeId: String(routeId),
      shuttles: getShuttlesForRoute(routeId),
      waitRequests: getWaitRequestsForRoute(routeId),
    });
  }

  function removePeerState(client) {
    const touched = new Set();
    if (client.driverKey && shuttles.has(client.driverKey)) {
      const s = shuttles.get(client.driverKey);
      shuttles.delete(client.driverKey);
      touched.add(String(s.routeId));
    }
    if (client.passengerKey && waitRequests.has(client.passengerKey)) {
      const w = waitRequests.get(client.passengerKey);
      waitRequests.delete(client.passengerKey);
      touched.add(String(w.routeId));
    }
    touched.forEach(rId => broadcastSnapshot(rId));
  }

  function handleMessage(client, rawText) {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }

    const { type } = msg;
    if (!type) return;

    if (type === 'subscribe') {
      client.routeId = String(msg.routeId || 'all');
      if (msg.peerId) client.peerId = String(msg.peerId);
      sendJson(client, {
        type: 'room:snapshot',
        routeId: client.routeId,
        shuttles: getShuttlesForRoute(client.routeId),
        waitRequests: getWaitRequestsForRoute(client.routeId),
      });
      return;
    }

    if (type === 'driver:update') {
      const rId = String(msg.routeId || client.routeId || '');
      const pId = String(msg.peerId || client.peerId || '');
      if (!rId || !pId) return;
      if (client.driverKey && client.driverKey !== `${rId}:${pId}`) {
        shuttles.delete(client.driverKey);
      }
      const key = `${rId}:${pId}`;
      client.driverKey = key;
      client.peerId = pId;
      shuttles.set(key, {
        peerId: pId,
        routeId: rId,
        name: msg.name || 'Shuttle Driver',
        vehicleNumber: msg.vehicleNumber || 'LOCAL-SHUTTLE',
        seatsFree: msg.seatsFree !== undefined ? Math.max(0, Math.min(6, Number(msg.seatsFree))) : 3,
        lat: Number(msg.lat),
        lng: Number(msg.lng),
        heading: Number(msg.heading || 0),
        updatedAt: Date.now(),
      });
      broadcastToRoute(rId, {
        type: 'shuttles:update',
        routeId: rId,
        shuttles: getShuttlesForRoute(rId),
      });
      return;
    }

    if (type === 'driver:offline') {
      const rId = String(msg.routeId || client.routeId || '');
      const pId = String(msg.peerId || client.peerId || '');
      const key = `${rId}:${pId}`;
      shuttles.delete(key);
      if (client.driverKey === key) client.driverKey = null;
      broadcastToRoute(rId, {
        type: 'shuttles:update',
        routeId: rId,
        shuttles: getShuttlesForRoute(rId),
      });
      return;
    }

    if (type === 'passenger:wait') {
      const rId = String(msg.routeId || client.routeId || '');
      const pId = String(msg.peerId || client.peerId || '');
      if (!rId || !pId) return;
      const key = `${rId}:${pId}`;
      client.passengerKey = key;
      client.peerId = pId;
      waitRequests.set(key, {
        requestId: msg.requestId || `wait-${pId}`,
        peerId: pId,
        routeId: rId,
        passengerName: msg.passengerName || 'Passenger',
        pickupStop: msg.pickupStop || 'Corridor Stop',
        lat: Number(msg.lat),
        lng: Number(msg.lng),
        updatedAt: Date.now(),
      });
      broadcastToRoute(rId, {
        type: 'wait:update',
        routeId: rId,
        waitRequests: getWaitRequestsForRoute(rId),
      });
      return;
    }

    if (type === 'passenger:cancel') {
      const rId = String(msg.routeId || client.routeId || '');
      const pId = String(msg.peerId || client.peerId || '');
      const key = `${rId}:${pId}`;
      waitRequests.delete(key);
      if (client.passengerKey === key) client.passengerKey = null;
      broadcastToRoute(rId, {
        type: 'wait:update',
        routeId: rId,
        waitRequests: getWaitRequestsForRoute(rId),
      });
      return;
    }

    if (type === 'driver:ackWait') {
      const rId = String(msg.routeId || client.routeId || '');
      const passengerPeerId = String(msg.passengerPeerId || '');
      const key = `${rId}:${passengerPeerId}`;
      const existing = waitRequests.get(key);
      if (msg.status === 'picked_up') {
        waitRequests.delete(key);
      } else if (existing) {
        waitRequests.set(key, {
          ...existing,
          acknowledged: true,
          driverName: msg.driverName || 'Shuttle Driver',
          updatedAt: Date.now(),
        });
      }
      broadcastToRoute(rId, {
        type: 'wait:update',
        routeId: rId,
        waitRequests: getWaitRequestsForRoute(rId),
      });
      return;
    }

    // Optional direct WebRTC PeerConnection signaling relay
    if (type === 'webrtc:signal') {
      broadcastToRoute(String(msg.routeId || client.routeId || 'all'), msg, client);
    }
  }

  httpServer.on('upgrade', (req, socket) => {
    const reqUrl = (req.url || '').split('?')[0];
    if (reqUrl !== '/ws') {
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_MAGIC)
      .digest('base64');

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const client = { socket, routeId: 'all', peerId: null, driverKey: null, passengerKey: null };
    clients.add(client);

    let buffer = Buffer.alloc(0);
    let fragChunks = [];
    let fragOpcode = null;

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);

      while (buffer.length >= 2) {
        const b0 = buffer[0];
        const b1 = buffer[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (buffer.length < 4) return;
          payloadLen = buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buffer.length < 10) return;
          payloadLen = Number(buffer.readBigUInt64BE(2));
          offset = 10;
        }

        const maskLen = masked ? 4 : 0;
        if (buffer.length < offset + maskLen + payloadLen) return;

        let payload = buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
        if (masked) {
          const mask = buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i++) {
            unmasked[i] = payload[i] ^ mask[i % 4];
          }
          payload = unmasked;
        }

        buffer = buffer.subarray(offset + maskLen + payloadLen);

        if (opcode === 0x8) {
          try {
            socket.write(encodeControlFrame(payload, 0x8));
            socket.end();
          } catch {}
          return;
        }
        if (opcode === 0x9) {
          try {
            socket.write(encodeControlFrame(payload, 0xA));
          } catch {}
          continue;
        }
        if (opcode === 0xA) continue;

        if (opcode === 0x1 || opcode === 0x2) {
          if (fin) {
            handleMessage(client, payload.toString('utf8'));
          } else {
            fragOpcode = opcode;
            fragChunks = [payload];
          }
        } else if (opcode === 0x0 && fragOpcode !== null) {
          fragChunks.push(payload);
          if (fin) {
            handleMessage(client, Buffer.concat(fragChunks).toString('utf8'));
            fragChunks = [];
            fragOpcode = null;
          }
        }
      }
    });

    const onClose = () => {
      clients.delete(client);
      removePeerState(client);
    };

    socket.on('close', onClose);
    socket.on('error', onClose);
  });

  return {
    getStats: () => ({
      connectedPeers: clients.size,
      activeShuttles: shuttles.size,
      activeWaitRequests: waitRequests.size,
    }),
    getSnapshot: () => ({
      shuttles: getShuttlesForRoute('all'),
      waitRequests: getWaitRequestsForRoute('all'),
    }),
    close: () => clearInterval(pruneTimer),
  };
}

module.exports = { createRealtimeServer };
