// CHALO Route-Only SQLite Database
// Stores ONLY transit routes, stops, and road-aligned path points.
// Zero user/driver accounts, passwords, or GPS logs are stored in SQLite.
const path = require('path');
const fs = require('fs');
const { FEATURES } = require('./config/features');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function openDatabase(dbFilePath) {
  try {
    const BetterSqlite3 = require('better-sqlite3');
    return new BetterSqlite3(dbFilePath);
  } catch (err) {
    // Fallback to Node 22+ built-in node:sqlite when native prebuild targets a different Node ABI
    const { DatabaseSync } = require('node:sqlite');
    const raw = new DatabaseSync(dbFilePath);
    return {
      pragma(stmt) {
        raw.exec(`PRAGMA ${stmt};`);
      },
      exec(sql) {
        raw.exec(sql);
      },
      prepare(sql) {
        const stmt = raw.prepare(sql);
        return {
          get: (...args) => stmt.get(...args),
          all: (...args) => stmt.all(...args),
          run: (...args) => {
            const res = stmt.run(...args);
            return {
              changes: Number(res.changes || 0),
              lastInsertRowid:
                typeof res.lastInsertRowid === 'bigint'
                  ? Number(res.lastInsertRowid)
                  : res.lastInsertRowid,
            };
          },
        };
      },
      transaction(fn) {
        return (...args) => {
          raw.exec('BEGIN IMMEDIATE');
          try {
            const out = fn(...args);
            raw.exec('COMMIT');
            return out;
          } catch (txErr) {
            try { raw.exec('ROLLBACK'); } catch {}
            throw txErr;
          }
        };
      },
    };
  }
}

const db = openDatabase(path.join(DATA_DIR, 'chalo.db'));

db.pragma('busy_timeout = 5000');
try { db.pragma('journal_mode = WAL'); } catch {}
db.pragma('foreign_keys = ON');

// Core Transit Schema (Shuttle-first, future-ready for public transport modes)
db.exec(`
  CREATE TABLE IF NOT EXISTS routes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    fare INTEGER NOT NULL DEFAULT 10,
    distance REAL NOT NULL DEFAULT 0,
    duration TEXT NOT NULL DEFAULT '10 min',
    color TEXT NOT NULL DEFAULT '#22A147',
    mode TEXT NOT NULL DEFAULT 'shuttle',
    city TEXT NOT NULL DEFAULT 'Ahmedabad',
    union_name TEXT NOT NULL DEFAULT 'Ahmedabad Auto Union',
    is_active INTEGER NOT NULL DEFAULT 1,
    frequency_min INTEGER NOT NULL DEFAULT 6,
    speed_kmh REAL NOT NULL DEFAULT 24,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS stops (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    route_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    distance_label TEXT NOT NULL DEFAULT '0 m',
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS path_points (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    route_id INTEGER NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE
  );
`);

// Safe column migration for existing routes tables from prior builds
function ensureRouteColumns() {
  const existing = db.prepare('PRAGMA table_info(routes)').all().map(c => c.name);
  const migrations = [
    ['mode', "TEXT NOT NULL DEFAULT 'shuttle'"],
    ['city', "TEXT NOT NULL DEFAULT 'Ahmedabad'"],
    ['union_name', "TEXT NOT NULL DEFAULT 'Ahmedabad Auto Union'"],
    ['is_active', 'INTEGER NOT NULL DEFAULT 1'],
    ['frequency_min', 'INTEGER NOT NULL DEFAULT 6'],
    ['speed_kmh', 'REAL NOT NULL DEFAULT 24'],
  ];
  for (const [col, def] of migrations) {
    if (!existing.includes(col)) {
      db.exec(`ALTER TABLE routes ADD COLUMN ${col} ${def};`);
    }
  }
}

// Drop legacy PII tables and Pan-India transit bloat so SQLite remains strictly route-only
function dropLegacyTables() {
  const obsoleteTables = [
    'reviews',
    'drivers',
    'users',
    'metro_stations',
    'metro_lines',
    'train_stops',
    'trains',
    'railway_stations',
    'suburban_trains',
    'brts_path_points',
    'brts_stops',
    'brts_routes',
    'state_bus_routes',
    'gsrtc_routes',
    'gsrtc_bus_stands',
    'cities',
  ];
  for (const tbl of obsoleteTables) {
    try {
      db.exec(`DROP TABLE IF EXISTS ${tbl};`);
    } catch {}
  }
}

ensureRouteColumns();
dropLegacyTables();

const activeCountOnBoot = db.prepare('SELECT COUNT(*) as c FROM routes WHERE is_active = 1').get().c;
console.log(`Route-only live DB ready (${activeCountOnBoot} published corridors).`);

/**
 * Returns active transit routes with ordered stops and path points.
 * Public transport modes are only included when FEATURES.MULTIMODAL_TRANSIT is enabled
 * or explicitly passed via includeFutureModes.
 */
function getActiveTransitRoutes({ includeFutureModes = FEATURES.MULTIMODAL_TRANSIT, city = null } = {}) {
  const allowedModes = includeFutureModes ? ['shuttle', 'brts', 'metro'] : ['shuttle'];
  const placeholders = allowedModes.map(() => '?').join(', ');
  const params = [...allowedModes];
  let sql = `SELECT * FROM routes WHERE is_active = 1 AND mode IN (${placeholders})`;
  if (city) {
    sql += ' AND LOWER(city) = LOWER(?)';
    params.push(city);
  }
  sql += ' ORDER BY id ASC';

  const routes = db.prepare(sql).all(...params);
  const stopsStmt = db.prepare('SELECT id, route_id, name, lat, lng, distance_label, sort_order FROM stops WHERE route_id = ? ORDER BY sort_order ASC');
  const pathStmt = db.prepare('SELECT lat, lng FROM path_points WHERE route_id = ? ORDER BY sort_order ASC');

  return routes.map(r => ({
    ...r,
    stops: stopsStmt.all(r.id),
    path: pathStmt.all(r.id).map(p => [p.lat, p.lng]),
  }));
}

db.getActiveTransitRoutes = getActiveTransitRoutes;
module.exports = db;
