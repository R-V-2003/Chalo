// Clean CHALO Shuttle Prototype API Client
const BASE = import.meta.env.VITE_API_BASE_URL || '';

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  const res = await fetch(`${BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

export const api = {
  getRoutes: () => request('/api/routes'),
  getAdminRoutes: (adminKey) =>
    request('/api/routes?all=true', {
      headers: adminKey ? { 'x-admin-key': adminKey } : {},
    }),
  verifyAdmin: (adminKey) =>
    request('/api/routes/admin/verify', {
      headers: adminKey ? { 'x-admin-key': adminKey } : {},
    }),
  getAdminTelemetry: (adminKey) =>
    request('/api/routes/admin/telemetry', {
      headers: adminKey ? { 'x-admin-key': adminKey } : {},
    }),
  getRoute: (id) => request(`/api/routes/${id}`),
  createRoute: (data, adminKey) =>
    request('/api/routes', {
      method: 'POST',
      headers: adminKey ? { 'x-admin-key': adminKey } : {},
      body: JSON.stringify(data),
    }),
  updateRoute: (id, data, adminKey) =>
    request(`/api/routes/${id}`, {
      method: 'PATCH',
      headers: adminKey ? { 'x-admin-key': adminKey } : {},
      body: JSON.stringify(data),
    }),
  deleteRoute: (id, adminKey) =>
    request(`/api/routes/${id}`, {
      method: 'DELETE',
      headers: adminKey ? { 'x-admin-key': adminKey } : {},
    }),
  getStops: (routeId) => request(`/api/stops/${routeId}`),

  // Geospatial Route Planner, Street Snap & Places
  planJourney: ({ origin, destination, preference = 'best' }) =>
    request('/api/plan', {
      method: 'POST',
      body: JSON.stringify({ origin, destination, preference }),
    }),
  snapRoadPath: (points, profile = 'auto') =>
    request('/api/plan/snap', {
      method: 'POST',
      body: JSON.stringify({ points, profile }),
    }),
  searchPlaces: (query, geocode = true) =>
    request(`/api/places/search?q=${encodeURIComponent(query || '')}&geocode=${geocode}`),

  // Grounded Vyara AI Assistant (Groq LLM + Geospatial Context)
  chat: (message, userLocation = null, preference = 'best', history = []) =>
    request('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message, userLocation, preference, history }),
    }),

  health: () => request('/api/health'),
};
