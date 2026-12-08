// Production-Ready Street & Gali Routing Engine (Valhalla Primary + OSRM Backup)
// Supports self-hosted Docker Valhalla (`VALHALLA_URL=http://valhalla:8002`) or public OSM demo,
// computes real pedestrian gali geometry, exact meters, and turn-by-turn maneuvers with LRU cache.
const { haversineMeters, WALK_SPEED_M_PER_MIN = 78 } = (() => {
  // Local fallback math kept self-contained to avoid circular dependency with routingEngine.js
  const R = 6371000;
  const rad = d => (d * Math.PI) / 180;
  return {
    haversineMeters(lat1, lng1, lat2, lng2) {
      const dLat = rad(lat2 - lat1);
      const dLng = rad(lng2 - lng1);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    },
    WALK_SPEED_M_PER_MIN: 78,
  };
})();

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 600;
const cache = new Map();

function getConfig() {
  return {
    enabled: process.env.STREET_ROUTING_ENABLED !== 'false',
    valhallaUrl: (process.env.VALHALLA_URL || 'https://valhalla1.openstreetmap.de').replace(/\/+$/, ''),
    osrmUrl: (process.env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/+$/, ''),
    timeoutMs: Number(process.env.STREET_ROUTING_TIMEOUT_MS) || 3800,
  };
}

/**
 * Decodes Valhalla 6-digit encoded polyline (`1e6` precision) into `[[lat, lng], ...]`.
 */
function decodePolyline6(encoded) {
  if (!encoded || typeof encoded !== 'string') return [];
  const coords = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = (result & 1) ? ~(result >> 1) : (result >> 1);
    lat += dLat;

    if (index >= encoded.length) break;

    result = 0;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = (result & 1) ? ~(result >> 1) : (result >> 1);
    lng += dLng;

    coords.push([lat / 1e6, lng / 1e6]);
  }
  return coords;
}

function mapValhallaTurn(type) {
  if (type === 1 || type === 2 || type === 3) return 'depart';
  if (type === 4 || type === 5 || type === 6) return 'arrive';
  if (type === 9 || type === 18 || type === 20) return 'slight-right';
  if (type === 10 || type === 23) return 'right';
  if (type === 11) return 'sharp-right';
  if (type === 12 || type === 13) return 'uturn';
  if (type === 14) return 'sharp-left';
  if (type === 15 || type === 24) return 'left';
  if (type === 16 || type === 19 || type === 21) return 'slight-left';
  if (type === 26 || type === 27) return 'roundabout';
  return 'straight';
}

function mapOsrmTurn(type, modifier) {
  if (type === 'depart') return 'depart';
  if (type === 'arrive') return 'arrive';
  if (type === 'roundabout' || type === 'rotary') return 'roundabout';
  if (modifier === 'uturn') return 'uturn';
  if (modifier === 'slight right') return 'slight-right';
  if (modifier === 'right') return 'right';
  if (modifier === 'sharp right') return 'sharp-right';
  if (modifier === 'slight left') return 'slight-left';
  if (modifier === 'left') return 'left';
  if (modifier === 'sharp left') return 'sharp-left';
  return 'straight';
}

function formatOsrmInstruction(step) {
  const m = step.maneuver || {};
  const street = step.name && step.name.trim() ? ` onto ${step.name.trim()}` : '';
  const verb = {
    depart: 'Walk along',
    arrive: 'Arrive at',
    turn: 'Turn',
    'new name': 'Continue',
    continue: 'Continue',
    fork: 'Keep',
    roundabout: 'Take roundabout',
    'end of road': 'Turn',
  }[m.type] || 'Head';

  const mod = m.modifier ? ` ${m.modifier}` : '';
  if (m.type === 'depart') return `Start${street || ' along street'}`;
  if (m.type === 'arrive') return 'Arrive at shuttle point';
  return `${verb}${mod}${street}`.trim();
}

function buildCacheKey(points, profile) {
  const pts = points.map(([lat, lng]) => `${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`).join(';');
  return `${profile}:${pts}`;
}

function readCache(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, hit);
  return hit.value;
}

function writeCache(key, value) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(key, { ts: Date.now(), value });
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function parseValhallaResponse(data, points, costing) {
  const legs = data?.trip?.legs;
  if (!Array.isArray(legs) || legs.length === 0) return null;

  const combinedPath = [];
  const maneuvers = [];
  let totalKm = 0;
  let totalSec = 0;

  for (const leg of legs) {
    const pts = decodePolyline6(leg.shape || '');
    for (let i = 0; i < pts.length; i++) {
      if (i === 0 && combinedPath.length > 0) continue;
      combinedPath.push(pts[i]);
    }
    totalKm += Number(leg.summary?.length || 0);
    totalSec += Number(leg.summary?.time || 0);

    for (const m of leg.maneuvers || []) {
      const distM = Math.round(Number(m.length || 0) * 1000);
      const pt = pts[m.begin_shape_index] || pts[0] || points[0];
      maneuvers.push({
        turn: mapValhallaTurn(m.type),
        instruction: m.instruction || 'Continue straight',
        streetName: Array.isArray(m.street_names) && m.street_names.length ? m.street_names[0] : '',
        distanceM: distM,
        durationSec: Math.round(Number(m.time || 0)),
        point: pt,
      });
    }
  }

  if (combinedPath.length < 2) return null;

  const distanceM = Math.max(1, Math.round(totalKm * 1000));
  const durationMin = costing === 'pedestrian'
    ? (distanceM <= 35 ? 0 : Math.max(1, Math.round(totalSec > 0 ? totalSec / 60 : distanceM / WALK_SPEED_M_PER_MIN)))
    : Math.max(1, Math.round(totalSec / 60));

  return {
    provider: 'valhalla',
    path: combinedPath,
    distanceM,
    durationMin,
    maneuvers,
  };
}

async function queryValhalla(points, profile, cfg) {
  const costing = profile === 'auto' || profile === 'driving' ? 'auto' : 'pedestrian';
  const body = {
    locations: points.map(([lat, lng]) => ({ lat: Number(lat), lon: Number(lng) })),
    costing,
    directions_options: { units: 'kilometers', language: 'en-US' },
  };
  const res = await fetchWithTimeout(
    `${cfg.valhallaUrl}/route`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    cfg.timeoutMs
  );
  if (!res.ok) throw new Error(`Valhalla HTTP ${res.status}`);
  const data = await res.json();
  const parsed = parseValhallaResponse(data, points, costing);
  if (!parsed) throw new Error('Valhalla empty route');
  return parsed;
}

async function queryOsrm(points, profile, cfg) {
  const osrmProfile = profile === 'auto' || profile === 'driving' ? 'driving' : 'foot';
  const coordStr = points.map(([lat, lng]) => `${Number(lng)},${Number(lat)}`).join(';');
  const url = `${cfg.osrmUrl}/route/v1/${osrmProfile}/${coordStr}?overview=full&geometries=geojson&steps=true`;
  const res = await fetchWithTimeout(url, { method: 'GET' }, cfg.timeoutMs);
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
  const data = await res.json();
  const route = data?.routes?.[0];
  if (data?.code !== 'Ok' || !route?.geometry?.coordinates?.length) {
    throw new Error('OSRM empty route');
  }

  const path = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  const distanceM = Math.max(1, Math.round(Number(route.distance || 0)));
  // Compute pedestrian ETA reliably instead of relying on OSRM demo server's car speed profile
  const durationMin = osrmProfile === 'foot'
    ? (distanceM <= 35 ? 0 : Math.max(1, Math.round(distanceM / WALK_SPEED_M_PER_MIN)))
    : Math.max(1, Math.round(Number(route.duration || 0) / 60));

  const maneuvers = [];
  for (const leg of route.legs || []) {
    for (const step of leg.steps || []) {
      const loc = step.maneuver?.location;
      maneuvers.push({
        turn: mapOsrmTurn(step.maneuver?.type, step.maneuver?.modifier),
        instruction: formatOsrmInstruction(step),
        streetName: step.name || '',
        distanceM: Math.round(Number(step.distance || 0)),
        durationSec: osrmProfile === 'foot'
          ? Math.round((Number(step.distance || 0) / WALK_SPEED_M_PER_MIN) * 60)
          : Math.round(Number(step.duration || 0)),
        point: Array.isArray(loc) && loc.length === 2 ? [loc[1], loc[0]] : path[0],
      });
    }
  }

  return {
    provider: 'osrm',
    path,
    distanceM,
    durationMin,
    maneuvers,
  };
}

function buildFallbackRoute(points, profile) {
  let dist = 0;
  for (let i = 1; i < points.length; i++) {
    dist += haversineMeters(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  }
  const distanceM = Math.max(1, Math.round(dist));
  const durationMin = profile === 'auto'
    ? Math.max(1, Math.round(((distanceM / 1000) / 24) * 60))
    : (distanceM <= 35 ? 0 : Math.max(1, Math.round(distanceM / WALK_SPEED_M_PER_MIN)));
  return {
    provider: 'fallback',
    path: points.map(([lat, lng]) => [Number(lat), Number(lng)]),
    distanceM,
    durationMin,
    maneuvers: [
      {
        turn: 'depart',
        instruction: `Head directly ${distanceM} m`,
        streetName: '',
        distanceM,
        durationSec: durationMin * 60,
        point: points[0],
      },
    ],
  };
}

/**
 * Fetches real street/gali route between 2 coordinates using Valhalla (primary) -> OSRM (backup) -> straight fallback.
 */
async function getStreetRoute(fromPoint, toPoint, profile = 'pedestrian', options = {}) {
  const points = [fromPoint, toPoint];
  return routeMultiPointCorridor(points, profile, options);
}

/**
 * Snaps an ordered array of coordinates `[lat, lng]` onto city streets/galis.
 */
async function routeMultiPointCorridor(points, profile = 'auto', options = {}) {
  if (!Array.isArray(points) || points.length < 2) {
    return buildFallbackRoute(points || [[23.0339, 72.5562], [23.0339, 72.5562]], profile);
  }

  const cfg = getConfig();
  if (!cfg.enabled || options.offlineOnly) {
    return buildFallbackRoute(points, profile);
  }

  const key = buildCacheKey(points, profile);
  const cached = readCache(key);
  if (cached) return cached;

  try {
    const valhallaResult = await queryValhalla(points, profile, cfg);
    writeCache(key, valhallaResult);
    return valhallaResult;
  } catch {
    try {
      const osrmResult = await queryOsrm(points, profile, cfg);
      writeCache(key, osrmResult);
      return osrmResult;
    } catch {
      return buildFallbackRoute(points, profile);
    }
  }
}

function clearStreetCache() {
  cache.clear();
}

module.exports = {
  decodePolyline6,
  parseValhallaResponse,
  getStreetRoute,
  routeMultiPointCorridor,
  clearStreetCache,
};
