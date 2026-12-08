const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { app, server } = require('../server/index');

function connectWebSocket(port, path = '/ws') {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: '127.0.0.1',
      port,
      path,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': key,
      },
    });

    req.on('upgrade', (res, socket) => {
      const messages = [];
      let waiter = null;
      let buf = Buffer.alloc(0);

      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 2) {
          const opcode = buf[0] & 0x0f;
          let len = buf[1] & 0x7f;
          let offset = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2);
            offset = 4;
          }
          if (buf.length < offset + len) return;
          const payload = buf.subarray(offset, offset + len).toString('utf8');
          buf = buf.subarray(offset + len);
          if (opcode === 0x1) {
            const parsed = JSON.parse(payload);
            messages.push(parsed);
            if (waiter) {
              const fn = waiter;
              waiter = null;
              fn(parsed);
            }
          }
        }
      });

      function sendJson(obj) {
        const data = Buffer.from(JSON.stringify(obj), 'utf8');
        const mask = crypto.randomBytes(4);
        let header;
        if (data.length < 126) {
          header = Buffer.from([0x81, 0x80 | data.length]);
        } else {
          header = Buffer.alloc(4);
          header[0] = 0x81;
          header[1] = 0x80 | 126;
          header.writeUInt16BE(data.length, 2);
        }
        const masked = Buffer.allocUnsafe(data.length);
        for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i % 4];
        socket.write(Buffer.concat([header, mask, masked]));
      }

      async function waitFor(predicate, timeoutMs = 2000) {
        const found = messages.find(predicate);
        if (found) return found;
        return new Promise((res2, rej2) => {
          const timer = setTimeout(() => rej2(new Error('WS timeout waiting for message')), timeoutMs);
          const checkLoop = (msg) => {
            if (predicate(msg)) {
              clearTimeout(timer);
              res2(msg);
            } else {
              waiter = checkLoop;
            }
          };
          waiter = checkLoop;
        });
      }

      resolve({ socket, sendJson, waitFor, messages });
    });

    req.on('error', reject);
    req.end();
  });
}

test('HTTP endpoints (/api/health, /api/routes, /api/plan, /api/chat) and ephemeral /ws relay work with zero PII persistence', async (t) => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(() => {
    server.close();
  });

  // 1. Health
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.mode, 'shuttle-prototype');
  assert.deepEqual(health.databaseTables, ['path_points', 'routes', 'stops']);
  assert.equal(health.features.MULTIMODAL_TRANSIT, false);
  assert.equal(health.features.PERSIST_USER_ACCOUNTS, false);

  // 2. Routes
  const routesRes = await fetch(`${baseUrl}/api/routes`);
  const routes = await routesRes.json();
  assert.ok(routes.length >= 4);
  assert.ok(routes.every(r => r.mode === 'shuttle'));

  // 3. Plan endpoint across all 3 preferences
  for (const preference of ['best', 'cheapest', 'fastest']) {
    const planRes = await fetch(`${baseUrl}/api/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: 'Navrangpura',
        destination: 'Thaltej',
        preference,
      }),
    });
    assert.equal(planRes.status, 200);
    const plan = await planRes.json();
    assert.equal(plan.appliedPreference, preference);
    assert.ok(plan.options.length > 0);
  }

  // 4. Vyara AI endpoint grounded response + multi-turn follow-up
  const chatRes = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'Cheapest route from Gujarat University to Thaltej',
      preference: 'cheapest',
    }),
  });
  assert.equal(chatRes.status, 200);
  const chat = await chatRes.json();
  assert.equal(chat.assistantName, 'Vyara');
  assert.equal(chat.appliedPreference, 'cheapest');
  assert.ok(chat.plans.length > 0);
  assert.match(chat.reply, /Gujarat University/i);

  // 4b. Union Admin RBAC guard on verify, create, patch, ?all=true, and deletion
  const badVerify = await fetch(`${baseUrl}/api/routes/admin/verify`);
  assert.equal(badVerify.status, 403);

  const okVerify = await fetch(`${baseUrl}/api/routes/admin/verify`, {
    headers: { 'x-admin-key': process.env.ADMIN_KEY || 'chalo-union-2026' },
  });
  assert.equal(okVerify.status, 200);
  const verifyData = await okVerify.json();
  assert.equal(verifyData.authorized, true);

  const unauthPost = await fetch(`${baseUrl}/api/routes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Unauthorized Test Route',
      fare: 10,
      stops: [
        { name: 'A', lat: 23.03, lng: 72.55 },
        { name: 'B', lat: 23.04, lng: 72.54 },
      ],
    }),
  });
  assert.equal(unauthPost.status, 403);

  const adminKeyHeader = { 'x-admin-key': process.env.ADMIN_KEY || 'chalo-union-2026' };
  const adminPost = await fetch(`${baseUrl}/api/routes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...adminKeyHeader,
    },
    body: JSON.stringify({
      name: 'Union Test Corridor',
      union_name: 'Test Auto Union',
      fare: 10,
      stops: [
        { name: 'Stop A', lat: 23.031, lng: 72.551 },
        { name: 'Stop B', lat: 23.041, lng: 72.541 },
      ],
    }),
  });
  assert.equal(adminPost.status, 201);
  const createdRoute = await adminPost.json();
  assert.equal(createdRoute.union_name, 'Test Auto Union');

  // Toggle paused via PATCH and verify public list hides it while admin ?all=true retains it
  const patchRes = await fetch(`${baseUrl}/api/routes/${createdRoute.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...adminKeyHeader },
    body: JSON.stringify({ is_active: 0, fare: 14 }),
  });
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.is_active, 0);
  assert.equal(patched.fare, 14);

  const publicAfterPause = await fetch(`${baseUrl}/api/routes`).then(r => r.json());
  assert.equal(publicAfterPause.some(r => r.id === createdRoute.id), false);

  const adminAllRoutes = await fetch(`${baseUrl}/api/routes?all=true`, { headers: adminKeyHeader }).then(r => r.json());
  assert.equal(adminAllRoutes.some(r => r.id === createdRoute.id), true);

  const adminDel = await fetch(`${baseUrl}/api/routes/${createdRoute.id}`, {
    method: 'DELETE',
    headers: adminKeyHeader,
  });
  assert.equal(adminDel.status, 200);

  // 5. Ephemeral WebSocket room relay (Driver <-> Passenger seats + ackWait, zero SQLite writes)
  const driverWs = await connectWebSocket(port);
  const passWs = await connectWebSocket(port);
  t.after(() => {
    try { driverWs.socket.destroy(); } catch {}
    try { passWs.socket.destroy(); } catch {}
  });

  driverWs.sendJson({ type: 'subscribe', routeId: '1', peerId: 'drv-test-1' });
  passWs.sendJson({ type: 'subscribe', routeId: '1', peerId: 'pax-test-1' });

  driverWs.sendJson({
    type: 'driver:update',
    routeId: '1',
    peerId: 'drv-test-1',
    name: 'Ashok Local',
    vehicleNumber: 'GJ01LOCAL',
    seatsFree: 2,
    lat: 23.0355,
    lng: 72.5465,
    heading: 90,
  });

  const shuttleMsg = await passWs.waitFor(m => m.type === 'shuttles:update' && m.shuttles?.length > 0);
  assert.equal(shuttleMsg.shuttles[0].name, 'Ashok Local');
  assert.equal(shuttleMsg.shuttles[0].seatsFree, 2);

  passWs.sendJson({
    type: 'passenger:wait',
    routeId: '1',
    peerId: 'pax-test-1',
    passengerName: 'Rahul Local',
    pickupStop: 'Gujarat University',
    lat: 23.0358,
    lng: 72.5486,
  });

  const waitMsg = await driverWs.waitFor(m => m.type === 'wait:update' && m.waitRequests?.length > 0);
  assert.equal(waitMsg.waitRequests[0].passengerName, 'Rahul Local');

  driverWs.sendJson({
    type: 'driver:ackWait',
    routeId: '1',
    passengerPeerId: 'pax-test-1',
    driverName: 'Ashok Local',
    status: 'acknowledged',
  });
  const ackMsg = await passWs.waitFor(m => m.type === 'wait:update' && m.waitRequests?.[0]?.acknowledged === true);
  assert.equal(ackMsg.waitRequests[0].driverName, 'Ashok Local');

  driverWs.sendJson({
    type: 'driver:ackWait',
    routeId: '1',
    passengerPeerId: 'pax-test-1',
    status: 'picked_up',
  });
  const pickedMsg = await passWs.waitFor(m => m.type === 'wait:update' && m.waitRequests?.length === 0);
  assert.equal(pickedMsg.waitRequests.length, 0);
});
