const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
  decodePolyline6,
  getStreetRoute,
  routeMultiPointCorridor,
  clearStreetCache,
} = require('../server/services/streetRouter');
const { planJourney, enrichPlanWithStreets } = require('../server/services/routingEngine');

test('decodePolyline6 decodes Valhalla 1e6 encoded polyline into exact coordinates', () => {
  // Actual Valhalla encoded sample near Gujarat University, Ahmedabad (23.038, 72.546)
  const pts = decodePolyline6('ijb}j@wmzjiCfA~b@bAd');
  assert.ok(pts.length >= 2, 'Expected decoded polyline vertices');
  assert.ok(Math.abs(pts[0][0] - 23.038) < 0.01, `Unexpected lat ${pts[0][0]}`);
  assert.ok(Math.abs(pts[0][1] - 72.546) < 0.01, `Unexpected lng ${pts[0][1]}`);
});

test('streetRouter uses Valhalla primary and extracts turn-by-turn maneuvers', async (t) => {
  clearStreetCache();
  const prevVal = process.env.VALHALLA_URL;
  const prevOsrm = process.env.OSRM_URL;

  const mockServer = http.createServer((req, res) => {
    if (req.url === '/route') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          trip: {
            summary: { length: 0.575, time: 432 },
            legs: [
              {
                summary: { length: 0.575, time: 432 },
                shape: 'ijb}j@wmzjiCfA~b@bAd',
                maneuvers: [
                  {
                    type: 2,
                    instruction: 'Walk west on Gujarat University Internal Road.',
                    street_names: ['Gujarat University Internal Road'],
                    time: 140,
                    length: 0.25,
                    begin_shape_index: 0,
                  },
                  {
                    type: 10,
                    instruction: 'Turn right toward Memnagar.',
                    street_names: ['Drive In Road'],
                    time: 292,
                    length: 0.325,
                    begin_shape_index: 1,
                  },
                ],
              },
            ],
          },
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise(resolve => mockServer.listen(0, '127.0.0.1', resolve));
  const { port } = mockServer.address();
  process.env.VALHALLA_URL = `http://127.0.0.1:${port}`;
  process.env.OSRM_URL = 'http://127.0.0.1:9';

  t.after(() => {
    mockServer.close();
    if (prevVal === undefined) delete process.env.VALHALLA_URL;
    else process.env.VALHALLA_URL = prevVal;
    if (prevOsrm === undefined) delete process.env.OSRM_URL;
    else process.env.OSRM_URL = prevOsrm;
    clearStreetCache();
  });

  const route = await getStreetRoute([23.038, 72.546], [23.0405, 72.5425], 'pedestrian');
  assert.equal(route.provider, 'valhalla');
  assert.equal(route.distanceM, 575);
  assert.equal(route.durationMin, 7);
  assert.ok(route.path.length >= 2);
  assert.equal(route.maneuvers.length, 2);
  assert.equal(route.maneuvers[0].turn, 'depart');
  assert.equal(route.maneuvers[1].turn, 'right');
  assert.equal(route.maneuvers[1].streetName, 'Drive In Road');
});

test('streetRouter falls back to OSRM when Valhalla is unavailable, then straight fallback offline', async (t) => {
  clearStreetCache();
  const prevVal = process.env.VALHALLA_URL;
  const prevOsrm = process.env.OSRM_URL;

  const mockOsrm = http.createServer((req, res) => {
    if (req.url.startsWith('/route/v1/driving/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              distance: 1200,
              duration: 180,
              geometry: {
                coordinates: [
                  [72.546, 23.038],
                  [72.544, 23.039],
                  [72.5425, 23.0405],
                ],
              },
              legs: [
                {
                  steps: [
                    {
                      name: 'University Road',
                      distance: 1200,
                      duration: 180,
                      maneuver: { type: 'depart', modifier: 'left', location: [72.546, 23.038] },
                    },
                  ],
                },
              ],
            },
          ],
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise(resolve => mockOsrm.listen(0, '127.0.0.1', resolve));
  const { port } = mockOsrm.address();
  process.env.VALHALLA_URL = 'http://127.0.0.1:9';
  process.env.OSRM_URL = `http://127.0.0.1:${port}`;

  t.after(() => {
    mockOsrm.close();
    if (prevVal === undefined) delete process.env.VALHALLA_URL;
    else process.env.VALHALLA_URL = prevVal;
    if (prevOsrm === undefined) delete process.env.OSRM_URL;
    else process.env.OSRM_URL = prevOsrm;
    clearStreetCache();
  });

  const snapped = await routeMultiPointCorridor(
    [
      [23.038, 72.546],
      [23.0405, 72.5425],
    ],
    'auto'
  );
  assert.equal(snapped.provider, 'osrm');
  assert.equal(snapped.path.length, 3);

  const offline = await getStreetRoute([23.038, 72.546], [23.0405, 72.5425], 'pedestrian', { offlineOnly: true });
  assert.equal(offline.provider, 'fallback');
  assert.equal(offline.path.length, 2);
});

test('enrichPlanWithStreets refines walk steps with maneuvers gracefully offline', async () => {
  const routes = [
    {
      id: 101,
      name: 'Gujarat Univ to Thaltej',
      fare: 10,
      mode: 'shuttle',
      frequency_min: 6,
      speed_kmh: 24,
      stops: [
        { name: 'Gujarat Univ', lat: 23.038, lng: 72.546 },
        { name: 'Thaltej', lat: 23.052, lng: 72.508 },
      ],
      path: [
        [23.038, 72.546],
        [23.045, 72.527],
        [23.052, 72.508],
      ],
    },
  ];
  const basePlan = planJourney({
    origin: { name: 'Gujarat Univ Gate', lat: 23.0365, lng: 72.5445 },
    destination: { name: 'Thaltej', lat: 23.052, lng: 72.508 },
    routes,
    preference: 'best',
  });
  const enriched = await enrichPlanWithStreets(basePlan, { offlineOnly: true });
  assert.ok(enriched.options.length > 0);
  const firstWalk = enriched.options[0].steps.find(s => s.type === 'walk');
  assert.ok(firstWalk, 'Expected at least one walk leg');
  assert.ok(Array.isArray(firstWalk.pathSlice) && firstWalk.pathSlice.length >= 2);
  assert.ok(Array.isArray(firstWalk.maneuvers) && firstWalk.maneuvers.length >= 1);
});
