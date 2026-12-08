// Shared Ahmedabad Place & Coordinate Resolver
// Matches DB stops, curated landmarks, and optional OpenStreetMap Nominatim fallback.
const db = require('../db');

const KNOWN_LANDMARKS = [
  { name: 'Gujarat University', aliases: ['gu', 'gujarat univ', 'univ'], lat: 23.0339, lng: 72.5467, kind: 'stop' },
  { name: 'Gurukul Road', aliases: ['gurukul', 'gurukul metro'], lat: 23.0370, lng: 72.5400, kind: 'stop' },
  { name: 'Drive-in Road', aliases: ['drive in', 'drive-in'], lat: 23.0465, lng: 72.5335, kind: 'stop' },
  { name: 'Thaltej', aliases: ['thaltej cross road', 'thaltej gam'], lat: 23.0520, lng: 72.5080, kind: 'stop' },
  { name: 'Akbarnagar', aliases: ['akbar nagar'], lat: 23.0400, lng: 72.5550, kind: 'stop' },
  { name: 'Memnagar', aliases: ['memnagar fire station'], lat: 23.0420, lng: 72.5480, kind: 'stop' },
  { name: 'Vijay Cross Roads', aliases: ['vijay char rasta', 'vijay cross road'], lat: 23.0350, lng: 72.5350, kind: 'stop' },
  { name: 'Satellite Road', aliases: ['satellite', 'satelite'], lat: 23.0260, lng: 72.5140, kind: 'stop' },
  { name: 'Anand Nagar', aliases: ['anandnagar'], lat: 23.0340, lng: 72.5330, kind: 'stop' },
  { name: 'Vastrapur Lake', aliases: ['vastrapur', 'alpha one', 'ahmedabad one mall'], lat: 23.0310, lng: 72.5230, kind: 'stop' },
  { name: 'Paldi', aliases: ['paldi bus stand', 'paldi cross road'], lat: 23.0170, lng: 72.5650, kind: 'stop' },
  { name: 'Ashram Road', aliases: ['ashram'], lat: 23.0240, lng: 72.5590, kind: 'stop' },
  { name: 'Income Tax', aliases: ['incometax', 'income tax circle'], lat: 23.0300, lng: 72.5580, kind: 'stop' },
  { name: 'Navrangpura', aliases: ['navrangpura bus stand'], lat: 23.0330, lng: 72.5560, kind: 'stop' },
  { name: 'IIM Ahmedabad', aliases: ['iim', 'iima'], lat: 23.0325, lng: 72.5247, kind: 'landmark' },
  { name: 'Helmet Cross Roads', aliases: ['helmet circle', 'helmet'], lat: 23.0452, lng: 72.5419, kind: 'landmark' },
  { name: 'Law Garden', aliases: ['law garden'], lat: 23.0290, lng: 72.5600, kind: 'landmark' },
  { name: 'CG Road', aliases: ['c.g. road', 'chimanlal girdharlal'], lat: 23.0275, lng: 72.5560, kind: 'landmark' },
  { name: 'Shivranjani', aliases: ['shivranjani cross road'], lat: 23.0243, lng: 72.5313, kind: 'landmark' },
  { name: 'Nehru Nagar', aliases: ['nehrunagar'], lat: 23.0223, lng: 72.5428, kind: 'landmark' },
  { name: 'Panjrapole', aliases: ['panjrapole cross road'], lat: 23.0398, lng: 72.5385, kind: 'landmark' },
  { name: 'ISRO Colony', aliases: ['isro', 'sac isro'], lat: 23.0268, lng: 72.5175, kind: 'landmark' },
  { name: 'Iskcon Temple', aliases: ['iskcon', 'iskon'], lat: 23.0275, lng: 72.5070, kind: 'landmark' },
  { name: 'SG Highway', aliases: ['sarkhej gandhinagar'], lat: 23.0360, lng: 72.5060, kind: 'landmark' },
  { name: 'Bodakdev', aliases: ['judges bungalow'], lat: 23.0415, lng: 72.5060, kind: 'landmark' },
  { name: 'Sindhu Bhavan Road', aliases: ['sbr', 'sindhu bhavan'], lat: 23.0410, lng: 72.4995, kind: 'landmark' },
  { name: 'Prahlad Nagar', aliases: ['prahladnagar'], lat: 23.0135, lng: 72.5120, kind: 'landmark' },
  { name: 'Naranpura', aliases: ['naranpura cross road'], lat: 23.0450, lng: 72.5560, kind: 'landmark' },
  { name: 'Usmanpura', aliases: ['usmanpura garden'], lat: 23.0430, lng: 72.5640, kind: 'landmark' },
  { name: 'Sabarmati Ashram', aliases: ['gandhi ashram', 'sabarmati'], lat: 23.0607, lng: 72.5804, kind: 'landmark' },
  { name: 'Science City', aliases: ['science city'], lat: 23.0725, lng: 72.5109, kind: 'landmark' },
  { name: 'Ahmedabad Railway Station', aliases: ['kalupur', 'kalupur station', 'railway station'], lat: 23.0225, lng: 72.5714, kind: 'landmark' },
  { name: 'Geeta Mandir', aliases: ['gita mandir', 'geeta mandir'], lat: 23.0135, lng: 72.5890, kind: 'landmark' },
  { name: 'Maninagar', aliases: ['kankaria', 'kankaria lake'], lat: 23.0050, lng: 72.5980, kind: 'landmark' },
  { name: 'Bopal', aliases: ['bopal cross road', 'south bopal'], lat: 23.0330, lng: 72.4680, kind: 'landmark' },
];

function getAllLocalPlaces() {
  const seen = new Set();
  const list = [];

  try {
    const dbStops = db.prepare('SELECT DISTINCT name, lat, lng FROM stops ORDER BY name ASC').all();
    for (const s of dbStops) {
      const key = s.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push({ name: s.name, lat: s.lat, lng: s.lng, kind: 'stop' });
      }
    }
  } catch {}

  for (const lm of KNOWN_LANDMARKS) {
    const key = lm.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push({ name: lm.name, lat: lm.lat, lng: lm.lng, kind: lm.kind, aliases: lm.aliases });
    }
  }
  return list;
}

function scoreMatch(query, candidate) {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const name = candidate.name.toLowerCase();
  if (name === q) return 100;
  if (name.startsWith(q)) return 85;
  if (name.includes(q)) return 70;
  if (Array.isArray(candidate.aliases)) {
    for (const alias of candidate.aliases) {
      if (alias === q) return 95;
      if (alias.startsWith(q)) return 80;
      if (alias.includes(q) || q.includes(alias)) return 65;
    }
  }
  if (q.includes(name)) return 60;
  return 0;
}

async function geocodeNominatim(query) {
  if (typeof fetch !== 'function') return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const url =
      'https://nominatim.openstreetmap.org/search?' +
      new URLSearchParams({
        q: `${query}, Ahmedabad, Gujarat, India`,
        format: 'json',
        limit: '4',
        viewbox: '72.42,23.16,72.70,22.94',
        bounded: '1',
      }).toString();

    const res = await fetch(url, {
      headers: { 'User-Agent': 'ChaloShuttlePrototype/2.0' },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.map(item => ({
      name: item.display_name.split(',')[0].trim(),
      fullName: item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      kind: 'geocoded',
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function searchPlaces(query, { allowGeocode = true, limit = 8 } = {}) {
  const all = getAllLocalPlaces();
  const q = String(query || '').trim();
  if (!q) return all.slice(0, limit);

  const ranked = all
    .map(place => ({ ...place, score: scoreMatch(q, place) }))
    .filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  if (ranked.length > 0 || !allowGeocode) {
    return ranked;
  }

  return await geocodeNominatim(q);
}

async function resolvePlace(query, { allowGeocode = true } = {}) {
  if (!query) return null;
  if (typeof query === 'object' && Number.isFinite(Number(query.lat)) && Number.isFinite(Number(query.lng))) {
    return {
      name: query.name || 'Selected Location',
      lat: Number(query.lat),
      lng: Number(query.lng),
      kind: query.kind || 'coordinates',
    };
  }
  const matches = await searchPlaces(String(query), { allowGeocode, limit: 1 });
  return matches[0] || null;
}

module.exports = {
  KNOWN_LANDMARKS,
  getAllLocalPlaces,
  searchPlaces,
  resolvePlace,
};
