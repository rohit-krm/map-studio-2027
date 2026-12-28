// Pure Geographic & Route Curve Smoothing Engine for MapStudio Pro

export function toRad(d) {
  return (d * Math.PI) / 180;
}

export function toDeg(r) {
  return (r * 180) / Math.PI;
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDeg(lng1, lat1, lng2, lat2) {
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const l = toRad(lng2 - lng1);
  return (
    (toDeg(
      Math.atan2(
        Math.sin(l) * Math.cos(p2),
        Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l)
      )
    ) +
      360) %
    360
  );
}

export function angleDiff(a, b) {
  return Math.abs(((b - a + 540) % 360) - 180);
}

export function lerpAngle(a, b, t) {
  return (a + (((b - a + 540) % 360) - 180) * t + 360) % 360;
}

// Ultra-Smooth Road Curve Smoother (Eliminates sharp cuts even when zoomed out)
export function smoothRouteCorners(rawCoords) {
  if (!Array.isArray(rawCoords) || rawCoords.length < 3) return rawCoords;

  // 1. Simplify micro-zigzags by keeping points spaced by ~65m (preserves start & end)
  const minStepKm = 0.065;
  const resampled = [rawCoords[0]];
  let last = rawCoords[0];
  for (let i = 1; i < rawCoords.length - 1; i++) {
    const p = rawCoords[i];
    if (haversineKm(last[1], last[0], p[1], p[0]) >= minStepKm) {
      resampled.push(p);
      last = p;
    }
  }
  resampled.push(rawCoords[rawCoords.length - 1]);

  // 2. Apply 3 Chaikin corner-cutting passes for silky sweeping turns
  let pts = resampled;
  for (let it = 0; it < 3; it++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      next.push(
        [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
        [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]
      );
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
}

export function buildTable(rawCoords) {
  const coords = smoothRouteCorners(rawCoords);
  const cumKm = [0];
  for (let i = 1; i < coords.length; i++) {
    cumKm.push(
      cumKm[i - 1] + haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
    );
  }
  const bearings = coords.map((_, i) =>
    i < coords.length - 1
      ? bearingDeg(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1])
      : 0
  );
  bearings[coords.length - 1] = bearings[coords.length - 2] || 0;
  const totalKm = Math.max(0.05, cumKm[cumKm.length - 1]);

  const turns = [];
  const step = Math.max(1, Math.floor(coords.length / 200));
  for (let i = step; i < coords.length - step; i += step) {
    const b1 = bearingDeg(coords[i - step][0], coords[i - step][1], coords[i][0], coords[i][1]);
    const b2 = bearingDeg(coords[i][0], coords[i][1], coords[i + step][0], coords[i + step][1]);
    const diff = angleDiff(b1, b2);
    if (diff >= 24) turns.push({ km: cumKm[i], sev: Math.min(1, (diff - 24) / 60) });
  }
  return { coords, cumKm, bearings, totalKm, turns };
}

export function findNearestKmOnRoute(table, lat, lng) {
  if (!table || !table.coords.length) return 1.0;
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < table.coords.length; i++) {
    const c = table.coords[i];
    const d = (c[1] - lat) ** 2 + (c[0] - lng) ** 2;
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  return Number(Math.max(0.1, Math.min(table.totalKm - 0.1, table.cumKm[bestIdx])).toFixed(2));
}
