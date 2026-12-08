// Grounded Vyara AI Assistant API (Groq LLM + Geospatial Routing Engine)
// Computes verified Best Value, Cheapest, and Fastest shuttle options first,
// then feeds structured facts + conversation history to Groq so responses are accurate and helpful.
const express = require('express');
const router = express.Router();
const db = require('../db');
const { FEATURES } = require('../config/features');
const { searchPlaces, resolvePlace } = require('../services/placeResolver');
const { planJourney, enrichPlanWithStreets, formatWalk, projectPointToRoute } = require('../services/routingEngine');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_CENTER = { name: 'Your Location', lat: 23.0339, lng: 72.5562 };

function detectPreference(message, explicitPref) {
  if (['cheapest', 'fastest', 'best'].includes(explicitPref) && explicitPref !== 'best') {
    return explicitPref;
  }
  const q = message.toLowerCase();
  if (/cheap|lowest|sasta|kam\s*pais|budget|save\s*money|fare\s*kam|paise/i.test(q)) return 'cheapest';
  if (/fast|quick|jaldi|shortest\s*time|earliest|time\s*kam|urgent/i.test(q)) return 'fastest';
  return ['cheapest', 'fastest', 'best'].includes(explicitPref) ? explicitPref : 'best';
}

async function getLastMentionedPlaces(history = [], userLocation = null) {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h?.origin && h?.destination) {
      return { origin: h.origin, destination: h.destination };
    }
    if (h?.role === 'user' && h.content) {
      const parsed = await parseOriginAndDest(String(h.content), userLocation, [], false);
      if (parsed?.destination) return parsed;
    }
  }
  return null;
}

async function parseOriginAndDest(message, userLocation, history = [], allowHistory = true) {
  const cleaned = message.replace(/[?!.]+/g, ' ').trim();
  const userOrigin =
    userLocation && Number.isFinite(Number(userLocation.lat)) && Number.isFinite(Number(userLocation.lng))
      ? { name: 'Your Location', lat: Number(userLocation.lat), lng: Number(userLocation.lng) }
      : DEFAULT_CENTER;

  // Pattern 1: "from X to Y", "X se Y", "X to Y"
  const pairMatch =
    cleaned.match(/(?:from|se)\s+([a-z0-9\s\-.]{2,40}?)\s+(?:to|tak|jaana|jana|ke\s*liye|towards)\s+([a-z0-9\s\-.]{2,40})/i) ||
    cleaned.match(/([a-z0-9\s\-.]{2,35}?)\s+(?:to|se)\s+([a-z0-9\s\-.]{2,35})/i);

  if (pairMatch) {
    const rawOrigin = pairMatch[1].replace(/\b(from|mera|my location|current)\b/gi, '').trim();
    const rawDest = pairMatch[2]
      .replace(/\b(shuttle|route|best|cheap|cheapest|fastest|option|options|kaise|jau|jao|please|batao|show)\b/gi, '')
      .trim();
    const originResolved = rawOrigin.length >= 2 ? await resolvePlace(rawOrigin, { allowGeocode: true }) : null;
    const destResolved = rawDest.length >= 2 ? await resolvePlace(rawDest, { allowGeocode: true }) : null;
    if (destResolved) {
      return { origin: originResolved || userOrigin, destination: destResolved };
    }
  }

  // Pattern 2: known place scan
  const allKnown = await searchPlaces('', { allowGeocode: false, limit: 60 });
  const qLower = cleaned.toLowerCase();
  const hits = [];
  for (const p of allKnown) {
    const names = [p.name.toLowerCase(), ...(p.aliases || []).map(a => a.toLowerCase())];
    for (const alias of names) {
      if (alias.length >= 3 && qLower.includes(alias)) {
        const idx = qLower.indexOf(alias);
        if (!hits.some(h => h.name === p.name)) hits.push({ ...p, idx });
        break;
      }
    }
  }
  hits.sort((a, b) => a.idx - b.idx);

  if (hits.length >= 2) return { origin: hits[0], destination: hits[hits.length - 1] };
  if (hits.length === 1) return { origin: userOrigin, destination: hits[0] };

  // Pattern 3: Follow-up question reusing prior origin/destination context (e.g. "what about cheapest?")
  if (allowHistory && /cheap|fast|best|walk|time|fare|option|options|compare|other|another|sasta|jaldi|kitna|kitne|transfer|detail/i.test(qLower)) {
    const prev = await getLastMentionedPlaces(history, userOrigin);
    if (prev) return prev;
  }

  // Pattern 4: Geocode stripped destination
  const stripped = cleaned
    .replace(/\b(hi|hello|vyara|kem|cho|how|do|i|reach|go|get|to|find|best|cheapest|fastest|shuttle|route|routes|from|my|location|near|me|kaise|jaun|jau|batao|tell|show|what|are|the|in)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (stripped.length >= 4 && !/^(near|routes|fare|fares|stop|stops|help)$/i.test(stripped)) {
    const geo = await resolvePlace(stripped, { allowGeocode: true });
    if (geo) return { origin: userOrigin, destination: geo };
  }

  return { origin: userOrigin, destination: null };
}

function summarizeCorridorsNearUser(origin, routes) {
  return routes
    .map(r => {
      const p = projectPointToRoute(origin.lat, origin.lng, r);
      return {
        id: r.id,
        name: r.name,
        fareInr: r.fare,
        duration: r.duration,
        distanceKm: r.distance,
        walkM: p ? p.distM : 9999,
        nearestStop: p ? p.label : r.stops?.[0]?.name || 'Start',
        stops: (r.stops || []).map(s => s.name),
      };
    })
    .sort((a, b) => a.walkM - b.walkM);
}

function formatDeterministicReply({ origin, destination, plan, allPrefs, preference, nearbyCorridors }) {
  if (!destination) {
    if (!nearbyCorridors || nearbyCorridors.length === 0) {
      return 'No shuttle corridors have been published yet. Ask your Auto Union Admin to publish corridors in the Admin Portal (/admin). Once routes are added, ask me for any destination or nearby shuttle.';
    }
    const lines = nearbyCorridors
      .map((c, idx) => `${idx + 1}. **${c.name}** — ₹${c.fareInr} (${c.duration}, nearest boarding **${c.nearestStop}**, ~${formatWalk(c.walkM)} walk)`)
      .join('\n');
    return `Here are the active shuttle corridors closest to **${origin.name}**:\n\n${lines}\n\nTell me your destination (for example, **"Navrangpura to Thaltej"**) and pick **Best Value**, **Cheapest ₹**, or **Fastest** to get exact walking meters and shuttle transfers.`;
  }

  if (!plan || !plan.options || plan.options.length === 0) {
    if (!nearbyCorridors || nearbyCorridors.length === 0) {
      return 'No shuttle corridors have been published yet in this system. Once corridors are added in the Admin Portal (/admin), I will calculate exact walking and shuttle routes.';
    }
    return `No shuttle corridor currently connects **${origin.name}** to **${destination.name}** within walking range. Tap **Routes near me** or browse nearby corridors on the map.`;
  }

  const prefTitle =
    preference === 'cheapest' ? 'Cheapest ₹' : preference === 'fastest' ? 'Fastest Time' : 'Shuttle First (Best Value)';
  const top = plan.options[0];
  const stepLines = top.steps.map((s, idx) => `${idx + 1}. ${s.summary}`).join('\n');

  let compareNote = '';
  const cBest = allPrefs.best?.[0];
  const cCheap = allPrefs.cheapest?.[0];
  const cFast = allPrefs.fastest?.[0];
  if (cCheap && cFast && (cCheap.routeIds.join(',') !== cFast.routeIds.join(',') || cCheap.totalFareInr !== cFast.totalFareInr)) {
    compareNote = `\n\n**Trade-off Check:** Cheapest costs **₹${cCheap.totalFareInr}** (${cCheap.totalDurationMin} min), while Fastest takes **${cFast.totalDurationMin} min** (₹${cFast.totalFareInr}).`;
  } else if (cBest) {
    compareNote = `\n\nThis is already both your fastest (${cBest.totalDurationMin} min) and lowest-fare (₹${cBest.totalFareInr}) shuttle option.`;
  }

  return `**${prefTitle} — ${origin.name} → ${destination.name}**\n${stepLines}\n\nTotal: **₹${top.totalFareInr}** • **${top.totalDurationMin} min** • Walk **${formatWalk(top.totalWalkMeters)}**${compareNote}`;
}

function sanitizeModelReply(raw) {
  if (!raw) return '';
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

async function generateGroqReply(fallbackReply, { query, preference, origin, destination, plan, allPrefs, nearbyCorridors, history }) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey || apiKey === 'your_groq_api_key_here' || apiKey.trim().length < 10) {
    return fallbackReply;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);

  try {
    const model = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';
    const systemPrompt = `You are Vyara, the friendly, razor-sharp local shuttle assistant for CHALO in Ahmedabad.
STRICT RULES:
1. Reply concisely in clear, natural English (or simple Hinglish if the user writes in Hindi/Hinglish). Do not use raw emojis.
2. Be 100% grounded ONLY in the VERIFIED TRANSIT DATA JSON below. NEVER invent stops, bus numbers, metros, BRTS, fares, or walking distances not in the JSON.
3. For any destination query:
   - Clearly state exact walking meters to board, which shuttle to catch (fare in ₹ and ride minutes), any transfer if needed, and walking meters at destination.
   - Mention Option 2 briefly if rankedOptions contains more than one distinct corridor/crossing option.
   - Highlight the user's selected preference (${preference}) and state any Cheapest vs Fastest trade-off.
4. Keep formatting crisp and scannable with short bullet steps.`;

    const verifiedContext = {
      userLocation: origin,
      destination: destination || null,
      selectedPreference: preference,
      nearbyCorridors: nearbyCorridors.slice(0, 4),
      rankedOptions: (plan?.options || []).slice(0, 3).map(o => ({
        title: o.title,
        badge: o.badge,
        totalFareInr: o.totalFareInr,
        totalDurationMin: o.totalDurationMin,
        totalWalkMeters: o.totalWalkMeters,
        streetRouted: Boolean(o.streetRouted),
        steps: o.steps.map(s => ({
          summary: s.summary,
          turns: (s.maneuvers || []).slice(0, 4).map(m => `${m.instruction} (${m.distanceM} m)`),
        })),
      })),
      preferenceComparison: {
        bestValue: allPrefs.best?.[0]
          ? { title: allPrefs.best[0].title, fareInr: allPrefs.best[0].totalFareInr, min: allPrefs.best[0].totalDurationMin, walkM: allPrefs.best[0].totalWalkMeters }
          : null,
        cheapest: allPrefs.cheapest?.[0]
          ? { title: allPrefs.cheapest[0].title, fareInr: allPrefs.cheapest[0].totalFareInr, min: allPrefs.cheapest[0].totalDurationMin, walkM: allPrefs.cheapest[0].totalWalkMeters }
          : null,
        fastest: allPrefs.fastest?.[0]
          ? { title: allPrefs.fastest[0].title, fareInr: allPrefs.fastest[0].totalFareInr, min: allPrefs.fastest[0].totalDurationMin, walkM: allPrefs.fastest[0].totalWalkMeters }
          : null,
      },
    };

    const priorTurns = (Array.isArray(history) ? history : [])
      .slice(-6)
      .filter(h => h && (h.role === 'user' || h.role === 'assistant') && h.content)
      .map(h => ({ role: h.role, content: String(h.content).slice(0, 500) }));

    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.25,
        max_tokens: 750,
        messages: [
          { role: 'system', content: systemPrompt },
          ...priorTurns,
          {
            role: 'user',
            content: `User Message: "${query}"\n\nVERIFIED TRANSIT DATA:\n${JSON.stringify(verifiedContext, null, 2)}`,
          },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) return fallbackReply;
    const data = await res.json();
    const cleaned = sanitizeModelReply(data?.choices?.[0]?.message?.content);
    return cleaned.length >= 12 ? cleaned : fallbackReply;
  } catch {
    return fallbackReply;
  } finally {
    clearTimeout(timer);
  }
}

router.post('/', async (req, res) => {
  try {
    const { message, history = [], userLocation = null, originLat = null, originLng = null, preference = 'best' } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'message is required' });
    }

    const effectiveLocation =
      userLocation && Number.isFinite(Number(userLocation.lat))
        ? userLocation
        : Number.isFinite(Number(originLat)) && Number.isFinite(Number(originLng))
          ? { lat: Number(originLat), lng: Number(originLng) }
          : null;

    const queryText = String(message).trim();
    const appliedPref = detectPreference(queryText, preference);
    const routes = db.getActiveTransitRoutes({ includeFutureModes: FEATURES.MULTIMODAL_TRANSIT });

    const { origin, destination } = await parseOriginAndDest(queryText, effectiveLocation, history);
    const nearbyCorridors = summarizeCorridorsNearUser(origin, routes);

    let plan = null;
    let allPrefs = { best: [], cheapest: [], fastest: [] };

    if (destination) {
      const pBest = planJourney({ origin, destination, routes, preference: 'best', includeFutureModes: FEATURES.MULTIMODAL_TRANSIT });
      const pCheap = planJourney({ origin, destination, routes, preference: 'cheapest', includeFutureModes: FEATURES.MULTIMODAL_TRANSIT });
      const pFast = planJourney({ origin, destination, routes, preference: 'fastest', includeFutureModes: FEATURES.MULTIMODAL_TRANSIT });
      const rawSelected = appliedPref === 'cheapest' ? pCheap : appliedPref === 'fastest' ? pFast : pBest;
      // Enrich selected preference plan with Valhalla/OSRM gali paths & turns (cached for allPrefs)
      plan = await enrichPlanWithStreets(rawSelected, { maxOptions: 2 });
      const [eBest, eCheap, eFast] = await Promise.all([
        appliedPref === 'best' ? Promise.resolve(plan) : enrichPlanWithStreets(pBest, { maxOptions: 1 }),
        appliedPref === 'cheapest' ? Promise.resolve(plan) : enrichPlanWithStreets(pCheap, { maxOptions: 1 }),
        appliedPref === 'fastest' ? Promise.resolve(plan) : enrichPlanWithStreets(pFast, { maxOptions: 1 }),
      ]);
      allPrefs = { best: eBest.options, cheapest: eCheap.options, fastest: eFast.options };
    }

    const fallbackReply = formatDeterministicReply({
      origin,
      destination,
      plan,
      allPrefs,
      preference: appliedPref,
      nearbyCorridors,
    });

    const reply = nearbyCorridors.length === 0
      ? fallbackReply
      : await generateGroqReply(fallbackReply, {
      query: queryText,
      preference: appliedPref,
      origin,
      destination,
      plan,
      allPrefs,
      nearbyCorridors,
      history,
    });

    res.json({
      assistantName: 'Vyara',
      reply,
      appliedPreference: appliedPref,
      origin,
      destination,
      plans: plan ? plan.options : [],
      corridorsAlongPath: plan ? plan.corridorsAlongPath : [],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
