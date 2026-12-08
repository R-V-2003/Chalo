const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../server/db');
const { planJourney, projectPointToRoute } = require('../server/services/routingEngine');

test('Database contains strictly route/stop/path_points tables with zero PII tables', () => {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map(r => r.name);
  assert.deepEqual(tables, ['path_points', 'routes', 'stops']);
});

test('Direct shuttle projection finds minimal walk, reverse travel works, and empty corridor list degrades gracefully', () => {
  const emptyPlan = planJourney({
    origin: { name: 'Origin', lat: 23.0355, lng: 72.5465 },
    destination: { name: 'Dest', lat: 23.0518, lng: 72.5082 },
    routes: [],
    preference: 'best',
  });
  assert.deepEqual(emptyPlan.options, []);

  const routes = [
    {
      id: 1,
      name: 'University to Thaltej Test Corridor',
      mode: 'shuttle',
      fare: 10,
      distance: 5.2,
      frequency_min: 6,
      speed_kmh: 24,
      color: '#22A147',
      stops: [
        { name: 'University Gate', lat: 23.0355, lng: 72.5465 },
        { name: 'Gurukul Rd', lat: 23.0430, lng: 72.5290 },
        { name: 'Thaltej', lat: 23.0520, lng: 72.5080 },
      ],
      path: [
        [23.0355, 72.5465],
        [23.0430, 72.5290],
        [23.0520, 72.5080],
      ],
    },
  ];

  const forward = planJourney({
    origin: { name: 'GU Gate', lat: 23.0355, lng: 72.5465 },
    destination: { name: 'Thaltej', lat: 23.0518, lng: 72.5082 },
    routes,
    preference: 'best',
  });

  assert.ok(forward.options.length > 0);
  const top = forward.options[0];
  assert.equal(top.kind, 'direct_shuttle');
  assert.match(top.title, /University to Thaltej Test Corridor/);
  assert.ok(top.totalWalkMeters < 400, `Expected <400m total walk, got ${top.totalWalkMeters}`);
  assert.ok(top.steps.some(s => s.type === 'ride'));

  // Reverse direction on same corridor
  const reverse = planJourney({
    origin: { name: 'Thaltej', lat: 23.0518, lng: 72.5082 },
    destination: { name: 'GU Gate', lat: 23.0355, lng: 72.5465 },
    routes,
    preference: 'best',
  });
  assert.ok(reverse.options.length > 0);
  assert.match(reverse.options[0].title, /\(Return\)/);
});

test('Supports 1-transfer crossing shuttle options when direct route does not cover both ends closely', () => {
  const routes = [
    {
      id: 11,
      name: 'Paldi to Navrangpura Feeder',
      mode: 'shuttle',
      fare: 8,
      distance: 2.5,
      frequency_min: 6,
      speed_kmh: 22,
      color: '#FBBC05',
      stops: [
        { name: 'Paldi', lat: 23.0170, lng: 72.5650 },
        { name: 'Univ Hub', lat: 23.0355, lng: 72.5465 },
      ],
      path: [
        [23.0170, 72.5650],
        [23.0260, 72.5560],
        [23.0355, 72.5465],
      ],
    },
    {
      id: 12,
      name: 'Univ Hub to Thaltej Main',
      mode: 'shuttle',
      fare: 10,
      distance: 4.5,
      frequency_min: 6,
      speed_kmh: 24,
      color: '#22A147',
      stops: [
        { name: 'Univ Hub', lat: 23.0356, lng: 72.5464 },
        { name: 'Thaltej', lat: 23.0520, lng: 72.5080 },
      ],
      path: [
        [23.0356, 72.5464],
        [23.0440, 72.5270],
        [23.0520, 72.5080],
      ],
    },
  ];
  const res = planJourney({
    origin: { name: 'Paldi', lat: 23.0172, lng: 72.5648 },
    destination: { name: 'Thaltej', lat: 23.0518, lng: 72.5081 },
    routes,
    preference: 'best',
  });
  assert.ok(res.options.length > 0);
  const xfer = res.options.find(o => o.transferCount >= 1);
  assert.ok(xfer, 'Expected a 1-transfer crossing shuttle option between Paldi and Thaltej');
  assert.equal(xfer.kind, 'shuttle_transfer');
});

test('Cheapest, Fastest, and Best (Shuttle First) filters rank distinct options accurately', () => {
  const mockRoutes = [
    {
      id: 101,
      name: 'Cheap Slow Shuttle',
      mode: 'shuttle',
      fare: 6,
      distance: 5,
      frequency_min: 10,
      speed_kmh: 16,
      color: '#22A147',
      stops: [
        { name: 'Origin Stop', lat: 23.0300, lng: 72.5500 },
        { name: 'Dest Stop', lat: 23.0300, lng: 72.5100 },
      ],
      path: [[23.0300, 72.5500], [23.0300, 72.5100]],
    },
    {
      id: 102,
      name: 'Express Shuttle',
      mode: 'shuttle',
      fare: 16,
      distance: 5,
      frequency_min: 2,
      speed_kmh: 36,
      color: '#F2EA03',
      stops: [
        { name: 'Origin Stop', lat: 23.0300, lng: 72.5500 },
        { name: 'Dest Stop', lat: 23.0300, lng: 72.5100 },
      ],
      path: [[23.0300, 72.5500], [23.0300, 72.5100]],
    },
  ];

  const origin = { name: 'Start', lat: 23.0302, lng: 72.5499 };
  const destination = { name: 'End', lat: 23.0301, lng: 72.5102 };

  const cheap = planJourney({ origin, destination, routes: mockRoutes, preference: 'cheapest' });
  assert.equal(cheap.options[0].routeIds[0], 101);

  const fast = planJourney({ origin, destination, routes: mockRoutes, preference: 'fastest' });
  assert.equal(fast.options[0].routeIds[0], 102);
});

test('Future public transport (BRTS/Metro) stays disabled by default and activates Shuttle -> Transit -> Shuttle when flagged on', () => {
  const mockRoutes = [
    {
      id: 1,
      name: 'Feeder Shuttle West',
      mode: 'shuttle',
      fare: 8,
      distance: 2.5,
      frequency_min: 4,
      speed_kmh: 22,
      color: '#22A147',
      stops: [
        { name: 'Colony Gate', lat: 23.0100, lng: 72.5600 },
        { name: 'BRTS Hub A', lat: 23.0200, lng: 72.5550 },
      ],
      path: [[23.0100, 72.5600], [23.0200, 72.5550]],
    },
    {
      id: 2,
      name: 'Ahmedabad BRTS Trunk',
      mode: 'brts',
      fare: 12,
      distance: 8,
      frequency_min: 5,
      speed_kmh: 30,
      color: '#FF6B00',
      stops: [
        { name: 'BRTS Hub A', lat: 23.0202, lng: 72.5550 },
        { name: 'BRTS Hub B', lat: 23.0600, lng: 72.5200 },
      ],
      path: [[23.0202, 72.5550], [23.0600, 72.5200]],
    },
    {
      id: 3,
      name: 'Last-Mile Shuttle North',
      mode: 'shuttle',
      fare: 8,
      distance: 2.5,
      frequency_min: 4,
      speed_kmh: 22,
      color: '#34A853',
      stops: [
        { name: 'BRTS Hub B', lat: 23.0602, lng: 72.5200 },
        { name: 'Tech Park', lat: 23.0700, lng: 72.5100 },
      ],
      path: [[23.0602, 72.5200], [23.0700, 72.5100]],
    },
  ];

  const origin = { name: 'Colony', lat: 23.0101, lng: 72.5601 };
  const destination = { name: 'Tech Park', lat: 23.0699, lng: 72.5101 };

  const protoOff = planJourney({ origin, destination, routes: mockRoutes, includeFutureModes: false });
  assert.equal(protoOff.options.some(o => o.kind === 'future_multimodal'), false);

  const futureOn = planJourney({ origin, destination, routes: mockRoutes, includeFutureModes: true });
  const multi = futureOn.options.find(o => o.kind === 'future_multimodal');
  assert.ok(multi, 'Expected Shuttle -> BRTS -> Shuttle option when future modes enabled');
  assert.deepEqual(multi.routeIds, [1, 2, 3]);
});

test('projectPointToRoute handles arbitrary coordinate along polyline accurately', () => {
  const r1 = {
    id: 99,
    path: [
      [23.0355, 72.5465],
      [23.0430, 72.5290],
      [23.0520, 72.5080],
    ],
  };
  const midPt = r1.path[1];
  const proj = projectPointToRoute(midPt[0] + 0.0005, midPt[1], r1);
  assert.ok(proj.distM < 80, `Expected <=80m perpendicular offset, got ${proj.distM}`);
});
