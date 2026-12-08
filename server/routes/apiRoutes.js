// Clean Route-Only API (Public Read + Union Admin Write)
const express = require('express');
const router = express.Router();
const db = require('../db');
const { FEATURES } = require('../config/features');

const UNION_ADMIN_KEY = process.env.ADMIN_KEY || 'chalo-union-2026';

function requireUnionAdmin(req, res, next) {
  const key = req.header('x-admin-key') || req.body?.adminKey;
  if (!key || key !== UNION_ADMIN_KEY) {
    return res.status(403).json({
      error: 'Admin or Union coordinator access required to modify routes.',
    });
  }
  next();
}

// GET /api/routes/admin/verify - Verify Admin / Union key before unlocking Portal
router.get('/admin/verify', requireUnionAdmin, (req, res) => {
  const unions = db
    .prepare('SELECT DISTINCT union_name FROM routes ORDER BY union_name ASC')
    .all()
    .map(r => r.union_name)
    .filter(Boolean);
  res.json({ authorized: true, unions });
});

// GET /api/routes/admin/telemetry - Ephemeral live fleet & waiting commuter telemetry for Admin Ops Map
router.get('/admin/telemetry', requireUnionAdmin, (req, res) => {
  const rt = req.app.get('realtime');
  const snap = rt?.getSnapshot ? rt.getSnapshot() : { shuttles: [], waitRequests: [] };
  res.json(snap);
});

// GET /api/routes - list shuttle routes (admin with x-admin-key & ?all=true sees paused routes too)
router.get('/', (req, res) => {
  const includeFuture = req.query.includeFuture === 'true' && FEATURES.MULTIMODAL_TRANSIT;
  const adminAll = req.query.all === 'true' && req.header('x-admin-key') === UNION_ADMIN_KEY;

  let routes;
  if (adminAll) {
    routes = db.prepare('SELECT * FROM routes ORDER BY id ASC').all();
    routes.forEach(r => {
      r.stops = db.prepare(
        'SELECT id, route_id, name, lat, lng, distance_label, sort_order FROM stops WHERE route_id = ? ORDER BY sort_order ASC'
      ).all(r.id);
      r.path = db.prepare(
        'SELECT lat, lng FROM path_points WHERE route_id = ? ORDER BY sort_order ASC'
      ).all(r.id).map(p => [p.lat, p.lng]);
    });
  } else {
    routes = db.getActiveTransitRoutes({
      includeFutureModes: includeFuture,
      city: req.query.city || null,
    });
  }

  if (req.query.union) {
    const q = String(req.query.union).toLowerCase();
    routes = routes.filter(r => (r.union_name || '').toLowerCase().includes(q));
  }
  res.json(routes);
});

// GET /api/routes/:id - single route with stops & road-aligned path
router.get('/:id', (req, res) => {
  const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(req.params.id);
  if (!route) return res.status(404).json({ error: 'Route not found' });

  route.stops = db.prepare(
    'SELECT id, route_id, name, lat, lng, distance_label, sort_order FROM stops WHERE route_id = ? ORDER BY sort_order ASC'
  ).all(route.id);
  route.path = db.prepare(
    'SELECT lat, lng FROM path_points WHERE route_id = ? ORDER BY sort_order ASC'
  ).all(route.id).map(p => [p.lat, p.lng]);

  res.json(route);
});

// POST /api/routes - Admin / Union Lead only
router.post('/', requireUnionAdmin, (req, res) => {
  const { name, fare, distance, duration, color, mode, city, union_name, frequency_min, stops, path } = req.body;

  if (!name || !Array.isArray(stops) || stops.length < 2) {
    return res.status(400).json({ error: 'Name and at least 2 stops required' });
  }

  const routeMode = mode || 'shuttle';
  const unionName = (union_name || 'Ahmedabad Auto Union').trim();

  const insertRoute = db.prepare(`
    INSERT INTO routes (name, fare, distance, duration, color, mode, city, union_name, frequency_min)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertStop = db.prepare(`
    INSERT INTO stops (route_id, name, lat, lng, distance_label, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertPath = db.prepare(`
    INSERT INTO path_points (route_id, lat, lng, sort_order)
    VALUES (?, ?, ?, ?)
  `);

  const createTx = db.transaction(() => {
    const result = insertRoute.run(
      name.trim(),
      Number(fare) || 10,
      Number(distance) || 0,
      duration || '15 min',
      color || '#22A147',
      routeMode,
      city || 'Ahmedabad',
      unionName,
      Number(frequency_min) || 6
    );
    const routeId = result.lastInsertRowid;

    stops.forEach((stop, i) => {
      insertStop.run(routeId, stop.name, stop.lat, stop.lng, stop.distance_label || '0 m', i);
    });

    const pathPoints = Array.isArray(path) && path.length >= 2
      ? path
      : stops.map(s => [s.lat, s.lng]);
    pathPoints.forEach(([lat, lng], i) => {
      insertPath.run(routeId, lat, lng, i);
    });

    return routeId;
  });

  try {
    const routeId = createTx();
    const created = db.prepare('SELECT * FROM routes WHERE id = ?').get(routeId);
    created.stops = db.prepare('SELECT * FROM stops WHERE route_id = ? ORDER BY sort_order ASC').all(routeId);
    created.path = db.prepare('SELECT lat, lng FROM path_points WHERE route_id = ? ORDER BY sort_order ASC')
      .all(routeId).map(p => [p.lat, p.lng]);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/routes/:id - Admin / Union Lead metadata & active status update
router.patch('/:id', requireUnionAdmin, (req, res) => {
  const existing = db.prepare('SELECT * FROM routes WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Route not found' });

  const { name, fare, duration, color, union_name, is_active, frequency_min, mode, stops, path, distance } = req.body || {};

  const updateTx = db.transaction(() => {
    db.prepare(`
      UPDATE routes
      SET name = ?, fare = ?, distance = ?, duration = ?, color = ?, mode = ?, union_name = ?, is_active = ?, frequency_min = ?
      WHERE id = ?
    `).run(
      name !== undefined ? String(name).trim() : existing.name,
      fare !== undefined ? Number(fare) : existing.fare,
      distance !== undefined ? Number(distance) : existing.distance,
      duration !== undefined ? String(duration).trim() : existing.duration,
      color !== undefined ? color : existing.color,
      mode !== undefined ? mode : existing.mode,
      union_name !== undefined ? String(union_name).trim() : existing.union_name,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      frequency_min !== undefined ? Number(frequency_min) : existing.frequency_min,
      existing.id
    );

    if (Array.isArray(stops) && stops.length >= 2) {
      db.prepare('DELETE FROM stops WHERE route_id = ?').run(existing.id);
      const insertStop = db.prepare(
        'INSERT INTO stops (route_id, name, lat, lng, distance_label, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
      );
      stops.forEach((s, i) => insertStop.run(existing.id, s.name, s.lat, s.lng, s.distance_label || '0 m', i));
    }

    if (Array.isArray(path) && path.length >= 2) {
      db.prepare('DELETE FROM path_points WHERE route_id = ?').run(existing.id);
      const insertPath = db.prepare('INSERT INTO path_points (route_id, lat, lng, sort_order) VALUES (?, ?, ?, ?)');
      path.forEach(([lat, lng], i) => insertPath.run(existing.id, lat, lng, i));
    }
  });

  try {
    updateTx();
    const updated = db.prepare('SELECT * FROM routes WHERE id = ?').get(existing.id);
    updated.stops = db.prepare('SELECT id, route_id, name, lat, lng, distance_label, sort_order FROM stops WHERE route_id = ? ORDER BY sort_order ASC').all(existing.id);
    updated.path = db.prepare('SELECT lat, lng FROM path_points WHERE route_id = ? ORDER BY sort_order ASC').all(existing.id).map(p => [p.lat, p.lng]);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/routes/:id - Admin / Union Lead only
router.delete('/:id', requireUnionAdmin, (req, res) => {
  const result = db.prepare('DELETE FROM routes WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Route not found' });
  res.json({ success: true });
});

module.exports = router;
