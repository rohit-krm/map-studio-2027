(function () {
  const $ = (id) => document.getElementById(id);

  const state = {
    start: { lat: 25.74944, lng: 82.68494, name: 'जौनपुर शाही पुल' },
    end: { lat: 25.96654, lng: 82.65333, name: 'गुजर ताल, जौनपुर' },
    pickTarget: 'start',
    orientation: 'vertical', // 'vertical' | 'horizontal'
    dynamicZoom: true,
    zoom: 14.2,
    tilt: 48,
    durationSec: 24,
    expStartSec: 0,
    expLengthSec: 10,
    clips: [], // { id, startKm, endKm, label, type: 'image'|'video'|null, url: null, imgEl: null, videoEl: null }
    routeTable: null
  };

  let map = null;
  let startMarker = null;
  let endMarker = null;
  let rafId = null;
  let playing = false;
  let exporting = false;
  let progress = 0;
  let lastTs = null;
  let smoothAngle = 0;
  let smoothBearing = 0;
  let smoothZoom = state.zoom;

  const canvas = $('car-canvas');
  const ctx = canvas.getContext('2d');
  const frame = $('video-frame');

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

  function angleDiff(a, b) {
    return Math.abs(((b - a + 540) % 360) - 180);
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
      i < coords.length - 1 ? bearingDeg(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]) : 0
    );
    bearings[coords.length - 1] = bearings[coords.length - 2] || 0;

    // Detect curves for smooth automatic Dynamic Zoom-In
    const totalKm = Math.max(0.05, cumKm[cumKm.length - 1]);
    const turns = [];
    const step = Math.max(1, Math.floor(coords.length / 180));
    for (let i = step; i < coords.length - step; i += step) {
      const b1 = bearingDeg(coords[i - step][0], coords[i - step][1], coords[i][0], coords[i][1]);
      const b2 = bearingDeg(coords[i][0], coords[i][1], coords[i + step][0], coords[i + step][1]);
      const diff = angleDiff(b1, b2);
      if (diff >= 30) turns.push({ km: cumKm[i], sev: Math.min(1, (diff - 30) / 55) });
    }
    return { coords, cumKm, bearings, totalKm, turns };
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
      if (Array.isArray(d) && d.length) return { lat: parseFloat(d[0].lat), lng: parseFloat(d[0].lon) };
    } catch {}
    return null;
  }

  function updateExportButtonLabel() {
    const s = Math.max(0, Math.min(state.durationSec - 1, Number($('exp-start').value) || 0));
    const len = Math.max(2, Math.min(state.durationSec - s, Number($('exp-length').value) || 10));
    state.expStartSec = s;
    state.expLengthSec = len;
    $('btn-export').textContent = `⬇ Export MP4 (${s}s → ${s + len}s)`;
  }

  function resizeOverlay() {
    if (exporting) return;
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
      .setLngLat([state.start.lng, state.start.lat]).addTo(map);
    endMarker = new maplibregl.Marker({ color: '#ef4444', draggable: true })
      .setLngLat([state.end.lng, state.end.lat]).addTo(map);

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
      if (playing || exporting) return;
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

    map.on('load', resizeOverlay);
    window.addEventListener('resize', () => { if (!exporting) { map.resize(); resizeOverlay(); } });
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

  function renderClipsList() {
    const list = $('clips-list');
    list.innerHTML = '';
    const maxKm = state.routeTable ? state.routeTable.totalKm : 30;
    state.clips.forEach((clip, idx) => {
      const div = document.createElement('div');
      div.className = 'clip-item';
      div.innerHTML = `
        <div class="clip-head">
          <span>🎬 ${clip.label || 'Road Clip'}</span>
          <button class="btn-x">✕</button>
        </div>
        <div class="clip-range">
          <input type="number" class="c-start" step="0.5" min="0" max="${maxKm.toFixed(1)}" value="${clip.startKm}" title="Start km" />
          <input type="number" class="c-end" step="0.5" min="0.5" max="${maxKm.toFixed(1)}" value="${clip.endKm}" title="End km" />
          <span class="hint">km</span>
        </div>
        <div class="row-between">
          <label class="btn-chip" style="cursor:pointer;">
            📎 ${clip.url ? 'फाइल बदलें' : 'फोटो / MP4 चुनें'}
            <input type="file" accept="image/*,video/*" class="c-file hidden" />
          </label>
          <span class="hint">${clip.url ? '✓ वीडियो में जुड़ेगा' : 'खाली'}</span>
        </div>
      `;
      div.querySelector('.btn-x').addEventListener('click', () => {
        if (clip.url) URL.revokeObjectURL(clip.url);
        state.clips.splice(idx, 1);
        renderClipsList();
      });
      div.querySelector('.c-start').addEventListener('input', (e) => {
        clip.startKm = Math.max(0, Math.min(clip.endKm - 0.2, parseFloat(e.target.value) || 0));
      });
      div.querySelector('.c-end').addEventListener('input', (e) => {
        clip.endKm = Math.min(maxKm, Math.max(clip.startKm + 0.2, parseFloat(e.target.value) || 0.5));
      });
      div.querySelector('.c-file').addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (clip.url) URL.revokeObjectURL(clip.url);
        clip.url = URL.createObjectURL(file);
        clip.label = file.name.slice(0, 20);
        if (file.type.startsWith('video/')) {
          clip.type = 'video';
          const v = document.createElement('video');
          v.src = clip.url;
          v.muted = true;
          v.playsInline = true;
          v.preload = 'auto';
          clip.videoEl = v;
          clip.imgEl = null;
        } else {
          clip.type = 'image';
          const im = new Image();
          im.src = clip.url;
          clip.imgEl = im;
          clip.videoEl = null;
        }
        renderClipsList();
        toast('✓ क्लिप सीधे वीडियो में रेंडर होगी!');
      });
      list.appendChild(div);
    });
  }

  function getDynamicZoom(km, activeClip) {
    let target = state.zoom;
    if (!state.dynamicZoom || !state.routeTable) return target;
    if (activeClip) {
      target = Math.min(17.0, state.zoom + 1.6);
    } else {
      for (const t of state.routeTable.turns) {
        const d = Math.abs(km - t.km);
        if (d < 0.7) {
          const prox = 1 - d / 0.7;
          const bell = 0.5 - 0.5 * Math.cos(prox * Math.PI);
          target = Math.max(target, Math.min(16.8, state.zoom + bell * (1.2 + 0.6 * t.sev)));
        }
      }
    }
    return target;
  }

  function drawOverlayOn(c, w, h, carX, carY, ang, curKm, totalKm, activeClip, clipFrac, includeAttribution) {
    c.clearRect(0, 0, w, h);

    // Start & End labels
    const sPt = map.project([state.start.lng, state.start.lat]);
    const ePt = map.project([state.end.lng, state.end.lat]);
    drawTag(c, w, h, sPt.x, sPt.y - 18, state.start.name, '#22c55e');
    drawTag(c, w, h, ePt.x, ePt.y - 18, state.end.name, '#ef4444');

    // Car
    c.save();
    c.translate(carX, carY);
    c.rotate(ang);
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.beginPath(); c.roundRect(-12, -23, 24, 46, 7); c.fill();
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#334155';
    c.lineWidth = 1.4;
    c.beginPath(); c.roundRect(-10.5, -22, 21, 44, 6); c.fill(); c.stroke();
    c.fillStyle = '#0f172a';
    c.beginPath(); c.roundRect(-7.5, -10, 15, 22, 3); c.fill();
    c.fillStyle = '#f1f5f9';
    c.beginPath(); c.roundRect(-6.5, -3, 13, 11, 2); c.fill();
    c.fillStyle = '#fef08a';
    c.fillRect(-8, -21.5, 4.5, 2.2);
    c.fillRect(3.5, -21.5, 4.5, 2.2);
    c.restore();

    // In-Video Road Clip / Photo Cinema Card (renders directly inside MP4!)
    if (activeClip && (activeClip.videoEl || activeClip.imgEl)) {
      const el = activeClip.videoEl || activeClip.imgEl;
      const iw = el.videoWidth || el.naturalWidth || el.width;
      const ih = el.videoHeight || el.naturalHeight || el.height;
      if (iw && ih) {
        const alpha = Math.max(0, Math.min(1, clipFrac * 6, (1 - clipFrac) * 6));
        const cw = Math.min(w * 0.88, 520);
        const ch = Math.min(h * 0.44, cw * 0.62);
        const cx = (w - cw) / 2;
        const cy = (h - ch) * 0.38;

        c.save();
        c.globalAlpha = alpha;
        c.shadowColor = 'rgba(0,0,0,0.65)';
        c.shadowBlur = 18;
        c.fillStyle = '#090d16';
        c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.fill();
        c.shadowBlur = 0;

        c.save();
        c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.clip();
        const zoomPush = activeClip.type === 'image' ? (1.0 + clipFrac * 0.08) : 1.0;
        const sc = Math.max(cw / iw, ch / ih) * zoomPush;
        const dw = iw * sc, dh = ih * sc;
        c.drawImage(el, cx + (cw - dw) / 2, cy + (ch - dh) / 2, dw, dh);
        c.restore();

        c.strokeStyle = '#f97316';
        c.lineWidth = 2.2;
        c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.stroke();

        const tag = 'ON-ROAD VIEW';
        c.font = '800 10px Inter, sans-serif';
        const tw = c.measureText(tag).width + 14;
        c.fillStyle = 'rgba(234,88,12,0.92)';
        c.beginPath(); c.roundRect(cx + 8, cy + 8, tw, 18, 99); c.fill();
        c.fillStyle = '#fff';
        c.textAlign = 'left';
        c.textBaseline = 'middle';
        c.fillText(tag, cx + 15, cy + 17);
        c.restore();
      }
    }

    // Distance pill
    c.save();
    const distTxt = `${curKm.toFixed(1)} / ${totalKm.toFixed(1)} km`;
    c.font = '800 12px Inter, sans-serif';
    const dw = c.measureText(distTxt).width + 20;
    c.fillStyle = 'rgba(8,13,22,0.78)';
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 1;
    c.beginPath(); c.roundRect(w - dw - 12, 12, dw, 28, 8); c.fill(); c.stroke();
    c.fillStyle = '#4ade80';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(distTxt, w - dw / 2 - 12, 26);
    c.restore();

    if (includeAttribution) {
      c.save();
      const attr = 'Imagery © Esri, Maxar, Earthstar Geographics';
      c.font = '600 9.5px Inter, sans-serif';
      const aw = c.measureText(attr).width + 12;
      c.fillStyle = 'rgba(8,13,22,0.68)';
      c.beginPath(); c.roundRect(w - aw - 8, h - 22, aw, 16, 4); c.fill();
      c.fillStyle = 'rgba(248,250,252,0.88)';
      c.textAlign = 'right';
      c.textBaseline = 'middle';
      c.fillText(attr, w - 14, h - 14);
      c.restore();
    }
  }

  function drawTag(c, w, h, x, y, text, color) {
    if (!text || x < -40 || x > w + 40 || y < -20 || y > h + 20) return;
    c.save();
    c.font = '700 12px "Noto Sans Devanagari", "Inter", sans-serif';
    const bw = c.measureText(text).width + 16;
    const bx = Math.max(8, Math.min(w - bw - 8, x - bw / 2));
    const by = Math.max(8, Math.min(h - 32, y - 12));
    c.fillStyle = 'rgba(9,13,22,0.88)';
    c.strokeStyle = color;
    c.lineWidth = 1.5;
    c.beginPath(); c.roundRect(bx, by, bw, 24, 7); c.fill(); c.stroke();
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, bx + bw / 2, by + 12.5);
    c.restore();
  }

  function findActiveClip(km) {
    for (const cl of state.clips) {
      if (cl.url && km >= cl.startKm && km <= cl.endKm) {
        const frac = (km - cl.startKm) / Math.max(0.05, cl.endKm - cl.startKm);
        return { clip: cl, frac: Math.max(0, Math.min(1, frac)) };
      }
    }
    return { clip: null, frac: 0 };
  }

  function renderAt(p, instant = false) {
    const tbl = state.routeTable;
    if (!tbl) return;
    const km = p * tbl.totalKm;
    const s = sampleAt(tbl, km);
    const ahead = sampleAt(tbl, Math.min(tbl.totalKm, km + 0.04));
    const { clip: activeClip, frac: clipFrac } = findActiveClip(km);

    const targetZoom = getDynamicZoom(km, activeClip);
    smoothZoom = instant ? targetZoom : smoothZoom + (targetZoom - smoothZoom) * 0.09;
    smoothBearing = instant ? s.bearing : lerpAngle(smoothBearing, s.bearing, 0.14);

    map.jumpTo({
      center: [s.lng, s.lat],
      zoom: smoothZoom,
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

    if (activeClip?.videoEl && !exporting && playing) {
      const targetT = clipFrac * (activeClip.videoEl.duration || 1);
      if (Math.abs(activeClip.videoEl.currentTime - targetT) > 0.3) activeClip.videoEl.currentTime = targetT;
      activeClip.videoEl.play().catch(() => {});
    } else if (!exporting) {
      state.clips.forEach((c) => { if (c.videoEl && !c.videoEl.paused) c.videoEl.pause(); });
    }

    const pt1 = map.project([s.lng, s.lat]);
    const pt2 = map.project([ahead.lng, ahead.lat]);
    const rawAng = Math.hypot(pt2.x - pt1.x, pt2.y - pt1.y) > 0.001 ? Math.atan2(pt2.y - pt1.y, pt2.x - pt1.x) + Math.PI / 2 : 0;
    if (instant) {
      smoothAngle = rawAng;
    } else {
      let diff = rawAng - smoothAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      smoothAngle += diff * 0.35;
    }

    drawOverlayOn(ctx, $('map').clientWidth, $('map').clientHeight, pt1.x, pt1.y, smoothAngle, km, tbl.totalKm, activeClip, clipFrac, exporting);

    $('scrubber').value = Math.round(p * 1000);
    $('prog-text').textContent = `${(p * state.durationSec).toFixed(1)}s / ${state.durationSec.toFixed(1)}s`;
    return { activeClip, clipFrac };
  }

  function loop(ts) {
    if (!playing || exporting) return;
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
      state.routeTable = buildTable(data.routes[0].geometry.coordinates);
      $('dist-text').textContent = `दूरी: ${state.routeTable.totalKm.toFixed(1)} km`;
      addRouteLayers();
      progress = 0;
      smoothZoom = state.zoom;
      smoothBearing = state.routeTable.bearings[0] || 0;
      lastTs = null;
      playing = true;
      $('btn-play').disabled = false;
      $('btn-replay').disabled = false;
      $('scrubber').disabled = false;
      $('btn-export').disabled = false;
      $('btn-play').textContent = '❚❚ Pause';
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(loop);
      toast('✓ Route तैयार है — Dynamic Zoom & In-Video Clip चालू!');
    } catch {
      toast('रास्ता नहीं मिला — Start/End लोकेशन चेक करें।');
    } finally {
      $('btn-build').disabled = false;
      $('btn-build').textContent = '🚗 Route बनाएँ & Play करें';
    }
  }

  function waitTiles(maxMs = 150) {
    map.triggerRepaint();
    if (map.loaded() && map.areTilesLoaded()) return new Promise((r) => requestAnimationFrame(r));
    return new Promise((resolve) => {
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      const onRender = () => { if (map.areTilesLoaded()) { map.off('render', onRender); fin(); } };
      map.on('render', onRender);
      setTimeout(() => { map.off('render', onRender); fin(); }, maxMs);
    });
  }

  async function seekVideo(videoEl, t) {
    if (!videoEl || videoEl.readyState < 1 || !Number.isFinite(videoEl.duration)) return;
    const clamped = Math.max(0, Math.min(videoEl.duration - 0.05, t));
    if (Math.abs(videoEl.currentTime - clamped) < 0.03) return;
    await new Promise((res) => {
      const done = () => res();
      videoEl.addEventListener('seeked', done, { once: true });
      videoEl.currentTime = clamped;
      setTimeout(done, 160);
    });
  }

  async function exportPartialMp4() {
    if (!state.routeTable || exporting) return;
    updateExportButtonLabel();
    const startSec = state.expStartSec;
    const lenSec = state.expLengthSec;
    const fps = 30;
    const totalFrames = Math.ceil(lenSec * fps);
    const isHoriz = state.orientation === 'horizontal';
    const dpr = 2;
    const outW = isHoriz ? 1280 : 720;
    const outH = isHoriz ? 720 : 1280;
    const cssW = outW / dpr;
    const cssH = outH / dpr;

    exporting = true;
    playing = false;
    cancelAnimationFrame(rafId);
    $('btn-export').disabled = true;
    $('rec-badge').classList.remove('hidden');
    $('rec-text').textContent = 'Exporting 0%';
    $('exp-status').textContent = `${startSec}s से ${startSec + lenSec}s तक एक्सपोर्ट हो रहा है...`;

    const origFrameStyle = frame.getAttribute('style') || '';
    frame.style.width = `${cssW}px`;
    frame.style.height = `${cssH}px`;
    frame.style.maxWidth = 'none';
    frame.style.maxHeight = 'none';
    map.setPixelRatio(dpr);
    map.resize();
    canvas.width = outW;
    canvas.height = outH;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const comp = document.createElement('canvas');
    comp.width = outW;
    comp.height = outH;
    const compCtx = comp.getContext('2d', { alpha: false });
    const mapCanvas = map.getCanvas();
    const fileBase = `mapstudio-${state.orientation}-${startSec}s-to-${startSec + lenSec}s`;

    try {
      let doneMp4 = false;
      if (typeof VideoEncoder !== 'undefined' && typeof Mp4Muxer !== 'undefined') {
        const muxer = new Mp4Muxer.Muxer({
          target: new Mp4Muxer.ArrayBufferTarget(),
          video: { codec: 'avc', width: outW, height: outH },
          fastStart: 'in-memory'
        });
        let failed = false;
        const encoder = new VideoEncoder({
          output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
          error: () => { failed = true; }
        });
        encoder.configure({ codec: 'avc1.420028', width: outW, height: outH, bitrate: 6_000_000, framerate: fps });

        const frameUs = Math.round(1_000_000 / fps);
        for (let i = 0; i <= totalFrames && !failed; i++) {
          const curSec = startSec + i / fps;
          const p = Math.min(1, curSec / state.durationSec);
          const info = renderAt(p, i === 0);
          if (info?.activeClip?.videoEl) {
            await seekVideo(info.activeClip.videoEl, info.clipFrac * (info.activeClip.videoEl.duration || 1));
            renderAt(p, true);
          }
          await waitTiles(140);
          compCtx.fillStyle = '#070b14';
          compCtx.fillRect(0, 0, outW, outH);
          compCtx.drawImage(mapCanvas, 0, 0, outW, outH);
          compCtx.drawImage(canvas, 0, 0, outW, outH);

          const vf = new VideoFrame(comp, { timestamp: i * frameUs, duration: frameUs });
          encoder.encode(vf, { keyFrame: i % fps === 0 });
          vf.close();
          $('rec-text').textContent = `Exporting ${Math.round((i / totalFrames) * 100)}%`;
        }
        if (!failed) {
          await encoder.flush();
          encoder.close();
          muxer.finalize();
          downloadBlob(new Blob([muxer.target.buffer], { type: 'video/mp4' }), `${fileBase}.mp4`);
          doneMp4 = true;
        }
      }

      if (!doneMp4) {
        const mime = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const rec = new MediaRecorder(comp.captureStream(fps), { mimeType: mime, videoBitsPerSecond: 6_000_000 });
        const parts = [];
        rec.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
        rec.start(100);
        for (let i = 0; i <= totalFrames; i++) {
          const p = Math.min(1, (startSec + i / fps) / state.durationSec);
          renderAt(p, i === 0);
          await waitTiles(140);
          compCtx.drawImage(mapCanvas, 0, 0, outW, outH);
          compCtx.drawImage(canvas, 0, 0, outW, outH);
          $('rec-text').textContent = `Recording ${Math.round((i / totalFrames) * 100)}%`;
        }
        await new Promise((res) => {
          rec.onstop = () => { downloadBlob(new Blob(parts, { type: mime }), `${fileBase}.${ext}`); res(); };
          rec.stop();
        });
      }

      $('exp-status').textContent = `✓ Export पूरा (${startSec}s → ${startSec + lenSec}s)!`;
      toast('✓ वीडियो डाउनलोड हो गया!');
    } catch {
      $('exp-status').textContent = 'Export में दिक्कत आई — Chrome में दोबारा कोशिश करें।';
    } finally {
      exporting = false;
      frame.setAttribute('style', origFrameStyle);
      map.setPixelRatio(window.devicePixelRatio || 1);
      map.resize();
      resizeOverlay();
      $('btn-export').disabled = false;
      $('rec-badge').classList.add('hidden');
      renderAt(progress, true);
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Wire UI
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
    toast('मैप पर क्लिक करके End चुनें');
  });

  $('ori-vertical').addEventListener('click', () => {
    state.orientation = 'vertical';
    $('ori-vertical').classList.add('active');
    $('ori-horizontal').classList.remove('active');
    frame.className = 'video-frame vertical';
    setTimeout(() => { map.resize(); resizeOverlay(); if (state.routeTable) renderAt(progress, true); }, 60);
  });
  $('ori-horizontal').addEventListener('click', () => {
    state.orientation = 'horizontal';
    $('ori-horizontal').classList.add('active');
    $('ori-vertical').classList.remove('active');
    frame.className = 'video-frame horizontal';
    setTimeout(() => { map.resize(); resizeOverlay(); if (state.routeTable) renderAt(progress, true); }, 60);
  });

  $('opt-dyn-zoom').addEventListener('change', (e) => { state.dynamicZoom = e.target.checked; });
  $('opt-zoom').addEventListener('input', (e) => {
    state.zoom = Number(e.target.value);
    $('val-zoom').textContent = state.zoom.toFixed(1);
    if (state.routeTable && !playing) renderAt(progress, true);
  });
  $('opt-tilt').addEventListener('input', (e) => {
    state.tilt = Number(e.target.value);
    $('val-tilt').textContent = `${state.tilt}°`;
    if (state.routeTable && !playing) renderAt(progress, true);
  });
  $('opt-duration').addEventListener('input', (e) => {
    state.durationSec = Number(e.target.value);
    $('val-duration').textContent = `${state.durationSec}s`;
    updateExportButtonLabel();
  });

  $('btn-add-clip').addEventListener('click', () => {
    const total = state.routeTable ? state.routeTable.totalKm : 27;
    const sKm = Number(Math.max(0, total * 0.2).toFixed(1));
    const eKm = Number(Math.min(total, sKm + 3).toFixed(1));
    state.clips.push({ id: `c_${Date.now()}`, startKm: sKm, endKm: eKm, label: 'Road Clip', type: null, url: null, imgEl: null, videoEl: null });
    renderClipsList();
  });

  $('exp-start').addEventListener('input', updateExportButtonLabel);
  $('exp-length').addEventListener('input', updateExportButtonLabel);
  $('btn-export').addEventListener('click', exportPartialMp4);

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
    renderAt(progress, true);
  });

  updateExportButtonLabel();
  initMap();
})();
