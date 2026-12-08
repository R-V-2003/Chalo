// Read-Only Stops API
const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/stops/:routeId
router.get('/:routeId', (req, res) => {
  const stops = db.prepare(
    'SELECT id, route_id, name, lat, lng, distance_label, sort_order FROM stops WHERE route_id = ? ORDER BY sort_order ASC'
  ).all(req.params.routeId);
  res.json(stops);
});

module.exports = router;
