// CHALO Shuttle Prototype Server
// Route-only SQLite + Geospatial Planner + Grounded Bhaya AI + Ephemeral P2P WebSocket Relay
const path = require('path');
const http = require('http');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });
const express = require('express');
const cors = require('cors');

const db = require('./db');
const { FEATURES } = require('./config/features');
const { createRealtimeServer } = require('./realtime');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Core Shuttle Prototype APIs
app.use('/api/routes', require('./routes/apiRoutes'));
app.use('/api/stops', require('./routes/apiStops'));
app.use('/api', require('./routes/apiPlan'));
app.use('/api/chat', require('./routes/apiChat'));

// Health & Diagnostics (Zero PII)
app.get('/api/health', (req, res) => {
  const routeCount = db.prepare('SELECT COUNT(*) as c FROM routes WHERE is_active = 1').get().c;
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map(t => t.name);

  res.json({
    status: 'ok',
    mode: 'shuttle-prototype',
    timestamp: new Date().toISOString(),
    features: FEATURES,
    streetRouting: {
      enabled: process.env.STREET_ROUTING_ENABLED !== 'false',
      valhallaUrl: process.env.VALHALLA_URL || 'https://valhalla1.openstreetmap.de',
    },
    databaseTables: tables,
    activeCorridors: routeCount,
    realtime: realtime.getStats(),
  });
});

// Serve Vite-built frontend + standalone Admin Portal in production
if (process.env.NODE_ENV === 'production') {
  const distPath = path.join(__dirname, '..', 'dist');
  app.use(express.static(distPath));
  app.get(['/admin', '/admin/*'], (req, res) => {
    res.sendFile(path.join(distPath, 'admin.html'));
  });
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const server = http.createServer(app);
const realtime = createRealtimeServer(server);
app.set('realtime', realtime);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`CHALO Shuttle Prototype server running on http://localhost:${PORT}`);
    console.log(`WebSocket P2P relay ready on ws://localhost:${PORT}/ws`);
  });
}

module.exports = { app, server, realtime };
