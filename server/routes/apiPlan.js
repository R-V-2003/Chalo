// Route Planning & Place Search API
const express = require('express');
const router = express.Router();
const db = require('../db');
const { FEATURES } = require('../config/features');
const { searchPlaces, resolvePlace } = require('../services/placeResolver');
const { planJourneyWithStreets } = require('../services/routingEngine');
const { routeMultiPointCorridor } = require('../services/streetRouter');

// POST /api/plan — 2-Stage Hybrid Geospatial + Street/Gali Turn-by-Turn Route Breakdown
router.post('/plan', async (req, res) => {
  try {
    const { origin, destination, preference = 'best' } = req.body || {};
    if (!origin || !destination) {
      return res.status(400).json({ error: 'Both origin and destination are required.' });
    }

    const [resolvedOrigin, resolvedDest] = await Promise.all([
      resolvePlace(origin),
      resolvePlace(destination),
    ]);

    if (!resolvedOrigin) {
      return res.status(404).json({ error: 'Could not resolve starting location in Ahmedabad.' });
    }
    if (!resolvedDest) {
      return res.status(404).json({ error: 'Could not resolve destination in Ahmedabad.' });
    }

    const routes = db.getActiveTransitRoutes({
      includeFutureModes: FEATURES.MULTIMODAL_TRANSIT,
    });

    const plan = await planJourneyWithStreets({
      origin: resolvedOrigin,
      destination: resolvedDest,
      routes,
      preference,
      includeFutureModes: FEATURES.MULTIMODAL_TRANSIT,
    });

    res.json({
      ...plan,
      futureModesEnabled: FEATURES.MULTIMODAL_TRANSIT,
      publicTransportModes: FEATURES.PUBLIC_TRANSPORT_MODES,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/plan/snap — Snap arbitrary stop coordinates onto city roads/galis (for Union Admin & Nav)
router.post('/plan/snap', async (req, res) => {
  try {
    const { points, profile = 'auto' } = req.body || {};
    if (!Array.isArray(points) || points.length < 2) {
      return res.status(400).json({ error: 'At least 2 [lat, lng] coordinates required.' });
    }
    const cleanPoints = points.map(p => [Number(p[0]), Number(p[1])]).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (cleanPoints.length < 2) {
      return res.status(400).json({ error: 'Invalid coordinate pairs.' });
    }
    const result = await routeMultiPointCorridor(cleanPoints, profile);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/places/search?q=...
router.get('/places/search', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    const allowGeocode = req.query.geocode !== 'false' && q.length >= 3;
    const places = await searchPlaces(q, { allowGeocode, limit: 8 });
    res.json({ query: q, places });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
