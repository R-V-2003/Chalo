// Geospatial Route-Finding, Breakdown & Multi-Preference Ranking Engine
// Computes door-to-door shuttle journeys from continuous polyline/stop projection
// + Stage-2 Valhalla/OSRM gali-level street routing, with future multimodal hooks.
const { getStreetRoute } = require('./streetRouter');

const EARTH_RADIUS_M = 6371000;
const WALK_SPEED_M_PER_MIN = 78; // ~4.7 km/h realistic city walk

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function walkMinutes(meters) {
  if (meters <= 35) return 0;
  return Math.max(1, Math.round(meters / WALK_SPEED_M_PER_MIN));
}

function formatWalk(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Projects a lat/lng point onto every segment of a route polyline.
 * Returns closest point, distance in meters, segment index, along-route distance,
 * and nearest named stop near that point.
 */
function projectPointToRoute(lat, lng, route) {
  const pts =
    Array.isArray(route.path) && route.path.length >= 2
      ? route.path
      : (route.stops || []).map(s => [s.lat, s.lng]);

  if (pts.length === 0) return null;

  const cosLat = Math.cos(toRad(lat));
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.max(0.2, cosLat);

  // Cumulative distances along polyline vertices
  const cumDist = [0];
  for (let i = 1; i < pts.length; i++) {
    cumDist.push(cumDist[i - 1] + haversineMeters(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  }

  let best = {
    distM: Infinity,
    lat: pts[0][0],
    lng: pts[0][1],
    segIdx: 0,
    t: 0,
    alongM: 0,
  };

  if (pts.length === 1) {
    best.distM = haversineMeters(lat, lng, pts[0][0], pts[0][1]);
  } else {
    for (let i = 0; i < pts.length - 1; i++) {
      const [aLat, aLng] = pts[i];
      const [bLat, bLng] = pts[i + 1];

      const ax = (aLng - lng) * mPerDegLng;
      const ay = (aLat - lat) * mPerDegLat;
      const bx = (bLng - lng) * mPerDegLng;
      const by = (bLat - lat) * mPerDegLat;

      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      let t = 0;
      if (lenSq > 1e-6) {
        t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
      }

      const qLat = aLat + t * (bLat - aLat);
      const qLng = aLng + t * (bLng - aLng);
      const distM = haversineMeters(lat, lng, qLat, qLng);

      if (distM < best.distM) {
        const segLen = cumDist[i + 1] - cumDist[i];
        best = {
          distM,
          lat: qLat,
          lng: qLng,
          segIdx: i,
          t,
          alongM: cumDist[i] + t * segLen,
        };
      }
    }
  }

  // Match nearest named stop for human-friendly boarding/alighting label
  let nearestStop = null;
  let nearestStopDist = Infinity;
  for (const s of route.stops || []) {
    const d = haversineMeters(best.lat, best.lng, s.lat, s.lng);
    if (d < nearestStopDist) {
      nearestStopDist = d;
      nearestStop = s;
    }
  }

  const label =
    nearestStop && nearestStopDist <= 420
      ? nearestStop.name
      : nearestStop
      ? `${route.name.split(' to ')[0]} Corridor (near ${nearestStop.name})`
      : route.name;

  return {
    ...best,
    distM: Math.round(best.distM),
    label,
    nearestStop,
    pts,
    totalRouteM: cumDist[cumDist.length - 1] || 1,
  };
}

function extractPathSlice(pts, projA, projB) {
  const forward = projA.alongM <= projB.alongM;
  const start = forward ? projA : projB;
  const end = forward ? projB : projA;

  const slice = [[start.lat, start.lng]];
  for (let i = start.segIdx + 1; i <= end.segIdx; i++) {
    slice.push(pts[i]);
  }
  slice.push([end.lat, end.lng]);
  if (!forward) slice.reverse();
  return slice;
}

function estimateLegFare(route, rideDistanceM) {
  const baseFare = Number(route.fare) || 10;
  const totalDistM = Math.max(1000, (Number(route.distance) || 4) * 1000);
  const ratio = rideDistanceM / totalDistM;

  if (route.mode === 'metro') {
    return Math.max(10, Math.min(35, Math.round(5 + (rideDistanceM / 1000) * 3)));
  }
  if (route.mode === 'brts') {
    return Math.max(5, Math.min(25, Math.round(4 + (rideDistanceM / 1000) * 2)));
  }
  // Shared Shuttle auto fares: short hop >= ₹6, longer hop full corridor fare
  if (ratio < 0.42) return Math.max(6, Math.round(baseFare * 0.6));
  return baseFare;
}

function estimateLegRideMinutes(route, rideDistanceM) {
  const speedKmh = Number(route.speed_kmh) || (route.mode === 'metro' ? 34 : route.mode === 'brts' ? 28 : 24);
  return Math.max(2, Math.round(((rideDistanceM / 1000) / speedKmh) * 60));
}

function buildDirectOption(origin, dest, route, maxWalkM = 2200) {
  const board = projectPointToRoute(origin.lat, origin.lng, route);
  const alight = projectPointToRoute(dest.lat, dest.lng, route);
  if (!board || !alight) return null;

  if (board.distM > maxWalkM || alight.distM > maxWalkM) return null;

  const rideM = Math.abs(alight.alongM - board.alongM);
  const directM = haversineMeters(origin.lat, origin.lng, dest.lat, dest.lng);
  if (rideM < 250) return null;

  // Skip corridors that leave user walking farther than just walking directly
  if (directM < 900 && board.distM + alight.distM >= directM * 0.98) {
    return null;
  }

  const walk1Min = walkMinutes(board.distM);
  const walk2Min = walkMinutes(alight.distM);
  const waitMin = Math.max(1, Math.round((Number(route.frequency_min) || 6) / 2));
  const rideMin = estimateLegRideMinutes(route, rideM);
  const fareInr = estimateLegFare(route, rideM);
  const totalWalkMeters = board.distM + alight.distM;
  const totalDurationMin = walk1Min + waitMin + rideMin + walk2Min;

  const pathSlice = extractPathSlice(board.pts, board, alight);
  const direction = board.alongM <= alight.alongM ? 'forward' : 'reverse';
  const rideLabel = `${route.name}${direction === 'reverse' ? ' (Return)' : ''}`;

  const steps = [];
  if (board.distM > 35) {
    steps.push({
      type: 'walk',
      fromLabel: origin.name || 'Your Location',
      toLabel: board.label,
      distanceM: board.distM,
      durationMin: walk1Min,
      fareInr: 0,
      fromPoint: [origin.lat, origin.lng],
      toPoint: [board.lat, board.lng],
      summary: `Walk ${formatWalk(board.distM)} (${walk1Min} min) to ${board.label}`,
    });
  }
  steps.push({
    type: 'ride',
    mode: route.mode || 'shuttle',
    routeId: route.id,
    routeName: rideLabel,
    color: route.color || '#22A147',
    fromLabel: board.label,
    toLabel: alight.label,
    boardPoint: [board.lat, board.lng],
    alightPoint: [alight.lat, alight.lng],
    distanceM: Math.round(rideM),
    durationMin: rideMin,
    waitMin,
    fareInr,
    pathSlice,
    summary: `Take ${rideLabel} (${rideMin} min • ₹${fareInr}) to ${alight.label}`,
  });
  if (alight.distM > 35) {
    steps.push({
      type: 'walk',
      fromLabel: alight.label,
      toLabel: dest.name || 'Destination',
      distanceM: alight.distM,
      durationMin: walk2Min,
      fareInr: 0,
      fromPoint: [alight.lat, alight.lng],
      toPoint: [dest.lat, dest.lng],
      summary: `Walk ${formatWalk(alight.distM)} (${walk2Min} min) to ${dest.name || 'Destination'}`,
    });
  }

  return {
    id: `direct-${route.id}`,
    kind: route.mode === 'shuttle' ? 'direct_shuttle' : 'direct_public_transit',
    primaryMode: route.mode || 'shuttle',
    routeIds: [route.id],
    title: rideLabel,
    totalFareInr: fareInr,
    totalDurationMin,
    totalWalkMeters,
    totalRideMeters: Math.round(rideM),
    transferCount: 0,
    steps,
    summaryText: steps.map(s => s.summary).join(' → '),
  };
}

/**
 * Finds the closest crossing/transfer point between two transit routes.
 */
function findClosestTransfer(routeA, routeB, maxTransferWalkM = 1050) {
  const ptsA = (routeA.path && routeA.path.length >= 2) ? routeA.path : (routeA.stops || []).map(s => [s.lat, s.lng]);
  const ptsB = (routeB.path && routeB.path.length >= 2) ? routeB.path : (routeB.stops || []).map(s => [s.lat, s.lng]);
  if (ptsA.length === 0 || ptsB.length === 0) return null;

  // Sample up to ~35 evenly spaced indices per route for fast O(N*M) lookup
  const stepA = Math.max(1, Math.floor(ptsA.length / 35));
  const stepB = Math.max(1, Math.floor(ptsB.length / 35));

  let best = { distM: Infinity, aPt: null, bPt: null };
  for (let i = 0; i < ptsA.length; i += stepA) {
    for (let j = 0; j < ptsB.length; j += stepB) {
      const d = haversineMeters(ptsA[i][0], ptsA[i][1], ptsB[j][0], ptsB[j][1]);
      if (d < best.distM) {
        best = { distM: d, aPt: ptsA[i], bPt: ptsB[j] };
      }
    }
  }

  if (best.distM > maxTransferWalkM || !best.aPt || !best.bPt) return null;

  const projA = projectPointToRoute(best.aPt[0], best.aPt[1], routeA);
  const projB = projectPointToRoute(best.bPt[0], best.bPt[1], routeB);
  if (!projA || !projB) return null;

  return {
    transferWalkM: Math.round(best.distM),
    projA,
    projB,
  };
}

function buildTransferOption(origin, dest, routeA, routeB, maxEdgeWalkM = 1800) {
  const xfer = findClosestTransfer(routeA, routeB, 1050);
  if (!xfer) return null;

  const boardA = projectPointToRoute(origin.lat, origin.lng, routeA);
  const alightB = projectPointToRoute(dest.lat, dest.lng, routeB);
  if (!boardA || !alightB) return null;
  if (boardA.distM > maxEdgeWalkM || alightB.distM > maxEdgeWalkM) return null;

  const leg1RideM = Math.abs(xfer.projA.alongM - boardA.alongM);
  const leg2RideM = Math.abs(alightB.alongM - xfer.projB.alongM);
  if (leg1RideM < 300 || leg2RideM < 300) return null;

  const walk1Min = walkMinutes(boardA.distM);
  const walkXferMin = walkMinutes(xfer.transferWalkM);
  const walk2Min = walkMinutes(alightB.distM);
  const wait1Min = Math.max(1, Math.round((Number(routeA.frequency_min) || 6) / 2));
  const wait2Min = Math.max(1, Math.round((Number(routeB.frequency_min) || 6) / 2));
  const ride1Min = estimateLegRideMinutes(routeA, leg1RideM);
  const ride2Min = estimateLegRideMinutes(routeB, leg2RideM);
  const fare1 = estimateLegFare(routeA, leg1RideM);
  const fare2 = estimateLegFare(routeB, leg2RideM);

  const totalWalkMeters = boardA.distM + xfer.transferWalkM + alightB.distM;
  const totalFareInr = fare1 + fare2;
  const totalDurationMin = walk1Min + wait1Min + ride1Min + walkXferMin + wait2Min + ride2Min + walk2Min;

  const isAllShuttle = routeA.mode === 'shuttle' && routeB.mode === 'shuttle';
  const primaryMode = isAllShuttle ? 'shuttle' : (routeB.mode !== 'shuttle' ? routeB.mode : routeA.mode);
  const kind = isAllShuttle ? 'shuttle_transfer' : 'future_multimodal';

  const sliceA = extractPathSlice(boardA.pts, boardA, xfer.projA);
  const sliceB = extractPathSlice(alightB.pts, xfer.projB, alightB);
  const transferLabel = xfer.projA.label === xfer.projB.label
    ? `${xfer.projA.label} Crossing`
    : `${xfer.projA.label} → ${xfer.projB.label}`;

  const steps = [];
  if (boardA.distM > 35) {
    steps.push({
      type: 'walk',
      fromLabel: origin.name || 'Your Location',
      toLabel: boardA.label,
      distanceM: boardA.distM,
      durationMin: walk1Min,
      fareInr: 0,
      fromPoint: [origin.lat, origin.lng],
      toPoint: [boardA.lat, boardA.lng],
      summary: `Walk ${formatWalk(boardA.distM)} to ${boardA.label}`,
    });
  }
  steps.push({
    type: 'ride',
    mode: routeA.mode || 'shuttle',
    routeId: routeA.id,
    routeName: routeA.name,
    color: routeA.color || '#22A147',
    fromLabel: boardA.label,
    toLabel: xfer.projA.label,
    boardPoint: [boardA.lat, boardA.lng],
    alightPoint: [xfer.projA.lat, xfer.projA.lng],
    distanceM: Math.round(leg1RideM),
    durationMin: ride1Min,
    waitMin: wait1Min,
    fareInr: fare1,
    pathSlice: sliceA,
    summary: `Take ${routeA.name} (₹${fare1} • ${ride1Min} min) to ${xfer.projA.label}`,
  });
  steps.push({
    type: 'transfer',
    fromLabel: xfer.projA.label,
    toLabel: xfer.projB.label,
    distanceM: xfer.transferWalkM,
    durationMin: walkXferMin,
    fareInr: 0,
    fromPoint: [xfer.projA.lat, xfer.projA.lng],
    toPoint: [xfer.projB.lat, xfer.projB.lng],
    summary: `Transfer at ${transferLabel} (${formatWalk(xfer.transferWalkM)})`,
  });
  steps.push({
    type: 'ride',
    mode: routeB.mode || 'shuttle',
    routeId: routeB.id,
    routeName: routeB.name,
    color: routeB.color || '#2563EB',
    fromLabel: xfer.projB.label,
    toLabel: alightB.label,
    boardPoint: [xfer.projB.lat, xfer.projB.lng],
    alightPoint: [alightB.lat, alightB.lng],
    distanceM: Math.round(leg2RideM),
    durationMin: ride2Min,
    waitMin: wait2Min,
    fareInr: fare2,
    pathSlice: sliceB,
    summary: `Switch to ${routeB.name} (₹${fare2} • ${ride2Min} min) to ${alightB.label}`,
  });
  if (alightB.distM > 35) {
    steps.push({
      type: 'walk',
      fromLabel: alightB.label,
      toLabel: dest.name || 'Destination',
      distanceM: alightB.distM,
      durationMin: walk2Min,
      fareInr: 0,
      fromPoint: [alightB.lat, alightB.lng],
      toPoint: [dest.lat, dest.lng],
      summary: `Walk ${formatWalk(alightB.distM)} to ${dest.name || 'Destination'}`,
    });
  }

  return {
    id: `xfer-${routeA.id}-${routeB.id}`,
    kind,
    primaryMode,
    routeIds: [routeA.id, routeB.id],
    title: `${routeA.name} → ${routeB.name}`,
    totalFareInr,
    totalDurationMin,
    totalWalkMeters,
    totalRideMeters: Math.round(leg1RideM + leg2RideM),
    transferCount: 1,
    steps,
    summaryText: steps.map(s => s.summary).join(' → '),
  };
}

/**
 * Finds future 3-leg multimodal paths (Shuttle -> Public Transit -> Shuttle)
 * automatically when `includeFutureModes = true` and BRTS/Metro routes exist in DB.
 */
function buildFutureThreeLegOptions(origin, dest, routes) {
  const shuttles = routes.filter(r => r.mode === 'shuttle');
  const transit = routes.filter(r => r.mode === 'brts' || r.mode === 'metro');
  if (shuttles.length === 0 || transit.length === 0) return [];

  const results = [];
  for (const trunk of transit) {
    for (const firstShuttle of shuttles) {
      const x1 = findClosestTransfer(firstShuttle, trunk, 450);
      if (!x1) continue;
      const board1 = projectPointToRoute(origin.lat, origin.lng, firstShuttle);
      if (!board1 || board1.distM > 1400) continue;

      for (const lastShuttle of shuttles) {
        if (lastShuttle.id === firstShuttle.id) continue;
        const x2 = findClosestTransfer(trunk, lastShuttle, 450);
        if (!x2) continue;
        const alight3 = projectPointToRoute(dest.lat, dest.lng, lastShuttle);
        if (!alight3 || alight3.distM > 1400) continue;

        const r1M = Math.abs(x1.projA.alongM - board1.alongM);
        const r2M = Math.abs(x2.projA.alongM - x1.projB.alongM);
        const r3M = Math.abs(alight3.alongM - x2.projB.alongM);
        if (r1M < 250 || r2M < 400 || r3M < 250) continue;

        const walkM = board1.distM + x1.transferWalkM + x2.transferWalkM + alight3.distM;
        const f1 = estimateLegFare(firstShuttle, r1M);
        const f2 = estimateLegFare(trunk, r2M);
        const f3 = estimateLegFare(lastShuttle, r3M);
        const d1 = estimateLegRideMinutes(firstShuttle, r1M) + walkMinutes(board1.distM) + 3;
        const d2 = estimateLegRideMinutes(trunk, r2M) + walkMinutes(x1.transferWalkM) + 4;
        const d3 = estimateLegRideMinutes(lastShuttle, r3M) + walkMinutes(x2.transferWalkM) + walkMinutes(alight3.distM) + 3;

        const steps = [
          { type: 'walk', fromLabel: origin.name || 'Origin', toLabel: board1.label, distanceM: board1.distM, durationMin: walkMinutes(board1.distM), fareInr: 0, fromPoint: [origin.lat, origin.lng], toPoint: [board1.lat, board1.lng], summary: `Walk ${formatWalk(board1.distM)} to ${board1.label}` },
          { type: 'ride', mode: 'shuttle', routeId: firstShuttle.id, routeName: firstShuttle.name, color: firstShuttle.color, fromLabel: board1.label, toLabel: x1.projA.label, distanceM: Math.round(r1M), durationMin: estimateLegRideMinutes(firstShuttle, r1M), fareInr: f1, pathSlice: extractPathSlice(board1.pts, board1, x1.projA), summary: `Take ${firstShuttle.name} (₹${f1}) to ${x1.projA.label}` },
          { type: 'ride', mode: trunk.mode, routeId: trunk.id, routeName: trunk.name, color: trunk.color || '#FF6B00', fromLabel: x1.projB.label, toLabel: x2.projA.label, distanceM: Math.round(r2M), durationMin: estimateLegRideMinutes(trunk, r2M), fareInr: f2, pathSlice: extractPathSlice(x1.projB.pts, x1.projB, x2.projA), summary: `Board ${trunk.mode.toUpperCase()} ${trunk.name} (₹${f2}) to ${x2.projA.label}` },
          { type: 'ride', mode: 'shuttle', routeId: lastShuttle.id, routeName: lastShuttle.name, color: lastShuttle.color, fromLabel: x2.projB.label, toLabel: alight3.label, distanceM: Math.round(r3M), durationMin: estimateLegRideMinutes(lastShuttle, r3M), fareInr: f3, pathSlice: extractPathSlice(alight3.pts, x2.projB, alight3), summary: `Transfer to ${lastShuttle.name} (₹${f3}) to ${alight3.label}` },
          { type: 'walk', fromLabel: alight3.label, toLabel: dest.name || 'Destination', distanceM: alight3.distM, durationMin: walkMinutes(alight3.distM), fareInr: 0, fromPoint: [alight3.lat, alight3.lng], toPoint: [dest.lat, dest.lng], summary: `Walk ${formatWalk(alight3.distM)} to ${dest.name || 'Destination'}` },
        ];

        results.push({
          id: `mm-${firstShuttle.id}-${trunk.id}-${lastShuttle.id}`,
          kind: 'future_multimodal',
          primaryMode: 'shuttle_multimodal',
          routeIds: [firstShuttle.id, trunk.id, lastShuttle.id],
          title: `${firstShuttle.name} → ${trunk.mode.toUpperCase()} → ${lastShuttle.name}`,
          totalFareInr: f1 + f2 + f3,
          totalDurationMin: d1 + d2 + d3,
          totalWalkMeters: walkM,
          totalRideMeters: Math.round(r1M + r2M + r3M),
          transferCount: 2,
          steps,
          summaryText: steps.map(s => s.summary).join(' → '),
        });
      }
    }
  }
  return results;
}

function scoreBestValue(opt) {
  const modePenalty = opt.primaryMode === 'shuttle' ? 0 : opt.primaryMode === 'shuttle_multimodal' ? 8 : 16;
  const xferPenalty = opt.transferCount * 9;
  return opt.totalWalkMeters * 0.024 + opt.totalDurationMin * 1.4 + opt.totalFareInr * 0.8 + modePenalty + xferPenalty;
}

function rankOptions(candidates, preference = 'best') {
  const pref = ['best', 'cheapest', 'fastest'].includes(preference) ? preference : 'best';
  const sorted = [...candidates];

  sorted.sort((a, b) => {
    if (pref === 'cheapest') {
      if (a.totalFareInr !== b.totalFareInr) return a.totalFareInr - b.totalFareInr;
      if (a.transferCount !== b.transferCount) return a.transferCount - b.transferCount;
      return a.totalDurationMin - b.totalDurationMin;
    }
    if (pref === 'fastest') {
      if (a.totalDurationMin !== b.totalDurationMin) return a.totalDurationMin - b.totalDurationMin;
      if (a.totalWalkMeters !== b.totalWalkMeters) return a.totalWalkMeters - b.totalWalkMeters;
      return a.totalFareInr - b.totalFareInr;
    }
    return scoreBestValue(a) - scoreBestValue(b);
  });

  // Deduplicate identical route signatures
  const seen = new Set();
  const unique = [];
  for (const opt of sorted) {
    const sig = `${opt.routeIds.join('->')}:${opt.steps.map(s => s.toLabel).join('|')}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push(opt);
    }
  }

  return unique.slice(0, 5).map((opt, idx) => ({
    ...opt,
    rank: idx + 1,
    badge:
      idx === 0
        ? pref === 'cheapest'
          ? 'CHEAPEST OPTION'
          : pref === 'fastest'
          ? 'FASTEST OPTION'
          : 'BEST SHUTTLE ROUTE'
        : opt.transferCount > 0
        ? 'CROSSING ROUTE'
        : 'DIRECT OPTION',
  }));
}

/**
 * Main journey planner entry point.
 */
function planJourney({ origin, destination, routes = [], preference = 'best', includeFutureModes = false }) {
  if (!origin || !destination || !Array.isArray(routes) || routes.length === 0) {
    return {
      origin,
      destination,
      directDistanceM: 0,
      appliedPreference: preference,
      corridorsAlongPath: [],
      options: [],
    };
  }

  const activeRoutes = routes.filter(r => includeFutureModes || (r.mode || 'shuttle') === 'shuttle');
  const directDistanceM = Math.round(haversineMeters(origin.lat, origin.lng, destination.lat, destination.lng));

  // Direct single-route candidates (evaluate all active routes, including nearest fallback if none close)
  let candidates = [];
  for (const r of activeRoutes) {
    const opt = buildDirectOption(origin, destination, r, 2200);
    if (opt) candidates.push(opt);
  }

  // Crossing / 1-transfer candidates whenever no ultra-close direct corridor exists OR as extra options
  const hasCloseDirect = candidates.some(c => c.totalWalkMeters <= 600);
  if (!hasCloseDirect || candidates.length < 3) {
    for (let i = 0; i < activeRoutes.length; i++) {
      for (let j = 0; j < activeRoutes.length; j++) {
        if (i === j) continue;
        const xOpt = buildTransferOption(origin, destination, activeRoutes[i], activeRoutes[j], 1600);
        if (xOpt) candidates.push(xOpt);
      }
    }
  }

  // Future multimodal 3-leg chains (Shuttle -> BRTS/Metro -> Shuttle) when flagged on
  if (includeFutureModes) {
    candidates.push(...buildFutureThreeLegOptions(origin, destination, activeRoutes));
  }

  // Fallback: if destination is far outside corridor bounds (> 2.2km), return nearest shuttle starter route
  if (candidates.length === 0) {
    for (const r of activeRoutes) {
      const board = projectPointToRoute(origin.lat, origin.lng, r);
      const alight = projectPointToRoute(destination.lat, destination.lng, r);
      if (!board || !alight) continue;
      if (board.distM + alight.distM < directDistanceM + 2000) {
        const opt = buildDirectOption(origin, destination, r, 6000);
        if (opt) candidates.push(opt);
      }
    }
  }

  const options = rankOptions(candidates, preference);

  // Corridors sorted by minimum combined distance to origin & destination path
  const corridorsAlongPath = activeRoutes
    .map(r => {
      const b = projectPointToRoute(origin.lat, origin.lng, r);
      const a = projectPointToRoute(destination.lat, destination.lng, r);
      return {
        routeId: r.id,
        name: r.name,
        fare: r.fare,
        mode: r.mode || 'shuttle',
        color: r.color,
        walkToPickupM: b ? b.distM : 9999,
        walkToDestM: a ? a.distM : 9999,
        pickupStop: b ? b.label : r.stops?.[0]?.name,
        dropStop: a ? a.label : r.stops?.[r.stops.length - 1]?.name,
      };
    })
    .sort((x, y) => (x.walkToPickupM + x.walkToDestM) - (y.walkToPickupM + y.walkToDestM));

  return {
    origin,
    destination,
    directDistanceM,
    appliedPreference: preference,
    streetRouted: false,
    corridorsAlongPath,
    options,
  };
}

/**
 * Stage 2 Hybrid Refinement:
 * Calls streetRouter (Valhalla pedestrian -> OSRM -> fallback) on unique walk/transfer legs
 * across top options so straight lines become turn-by-turn street/gali paths with real distances.
 */
async function enrichPlanWithStreets(plan, { maxOptions = 3, offlineOnly = false } = {}) {
  if (!plan || !Array.isArray(plan.options) || plan.options.length === 0) {
    return plan;
  }

  const targetCount = Math.min(maxOptions, plan.options.length);
  const legRequests = new Map();

  for (let i = 0; i < targetCount; i++) {
    for (const step of plan.options[i].steps || []) {
      if ((step.type === 'walk' || step.type === 'transfer') && step.fromPoint && step.toPoint) {
        const key = `${step.fromPoint[0].toFixed(4)},${step.fromPoint[1].toFixed(4)}->${step.toPoint[0].toFixed(4)},${step.toPoint[1].toFixed(4)}`;
        if (!legRequests.has(key)) {
          legRequests.set(key, getStreetRoute(step.fromPoint, step.toPoint, 'pedestrian', { offlineOnly }));
        }
      }
    }
  }

  const keys = [...legRequests.keys()];
  const results = await Promise.all(legRequests.values());
  const resolvedByKey = new Map(keys.map((k, idx) => [k, results[idx]]));

  let anyStreetProvider = null;

  const refinedTop = plan.options.slice(0, targetCount).map(opt => {
    let newWalkTotal = 0;
    let waitAndRideMin = 0;
    let newWalkMin = 0;

    const updatedSteps = (opt.steps || []).map(step => {
      if (step.type === 'ride') {
        waitAndRideMin += Number(step.durationMin || 0) + Number(step.waitMin || 0);
        return step;
      }
      if ((step.type === 'walk' || step.type === 'transfer') && step.fromPoint && step.toPoint) {
        const key = `${step.fromPoint[0].toFixed(4)},${step.fromPoint[1].toFixed(4)}->${step.toPoint[0].toFixed(4)},${step.toPoint[1].toFixed(4)}`;
        const street = resolvedByKey.get(key);
        if (street) {
          if (street.provider !== 'fallback' && !anyStreetProvider) {
            anyStreetProvider = street.provider;
          }
          const distanceM = street.distanceM;
          const durationMin = street.durationMin;
          newWalkTotal += distanceM;
          newWalkMin += durationMin;

          const labelPrefix = step.type === 'transfer' ? 'Walk' : 'Walk';
          return {
            ...step,
            distanceM,
            durationMin,
            pathSlice: street.path,
            routingProvider: street.provider,
            maneuvers: street.maneuvers,
            summary:
              step.type === 'transfer'
                ? `Walk ${formatWalk(distanceM)} (${durationMin} min) to transfer at ${step.toLabel}`
                : `${labelPrefix} ${formatWalk(distanceM)} (${durationMin} min) to ${step.toLabel}`,
          };
        }
      }
      newWalkTotal += Number(step.distanceM || 0);
      newWalkMin += Number(step.durationMin || 0);
      return step;
    });

    return {
      ...opt,
      streetRouted: true,
      totalWalkMeters: Math.round(newWalkTotal),
      totalDurationMin: waitAndRideMin + newWalkMin,
      steps: updatedSteps,
      summaryText: updatedSteps.map(s => s.summary).join(' → '),
    };
  });

  // Preserve cheapest/fastest/best ordering now that real street walk distances are known
  const merged = [...refinedTop, ...plan.options.slice(targetCount)];
  const reranked = rankOptions(merged, plan.appliedPreference);

  return {
    ...plan,
    streetRouted: Boolean(anyStreetProvider),
    streetProvider: anyStreetProvider || 'fallback',
    options: reranked,
  };
}

async function planJourneyWithStreets(params) {
  const basePlan = planJourney(params);
  return enrichPlanWithStreets(basePlan, { offlineOnly: Boolean(params?.offlineOnly) });
}

module.exports = {
  haversineMeters,
  walkMinutes,
  formatWalk,
  projectPointToRoute,
  planJourney,
  enrichPlanWithStreets,
  planJourneyWithStreets,
};
