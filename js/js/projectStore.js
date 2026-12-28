// Dedicated Local Storage + JSON Export/Import Manager for MapStudio PRO AI
// Keeps Trips, Stops, Nearby Places, Header Layout, Summary Card, and Camera Blocks portable.

const STORAGE_KEY = 'mapstudio_saved_trips_v1';

export function serializeTrip(state, camDirector) {
  return {
    version: 20,
    savedAt: new Date().toISOString(),
    region: state.region,
    routeMode: state.routeMode,
    trainCoaches: state.trainCoaches,
    start: {
      lat: state.start.lat,
      lng: state.start.lng,
      name: state.start.name,
      offX: state.start.offX || 0,
      offY: state.start.offY || 0
    },
    end: {
      lat: state.end.lat,
      lng: state.end.lng,
      name: state.end.name,
      offX: state.end.offX || 0,
      offY: state.end.offY || 0
    },
    header: {
      title: state.headerTitle || '',
      grad: state.headerGrad || 'royal_gold',
      color: state.headerColor || '#facc15',
      size: state.headerSize || 15,
      gap: state.headerGap || 18,
      xPct: state.headerXPct ?? 50,
      yPx: state.headerYPx ?? 10
    },
    summary: {
      show: state.showSummary,
      title: state.summaryTitle || '',
      text: state.summaryText || '',
      detailSize: state.summaryDetailSize || 12.5,
      xPct: state.summaryXPct ?? 50,
      yPct: state.summaryYPct ?? 80
    },
    stops: (state.stops || []).map((st) => ({
      id: st.id,
      name: st.name || '',
      fact: st.fact || '',
      km: st.km,
      lat: st.lat,
      lng: st.lng,
      color: st.color || 'yellow',
      confetti: Boolean(st.confetti),
      action: st.action || 'pass',
      propSize: st.propSize || 1.5,
      propTriggerKm: st.propTriggerKm || 1.0
    })),
    landmarks: (state.landmarks || []).map((lm) => ({
      id: lm.id,
      name: lm.name || '',
      lat: lm.lat,
      lng: lm.lng,
      visible: lm.visible !== false,
      scale: lm.scale || 1.0,
      propSize: lm.propSize || 1.5,
      propTriggerKm: lm.propTriggerKm || 1.5
    })),
    camera: camDirector ? {
      enabled: Boolean(camDirector.state.enabled),
      blocks: (camDirector.state.blocks || []).map((b) => ({ ...b })),
      textBlocks: (camDirector.state.textBlocks || []).map((t) => ({ ...t }))
    } : null
  };
}

export function listSavedTrips() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveTripLocal(tripName, payload) {
  const name = String(tripName || '').trim() || `${payload.start?.name || 'Start'} → ${payload.end?.name || 'End'}`;
  const list = listSavedTrips();
  const existingIdx = list.findIndex((t) => t.name.toLowerCase() === name.toLowerCase());
  const entry = {
    id: existingIdx >= 0 ? list[existingIdx].id : `trip_${Date.now()}`,
    name,
    updatedAt: new Date().toISOString(),
    data: payload
  };
  if (existingIdx >= 0) list[existingIdx] = entry;
  else list.unshift(entry);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 40)));
  return entry;
}

export function deleteTripLocal(tripId) {
  const list = listSavedTrips().filter((t) => t.id !== tripId);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  return list;
}

export function exportTripJsonFile(tripName, payload) {
  const safeName = String(tripName || 'mapstudio-trip')
    .trim()
    .replace(/[^\w\u0900-\u097F-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'mapstudio-trip';
  const blob = new Blob([JSON.stringify({ name: tripName || safeName, data: payload }, null, 2)], {
    type: 'application/json'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseImportedTripJson(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON file');
  const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  if (!data.start && !data.stops && !data.landmarks) {
    throw new Error('JSON में valid MapStudio Trip, Stops या Places नहीं मिले।');
  }
  return {
    name: parsed.name || `${data.start?.name || 'Imported'} Trip`,
    data
  };
}
