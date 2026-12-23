(function () {
  const $ = (id) => document.getElementById(id);

  const state = {
    start: { lat: 25.74944, lng: 82.68494, name: 'जौनपुर शाही पुल' },
    end: { lat: 25.96654, lng: 82.65333, name: 'गुजर ताल, जौनपुर' },
    pickTarget: 'start',
    viewMode: 'satellite', // 'satellite' | 'street'
    zoom: 14.5,
    tilt: 45,
    durationSec: 22,
    routeTable: null,
    svPhotos: []
  };

  let map = null;
  let startMarker = null;
  let endMarker = null;
  let rafId = null;
  let playing = false;
  let progress = 0;
  let lastTs = null;
  let smoothAngle = 0;
  let smoothBearing = 0;

  const canvas = $('car-canvas');
  const ctx = canvas.getContext('2d');

  function toast(msg, ms = 2800) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(t._tm);
    t._tm = setTimeout(() => t.classList.add('hidden'), ms);
  }

  function toRad(d) { return (d * Math.PI) / 180; }
  function toDeg(r) { return (r * 180) / Math.PI; }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function bearingDeg(lng1, lat1, lng2, lat2) {
    const p1 = toRad(lat1), p2 = toRad(lat2), l = toRad(lng2 - lng1);
    return (toDeg(Math.atan2(Math.sin(l) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l))) + 360) % 360;
  }

  function lerpAngle(a, b, t) {
    const diff = ((b - a + 540) % 360) - 180;
    return (a + diff * t + 360) % 360;
  }

  function buildTable(coords) {
    const cumKm = [0];
    for (let i = 1; i < coords.length; i++) {
      cumKm.push(cumKm[i - 1] + haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
    }
    const bearings = coords.map((_, i) =>
      i < coords.length - 1
        ? bearingDeg(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1])
        : 0
    );
    bearings[coords.length - 1] = bearings[coords.length - 2] || 0;
    return { coords, cumKm, bearings, totalKm: Math.max(0.05, cumKm[cumKm.length - 1]) };
  }

  function sampleAt(table, km) {
    const { coords, cumKm, bearings, totalKm } = table;
    if (km <= 0) return { lng: coords[0][0], lat: coords[0][1], bearing: bearings[0], idx: 0 };
    if (km >= totalKm) {
      const n = coords.length - 1;
      return { lng: coords[n][0], lat: coords[n][1], bearing: bearings[n], idx: n };
    }
    let lo = 0, hi = cumKm.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cumKm[mid] <= km) lo = mid; else hi = mid;
    }
    const t = (km - cumKm[lo]) / Math.max(1e-8, cumKm[hi] - cumKm[lo]);
    return {
      lng: coords[lo][0] + (coords[hi][0] - coords[lo][0]) * t,
      lat: coords[lo][1] + (coords[hi][1] - coords[lo][1]) * t,
      bearing: lerpAngle(bearings[lo], bearings[hi], t),
      idx: lo
    };
  }

  function sliceCoords(table, endKm) {
    const pEnd = sampleAt(table, endKm);
    const out = table.coords.slice(0, pEnd.idx + 1);
    out.push([pEnd.lng, pEnd.lat]);
    return out;
  }

  function parseCoords(text) {
    const m = String(text || '').trim().match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
    return null;
  }

  async function geocodeIfNeeded(text) {
    const direct = parseCoords(text);
    if (direct) return direct;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(text)}`);
      const d = await r.json();
      if (Array.isArray(d) && d.length) {
        return { lat: parseFloat(d[0].lat), lng: parseFloat(d[0].lon) };
      }
    } catch {}
    return null;
  }

  function resizeCanvas() {
    const rect = $('map').getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function initMap() {
    map = new maplibregl.Map({
      container: 'map',
      style: {
        version: 8,
        sources: {
          esriSat: {
            type: 'raster',
            tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
            tileSize: 256,
            maxzoom: 17,
            attribution: 'Imagery © Esri, Maxar, Earthstar Geographics'
          }
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#0b1410' } },
          { id: 'sat', type: 'raster', source: 'esriSat', paint: { 'raster-fade-duration': 0 } }
        ]
      },
      center: [(state.start.lng + state.end.lng) / 2, (state.start.lat + state.end.lat) / 2],
      zoom: 11,
      pitch: 0,
      attributionControl: true
    });

    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    startMarker = new maplibregl.Marker({ color: '#22c55e', draggable: true })
      .setLngLat([state.start.lng, state.start.lat])
      .addTo(map);
    endMarker = new maplibregl.Marker({ color: '#ef4444', draggable: true })
      .setLngLat([state.end.lng, state.end.lat])
      .addTo(map);

    startMarker.on('dragend', () => {
      const p = startMarker.getLngLat();
      state.start.lat = p.lat; state.start.lng = p.lng;
      $('start-input').value = `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
    });
    endMarker.on('dragend', () => {
      const p = endMarker.getLngLat();
      state.end.lat = p.lat; state.end.lng = p.lng;
      $('end-input').value = `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
    });

    map.on('click', (e) => {
      if (state.pickTarget === 'start') {
        state.start.lat = e.lngLat.lat; state.start.lng = e.lngLat.lng;
        startMarker.setLngLat([e.lngLat.lng, e.lngLat.lat]);
        $('start-input').value = `${e.lngLat.lat.toFixed(5)}, ${e.lngLat.lng.toFixed(5)}`;
      } else {
        state.end.lat = e.lngLat.lat; state.end.lng = e.lngLat.lng;
        endMarker.setLngLat([e.lngLat.lng, e.lngLat.lat]);
        $('end-input').value = `${e.lngLat.lat.toFixed(5)}, ${e.lngLat.lng.toFixed(5)}`;
      }
    });

    map.on('load', resizeCanvas);
    window.addEventListener('resize', () => { map.resize(); resizeCanvas(); });
  }

  function addRouteLayers() {
    if (!state.routeTable) return;
    if (map.getSource('route-full')) {
      map.getSource('route-full').setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: state.routeTable.coords },
        properties: {}
      });
      return;
    }
    map.addSource('route-full', {
      type: 'geojson',
      data: { type: 'Feature', geometry: { type: 'LineString', coordinates: state.routeTable.coords }, properties: {} }
    });
    map.addSource('route-done', {
      type: 'geojson',
      data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [state.routeTable.coords[0], state.routeTable.coords[0]] }, properties: {} }
    });
    map.addLayer({
      id: 'route-casing', type: 'line', source: 'route-full',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.85 }
    });
    map.addLayer({
      id: 'route-core', type: 'line', source: 'route-full',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#0f172a', 'line-width': 6 }
    });
    map.addLayer({
      id: 'route-done-line', type: 'line', source: 'route-done',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#22c55e', 'line-width': 5.5 }
    });
  }

  async function scanStreetView(table) {
    state.svPhotos = [];
    $('sv-status').textContent = 'Street View (KartaView) चेक हो रहा है...';
    const count = 8;
    const found = [];
    for (let i = 0; i <= count; i++) {
      const km = (table.totalKm * i) / count;
      const p = sampleAt(table, km);
      try {
        let photos = [];
        const proxyRes = await fetch(`/api/streetview?lat=${p.lat.toFixed(6)}&lng=${p.lng.toFixed(6)}&radius=80`);
        if (proxyRes.ok && proxyRes.headers.get('content-type')?.includes('application/json')) {
          const d = await proxyRes.json();
          photos = (d.photos || []).map((ph) => ({ ...ph, showUrl: `/api/streetview?img=${encodeURIComponent(ph.url)}` }));
        } else {
          const direct = await fetch(`https://api.openstreetcam.org/2.0/photo/?lat=${p.lat.toFixed(6)}&lng=${p.lng.toFixed(6)}&radius=80&ipp=5`);
          if (direct.ok) {
            const j = await direct.json();
            const list = j?.result?.data || j?.osv?.list || [];
            photos = (Array.isArray(list) ? list : []).map((ph) => {
              const u = ph.fileurlProc || ph.fileurlLTh || ph.fileurlTh || '';
              return { id: String(ph.id || ''), lat: Number(ph.lat), lng: Number(ph.lng), shotDate: ph.shot_date || '', showUrl: u };
            }).filter((ph) => ph.showUrl.startsWith('http'));
          }
        }
        if (photos.length) {
          found.push({ km, ...photos[0] });
        }
      } catch {}
    }
    state.svPhotos = found;
    if (found.length > 0) {
      $('sv-status').textContent = `✓ ${found.length} जगह पर Street View फोटो मिलीं!`;
    } else {
      $('sv-status').textContent = 'इस रास्ते पर KartaView Street View उपलब्ध नहीं है।';
    }
    updateStreetCard(progress * table.totalKm);
  }

  function updateStreetCard(curKm) {
    const card = $('sv-card');
    if (state.viewMode !== 'street') {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');
    if (!state.svPhotos.length) {
      $('sv-img').classList.add('hidden');
      $('sv-caption').classList.add('hidden');
      $('sv-empty').classList.remove('hidden');
      return;
    }
    $('sv-empty').classList.add('hidden');
    $('sv-img').classList.remove('hidden');
    $('sv-caption').classList.remove('hidden');

    let best = state.svPhotos[0];
    let bestD = Infinity;
    for (const ph of state.svPhotos) {
      const d = Math.abs(ph.km - curKm);
      if (d < bestD) { bestD = d; best = ph; }
    }
    if ($('sv-img').src !== best.showUrl) {
      $('sv-img').src = best.showUrl;
    }
    $('sv-caption').textContent = `${best.km.toFixed(1)} km • ${best.shotDate || 'KartaView'}`;
  }

  function drawCar(x, y, ang) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    // Start & End simple crisp labels
    const sPt = map.project([state.start.lng, state.start.lat]);
    const ePt = map.project([state.end.lng, state.end.lat]);
    drawTag(sPt.x, sPt.y - 18, state.start.name, '#22c55e');
    drawTag(ePt.x, ePt.y - 18, state.end.name, '#ef4444');

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.roundRect(-12, -23, 24, 46, 7); ctx.fill();
    // White SUV body
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(-10.5, -22, 21, 44, 6); ctx.fill(); ctx.stroke();
    // Windshield
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.roundRect(-7.5, -10, 15, 22, 3); ctx.fill();
    // Roof
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath(); ctx.roundRect(-6.5, -3, 13, 11, 2); ctx.fill();
    // Headlights
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-8, -21.5, 4.5, 2.2);
    ctx.fillRect(3.5, -21.5, 4.5, 2.2);
    ctx.restore();
  }

  function drawTag(x, y, text, color) {
    if (!text) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (x < -40 || x > w + 40 || y < -20 || y > h + 20) return;
    ctx.save();
    ctx.font = '700 12px "Noto Sans Devanagari", "Inter", sans-serif';
    const bw = ctx.measureText(text).width + 16;
    const bx = Math.max(8, Math.min(w - bw - 8, x - bw / 2));
    const by = Math.max(8, Math.min(h - 32, y - 12));
    ctx.fillStyle = 'rgba(9,13,22,0.88)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(bx, by, bw, 24, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + bw / 2, by + 12.5);
    ctx.restore();
  }

  function renderAt(p) {
    const tbl = state.routeTable;
    if (!tbl) return;
    const km = p * tbl.totalKm;
    const s = sampleAt(tbl, km);
    const ahead = sampleAt(tbl, Math.min(tbl.totalKm, km + 0.04));
    smoothBearing = lerpAngle(smoothBearing, s.bearing, 0.12);

    map.jumpTo({
      center: [s.lng, s.lat],
      zoom: state.zoom,
      pitch: state.tilt,
      bearing: smoothBearing
    });

    if (map.getSource('route-done')) {
      map.getSource('route-done').setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: sliceCoords(tbl, km) },
        properties: {}
      });
    }

    const pt1 = map.project([s.lng, s.lat]);
    const pt2 = map.project([ahead.lng, ahead.lat]);
    const rawAng = Math.hypot(pt2.x - pt1.x, pt2.y - pt1.y) > 0.001 ? Math.atan2(pt2.y - pt1.y, pt2.x - pt1.x) + Math.PI / 2 : 0;
    let diff = rawAng - smoothAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    smoothAngle += diff * 0.35;

    drawCar(pt1.x, pt1.y, smoothAngle);
    updateStreetCard(km);
    $('scrubber').value = Math.round(p * 1000);
    $('prog-text').textContent = `${Math.round(p * 100)}%`;
  }

  function loop(ts) {
    if (!playing) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    progress = Math.min(1, progress + dt / state.durationSec);
    renderAt(progress);
    if (progress >= 1) {
      playing = false;
      $('btn-play').textContent = '▶ Play';
      return;
    }
    rafId = requestAnimationFrame(loop);
  }

  async function buildAndPlay() {
    $('btn-build').disabled = true;
    $('btn-build').textContent = '⏳ Route बन रहा है...';
    state.start.name = $('start-name').value.trim() || 'Start';
    state.end.name = $('end-name').value.trim() || 'End';

    const sGeo = await geocodeIfNeeded($('start-input').value);
    const eGeo = await geocodeIfNeeded($('end-input').value);
    if (sGeo) { state.start.lat = sGeo.lat; state.start.lng = sGeo.lng; startMarker.setLngLat([sGeo.lng, sGeo.lat]); }
    if (eGeo) { state.end.lat = eGeo.lat; state.end.lng = eGeo.lng; endMarker.setLngLat([eGeo.lng, eGeo.lat]); }

    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${state.start.lng},${state.start.lat};${state.end.lng},${state.end.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url);
      const data = await res.json();
      if (!data.routes?.length) throw new Error('No route');
      const coords = data.routes[0].geometry.coordinates;
      state.routeTable = buildTable(coords);
      $('dist-text').textContent = `दूरी: ${state.routeTable.totalKm.toFixed(1)} km`;
      addRouteLayers();
      progress = 0;
      smoothBearing = state.routeTable.bearings[0] || 0;
      lastTs = null;
      playing = true;
      $('btn-play').disabled = false;
      $('btn-replay').disabled = false;
      $('scrubber').disabled = false;
      $('btn-play').textContent = '❚❚ Pause';
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(loop);
      scanStreetView(state.routeTable);
    } catch {
      toast('रास्ता नहीं मिला — Start/End लोकेशन चेक करें।');
    } finally {
      $('btn-build').disabled = false;
      $('btn-build').textContent = '🚗 Route बनाएँ & Play करें';
    }
  }

  // Wire controls
  $('btn-pick-start').addEventListener('click', () => {
    state.pickTarget = 'start';
    $('btn-pick-start').classList.add('active');
    $('btn-pick-end').classList.remove('active');
    toast('मैप पर क्लिक करके Start चुनें');
  });
  $('btn-pick-end').addEventListener('click', () => {
    state.pickTarget = 'end';
    $('btn-pick-end').classList.add('active');
    $('btn-pick-start').classList.remove('active');
    toast('मैप पर क्लिक करके Final Location चुनें');
  });
  $('mode-satellite').addEventListener('click', () => {
    state.viewMode = 'satellite';
    $('mode-satellite').classList.add('active');
    $('mode-street').classList.remove('active');
    $('sv-status').textContent = 'Satellite व्यू चालू है — Car सीधे सड़क पर चलेगी।';
    updateStreetCard(state.routeTable ? progress * state.routeTable.totalKm : 0);
  });
  $('mode-street').addEventListener('click', () => {
    state.viewMode = 'street';
    $('mode-street').classList.add('active');
    $('mode-satellite').classList.remove('active');
    if (state.svPhotos.length) {
      $('sv-status').textContent = `✓ ${state.svPhotos.length} Street View फोटो तैयार हैं।`;
    } else {
      $('sv-status').textContent = 'इस रास्ते पर KartaView Street View उपलब्ध नहीं है।';
    }
    updateStreetCard(state.routeTable ? progress * state.routeTable.totalKm : 0);
  });
  $('opt-zoom').addEventListener('input', (e) => {
    state.zoom = Number(e.target.value);
    $('val-zoom').textContent = state.zoom.toFixed(1);
    if (state.routeTable && !playing) renderAt(progress);
  });
  $('opt-tilt').addEventListener('input', (e) => {
    state.tilt = Number(e.target.value);
    $('val-tilt').textContent = `${state.tilt}°`;
    if (state.routeTable && !playing) renderAt(progress);
  });
  $('opt-duration').addEventListener('input', (e) => {
    state.durationSec = Number(e.target.value);
    $('val-duration').textContent = `${state.durationSec}s`;
  });
  $('btn-build').addEventListener('click', buildAndPlay);
  $('btn-play').addEventListener('click', () => {
    if (!state.routeTable) return;
    if (progress >= 1) progress = 0;
    playing = !playing;
    lastTs = null;
    $('btn-play').textContent = playing ? '❚❚ Pause' : '▶ Play';
    if (playing) rafId = requestAnimationFrame(loop);
  });
  $('btn-replay').addEventListener('click', () => {
    if (!state.routeTable) return;
    progress = 0; lastTs = null; playing = true;
    $('btn-play').textContent = '❚❚ Pause';
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  });
  $('scrubber').addEventListener('input', (e) => {
    if (!state.routeTable) return;
    progress = Number(e.target.value) / 1000;
    renderAt(progress);
  });

  initMap();
})();
