(function () {
  const $ = (id) => document.getElementById(id);

  const state = {
    start: { lat: 25.74944, lng: 82.68494, name: 'जौनपुर शाही पुल' },
    end: { lat: 25.96654, lng: 82.65333, name: 'गुजर ताल, जौनपुर' },
    pickTarget: 'start',
    orientation: 'vertical',
    cameraMode: 'follow',      // 'follow' | 'north'
    showCompass: true,         // active ONLY when cameraMode === 'north'
    boardStyle: 'green',       // 'green' | 'yellow' | 'pill'
    dynamicZoom: true,
    zoom: 14.2,
    tilt: 50,                  // 0 - 70°
    durationSec: 24,
    endHoldSec: 0,             // smooth zoom hold at destination
    includeAudio: true,
    expStartSec: 0,
    expLengthSec: 10,
    stops: [],                 // { id, name, km }
    clips: [],                 // { id, startKm, endKm, label, position, sizePct, pipCorner, type, url, mediaDurSec, imgEl, videoEl }
    routeTable: null
  };

  let map = null;
  let startMarker = null;
  let endMarker = null;
  let rafId = null;
  let playing = false;
  let exporting = false;
  let abortExport = false;
  let elapsedSec = 0;
  let lastTs = null;
  let smoothAngle = 0;
  let smoothBearing = 0;
  let smoothZoom = state.zoom;

  const canvas = $('car-canvas');
  const ctx = canvas.getContext('2d');
  const frame = $('video-frame');

  function getTotalTimelineSec() {
    return state.durationSec + state.endHoldSec;
  }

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

  function angleDiff(a, b) { return Math.abs(((b - a + 540) % 360) - 180); }
  function lerpAngle(a, b, t) { return (a + (((b - a + 540) % 360) - 180) * t + 360) % 360; }

  function buildTable(coords) {
    const cumKm = [0];
    for (let i = 1; i < coords.length; i++) {
      cumKm.push(cumKm[i - 1] + haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
    }
    const bearings = coords.map((_, i) =>
      i < coords.length - 1 ? bearingDeg(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]) : 0
    );
    bearings[coords.length - 1] = bearings[coords.length - 2] || 0;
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
    const total = getTotalTimelineSec();
    const s = Math.max(0, Math.min(total - 1, Number($('exp-start').value) || 0));
    const len = Math.max(2, Math.min(total - s, Number($('exp-length').value) || 10));
    state.expStartSec = s;
    state.expLengthSec = len;
    $('btn-export').textContent = `⬇ Export MP4 (${s}s → ${Math.round((s + len) * 10) / 10}s)`;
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
      maxPitch: 70,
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

  function renderStopsList() {
    const list = $('stops-list');
    list.innerHTML = '';
    const maxKm = state.routeTable ? state.routeTable.totalKm : 30;
    state.stops.forEach((st, idx) => {
      const div = document.createElement('div');
      div.className = 'stop-item';
      div.innerHTML = `
        <div class="stop-head">
          <span>🚩 Stop #${idx + 1}</span>
          <button class="btn-x">✕</button>
        </div>
        <div class="grid-2">
          <input type="text" class="st-name" value="${st.name}" placeholder="स्टॉप नाम..." />
          <input type="number" class="st-km" step="0.5" min="0.2" max="${maxKm.toFixed(1)}" value="${st.km}" title="KM" />
        </div>
      `;
      div.querySelector('.btn-x').addEventListener('click', () => {
        state.stops.splice(idx, 1);
        renderStopsList();
      });
      div.querySelector('.st-name').addEventListener('input', (e) => { st.name = e.target.value; });
      div.querySelector('.st-km').addEventListener('input', (e) => {
        st.km = Math.max(0.1, Math.min(maxKm, parseFloat(e.target.value) || 0.5));
      });
      list.appendChild(div);
    });
  }

  function getClipTimingSuggestion(clip) {
    const totalKm = state.routeTable ? state.routeTable.totalKm : 27;
    const rangeKm = Math.max(0.1, clip.endKm - clip.startKm);
    const slotSec = (rangeKm / totalKm) * state.durationSec;
    if (clip.type === 'video' && clip.mediaDurSec > 0) {
      if (clip.mediaDurSec > slotSec) {
        const leftover = (clip.mediaDurSec - slotSec).toFixed(1);
        return `1.0x स्पीड पर ${slotSec.toFixed(1)}s चलेगा (${leftover}s कट होगा)`;
      }
      return `1.0x स्पीड पर पूरा ${clip.mediaDurSec.toFixed(1)}s चलेगा (स्लॉट ${slotSec.toFixed(1)}s)`;
    }
    return `टाइमलाइन स्लॉट: ${slotSec.toFixed(1)}s (${clip.startKm.toFixed(1)}–${clip.endKm.toFixed(1)} km)`;
  }

  function renderClipsList() {
    const list = $('clips-list');
    list.innerHTML = '';
    const maxKm = state.routeTable ? state.routeTable.totalKm : 30;
    state.clips.forEach((clip, idx) => {
      const leftPct = Math.max(0, Math.min(100, (clip.startKm / maxKm) * 100));
      const widthPct = Math.max(2, Math.min(100 - leftPct, ((clip.endKm - clip.startKm) / maxKm) * 100));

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
        <div class="timeline-bar"><div class="timeline-fill" style="left:${leftPct}%; width:${widthPct}%;"></div></div>
        <div class="clip-suggestion">${getClipTimingSuggestion(clip)}</div>
        <div class="grid-2">
          <select class="c-pos" title="Screen Position">
            <option value="center" ${clip.position === 'center' ? 'selected' : ''}>Center</option>
            <option value="top" ${clip.position === 'top' ? 'selected' : ''}>Top</option>
            <option value="bottom" ${clip.position === 'bottom' ? 'selected' : ''}>Bottom</option>
            <option value="top_left" ${clip.position === 'top_left' ? 'selected' : ''}>Top-Left</option>
            <option value="top_right" ${clip.position === 'top_right' ? 'selected' : ''}>Top-Right</option>
            <option value="bot_left" ${clip.position === 'bot_left' ? 'selected' : ''}>Bottom-Left</option>
            <option value="bot_right" ${clip.position === 'bot_right' ? 'selected' : ''}>Bottom-Right</option>
            <option value="pip_full" ${clip.position === 'pip_full' ? 'selected' : ''}>PiP Swap (Clip Full + Map Corner)</option>
          </select>
          <select class="c-pip" title="PiP Map Corner">
            <option value="br" ${clip.pipCorner === 'br' ? 'selected' : ''}>Map: Bottom-Right</option>
            <option value="bl" ${clip.pipCorner === 'bl' ? 'selected' : ''}>Map: Bottom-Left</option>
            <option value="tr" ${clip.pipCorner === 'tr' ? 'selected' : ''}>Map: Top-Right</option>
            <option value="tl" ${clip.pipCorner === 'tl' ? 'selected' : ''}>Map: Top-Left</option>
          </select>
        </div>
        <label class="slider-row" style="font-size:10.5px;">
          <span>Size: <strong>${clip.sizePct}%</strong></span>
          <input type="range" class="c-size" min="35" max="95" step="5" value="${clip.sizePct}" />
        </label>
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
        renderClipsList();
      });
      div.querySelector('.c-end').addEventListener('input', (e) => {
        clip.endKm = Math.min(maxKm, Math.max(clip.startKm + 0.2, parseFloat(e.target.value) || 0.5));
        renderClipsList();
      });
      div.querySelector('.c-pos').addEventListener('change', (e) => { clip.position = e.target.value; });
      div.querySelector('.c-pip').addEventListener('change', (e) => { clip.pipCorner = e.target.value; });
      div.querySelector('.c-size').addEventListener('input', (e) => {
        clip.sizePct = Number(e.target.value);
        div.querySelector('.slider-row strong').textContent = `${clip.sizePct}%`;
      });
      div.querySelector('.c-file').addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (clip.url) URL.revokeObjectURL(clip.url);
        clip.url = URL.createObjectURL(file);
        clip.label = file.name.slice(0, 20);
        clip.mediaDurSec = 0;
        if (file.type.startsWith('video/')) {
          clip.type = 'video';
          const v = document.createElement('video');
          v.src = clip.url;
          v.muted = false;
          v.playsInline = true;
          v.preload = 'auto';
          v.addEventListener('loadedmetadata', () => {
            clip.mediaDurSec = Number.isFinite(v.duration) ? v.duration : 0;
            renderClipsList();
          });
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
        toast('✓ क्लिप जुड़ गई — 1.0x नॉर्मल स्पीड पर ऑटो-कट होगी!');
      });
      list.appendChild(div);
    });
  }

  function getDynamicZoom(km, activeClip, isEndHold, endHoldFrac) {
    let target = state.zoom;
    if (isEndHold && state.endHoldSec > 0) {
      return Math.min(17.2, state.zoom + endHoldFrac * 1.4);
    }
    if (!state.dynamicZoom || !state.routeTable) return target;
    if (activeClip) {
      target = Math.min(17.0, state.zoom + 1.1);
    } else {
      for (const t of state.routeTable.turns) {
        const d = Math.abs(km - t.km);
        if (d < 0.7) {
          const prox = 1 - d / 0.7;
          const bell = 0.5 - 0.5 * Math.cos(prox * Math.PI);
          target = Math.max(target, Math.min(16.8, state.zoom + bell * (1.1 + 0.5 * t.sev)));
        }
      }
    }
    return target;
  }

  function drawCompass(c, w, h) {
    // STRICT RULE: Compass ONLY shows in North-Up mode (never Drone Follow)
    if (state.cameraMode !== 'north' || !state.showCompass) return;
    const pad = 16;
    c.save();
    c.font = '800 13px Inter, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.shadowColor = 'rgba(0,0,0,0.85)';
    c.shadowBlur = 6;
    c.fillStyle = 'rgba(248, 250, 252, 0.44)';
    c.fillText('N', w / 2, pad + 6);
    c.fillText('S', w / 2, h - pad - 12);
    c.fillText('W', pad + 6, h / 2);
    c.fillText('E', w - pad - 6, h / 2);
    c.restore();
  }

  // ROAD-FIXED SIGNBOARD: NO viewport edge clamping (so board NEVER shakes or floats on edges!)
  function drawStopBoardFixed(c, w, h, x, y, name, distKm, isPassed) {
    if (!name) return;
    // If off-screen, simply skip rendering instead of sliding along screen border!
    if (x < -30 || x > w + 30 || y < -10 || y > h + 40) return;

    const maxVisKm = Math.max(3.0, (state.routeTable?.totalKm || 20) * 0.25);
    if (distKm > maxVisKm) return;
    const prox = Math.max(0, 1 - distKm / maxVisKm);
    const scale = isPassed ? Math.max(0.65, 1.0 - (1 - prox) * 0.35) : (0.72 + prox * 0.44);

    c.save();
    const fs = Math.round(12 * scale);
    c.font = `800 ${fs}px "Noto Sans Devanagari", "Inter", sans-serif`;
    const bw = Math.min(w * 0.62, c.measureText(name).width + 20 * scale);
    const bh = Math.round(25 * scale);
    const poleH = Math.round(18 * scale);

    // Planted STRICTLY at projected road coordinate (x, y)
    const bx = x - bw / 2;
    const by = y - poleH - bh;

    if (state.boardStyle === 'green' || state.boardStyle === 'yellow') {
      c.strokeStyle = '#cbd5e1';
      c.lineWidth = Math.max(1.5, 2 * scale);
      c.beginPath();
      c.moveTo(bx + bw * 0.24, by + bh);
      c.lineTo(bx + bw * 0.24, y);
      c.moveTo(bx + bw * 0.76, by + bh);
      c.lineTo(bx + bw * 0.76, y);
      c.stroke();
    }

    c.fillStyle = state.boardStyle === 'green'
      ? (isPassed ? '#15803d' : '#166534')
      : state.boardStyle === 'yellow'
      ? '#facc15'
      : 'rgba(9,13,22,0.88)';
    c.strokeStyle = state.boardStyle === 'yellow' ? '#111827' : '#ffffff';
    c.lineWidth = Math.max(1.2, 1.8 * scale);
    c.beginPath(); c.roundRect(bx, by, bw, bh, 5 * scale); c.fill(); c.stroke();

    c.fillStyle = state.boardStyle === 'yellow' ? '#090d16' : '#ffffff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(name, bx + bw / 2, by + bh / 2 + 0.5, bw - 8);
    c.restore();
  }

  function getClipRect(w, h, pos, sizePct, iw, ih) {
    const pad = 16;
    const cw = Math.round(w * (sizePct / 100));
    const aspect = ih / Math.max(1, iw);
    const ch = Math.min(Math.round(h * 0.65), Math.round(cw * Math.max(0.5, Math.min(1.25, aspect))));
    let cx = (w - cw) / 2;
    let cy = (h - ch) / 2;
    if (pos === 'top') { cy = pad + 32; }
    else if (pos === 'bottom') { cy = h - ch - pad - 24; }
    else if (pos === 'top_left') { cx = pad; cy = pad + 32; }
    else if (pos === 'top_right') { cx = w - cw - pad; cy = pad + 32; }
    else if (pos === 'bot_left') { cx = pad; cy = h - ch - pad - 24; }
    else if (pos === 'bot_right') { cx = w - cw - pad; cy = h - ch - pad - 24; }
    return { cx, cy, cw, ch };
  }

  function drawOverlayOn(c, w, h, mapCanvas, carX, carY, ang, curKm, totalKm, activeClip, clipLocalSec, clipSlotSec, includeAttribution) {
    c.clearRect(0, 0, w, h);

    const hasMedia = Boolean(activeClip && (activeClip.videoEl || activeClip.imgEl));
    // Fast snappy 0.22s crossfade (smooth yet instant for short reels!)
    const fadeSec = 0.22;
    let alpha = 0;
    let videoFinished = false;

    if (hasMedia) {
      if (activeClip.type === 'video' && activeClip.mediaDurSec > 0 && clipLocalSec > activeClip.mediaDurSec) {
        videoFinished = true; // Do NOT stretch/slow-mo or hold after video ends!
      } else {
        const fadeIn = Math.min(1, clipLocalSec / fadeSec);
        const effEnd = (activeClip.type === 'video' && activeClip.mediaDurSec > 0)
          ? Math.min(clipSlotSec, activeClip.mediaDurSec)
          : clipSlotSec;
        const fadeOut = Math.min(1, Math.max(0, (effEnd - clipLocalSec) / fadeSec));
        alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
      }
    }

    const isPipSwap = Boolean(hasMedia && !videoFinished && alpha > 0.05 && activeClip.position === 'pip_full');

    if (!isPipSwap) {
      const sPt = map.project([state.start.lng, state.start.lat]);
      const ePt = map.project([state.end.lng, state.end.lat]);
      drawTagFixed(c, w, h, sPt.x, sPt.y - 18, state.start.name, '#22c55e');
      drawTagFixed(c, w, h, ePt.x, ePt.y - 18, state.end.name, '#ef4444');

      state.stops.forEach((st) => {
        if (!st.name) return;
        const sp = sampleAt(state.routeTable, st.km);
        const pt = map.project([sp.lng, sp.lat]);
        drawStopBoardFixed(c, w, h, pt.x, pt.y, st.name, Math.abs(st.km - curKm), curKm >= st.km);
      });

      drawCarSprite(c, carX, carY, ang, 1.0);
    }

    if (hasMedia && !videoFinished && alpha > 0.01) {
      const el = activeClip.videoEl || activeClip.imgEl;
      const iw = el.videoWidth || el.naturalWidth || el.width;
      const ih = el.videoHeight || el.naturalHeight || el.height;
      if (iw && ih) {
        if (isPipSwap) {
          c.save();
          c.globalAlpha = alpha;
          c.fillStyle = '#070b14';
          c.fillRect(0, 0, w, h);
          const zoomPush = activeClip.type === 'image' ? (1.0 + Math.min(1, clipLocalSec / Math.max(1, clipSlotSec)) * 0.07) : 1.0;
          const sc = Math.max(w / iw, h / ih) * zoomPush;
          const dw = iw * sc, dh = ih * sc;
          c.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);

          // Mini PiP Map in corner
          const pw = Math.round(w * 0.30);
          const ph = Math.round(h * 0.24);
          const pad = 14;
          let px = w - pw - pad, py = h - ph - pad - 20;
          if (activeClip.pipCorner === 'bl') { px = pad; py = h - ph - pad - 20; }
          else if (activeClip.pipCorner === 'tr') { px = w - pw - pad; py = pad + 38; }
          else if (activeClip.pipCorner === 'tl') { px = pad; py = pad + 38; }

          c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = 16;
          c.beginPath(); c.roundRect(px, py, pw, ph, 10); c.fillStyle = '#090d16'; c.fill();
          c.shadowBlur = 0;

          c.save();
          c.beginPath(); c.roundRect(px, py, pw, ph, 10); c.clip();
          c.drawImage(mapCanvas, px, py, pw, ph);
          drawCarSprite(c, px + pw * (carX / w), py + ph * (carY / h), ang, 0.45);
          c.restore();

          c.strokeStyle = '#00e5ff'; c.lineWidth = 2;
          c.beginPath(); c.roundRect(px, py, pw, ph, 10); c.stroke();
          c.restore();
        } else {
          const { cx, cy, cw, ch } = getClipRect(w, h, activeClip.position, activeClip.sizePct, iw, ih);
          const pop = 0.94 + alpha * 0.06;
          c.save();
          c.globalAlpha = alpha;
          c.translate(cx + cw / 2, cy + ch / 2);
          c.scale(pop, pop);
          c.translate(-(cx + cw / 2), -(cy + ch / 2));

          c.shadowColor = 'rgba(0,0,0,0.65)'; c.shadowBlur = 18;
          c.fillStyle = '#090d16';
          c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.fill();
          c.shadowBlur = 0;

          c.save();
          c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.clip();
          const zoomPush = activeClip.type === 'image' ? (1.0 + Math.min(1, clipLocalSec / Math.max(1, clipSlotSec)) * 0.07) : 1.0;
          const sc = Math.max(cw / iw, ch / ih) * zoomPush;
          const dw = iw * sc, dh = ih * sc;
          c.drawImage(el, cx + (cw - dw) / 2, cy + (ch - dh) / 2, dw, dh);
          c.restore();

          c.strokeStyle = '#f97316'; c.lineWidth = 2.2;
          c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.stroke();
          c.restore();
        }
      }
    }

    drawCompass(c, w, h);

    // Distance Pill
    c.save();
    const distTxt = `${curKm.toFixed(1)} / ${totalKm.toFixed(1)} km`;
    c.font = '800 12px Inter, sans-serif';
    const dw = c.measureText(distTxt).width + 20;
    c.fillStyle = 'rgba(8,13,22,0.78)';
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 1;
    c.beginPath(); c.roundRect(w - dw - 12, 12, dw, 28, 8); c.fill(); c.stroke();
    c.fillStyle = '#4ade80';
    c.textAlign = 'center'; c.textBaseline = 'middle';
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
      c.textAlign = 'right'; c.textBaseline = 'middle';
      c.fillText(attr, w - 14, h - 14);
      c.restore();
    }
  }

  function drawCarSprite(c, x, y, ang, scale = 1) {
    c.save();
    c.translate(x, y);
    c.rotate(ang);
    c.scale(scale, scale);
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
  }

  function drawTagFixed(c, w, h, x, y, text, color) {
    if (!text || x < -40 || x > w + 40 || y < -20 || y > h + 20) return;
    c.save();
    c.font = '700 12px "Noto Sans Devanagari", "Inter", sans-serif';
    const bw = c.measureText(text).width + 16;
    const bx = x - bw / 2;
    const by = y - 12;
    c.fillStyle = 'rgba(9,13,22,0.88)';
    c.strokeStyle = color;
    c.lineWidth = 1.5;
    c.beginPath(); c.roundRect(bx, by, bw, 24, 7); c.fill(); c.stroke();
    c.fillStyle = '#fff';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, bx + bw / 2, by + 12.5);
    c.restore();
  }

  function findActiveClip(km) {
    for (const cl of state.clips) {
      if (cl.url && km >= cl.startKm && km <= cl.endKm) {
        const rangeKm = Math.max(0.05, cl.endKm - cl.startKm);
        const totalKm = state.routeTable ? state.routeTable.totalKm : 27;
        const clipSlotSec = (rangeKm / totalKm) * state.durationSec;
        // 1.0x REAL-TIME PLAYBACK: elapsed seconds inside this km range!
        const clipLocalSec = ((km - cl.startKm) / totalKm) * state.durationSec;
        return { clip: cl, clipLocalSec, clipSlotSec };
      }
    }
    return { clip: null, clipLocalSec: 0, clipSlotSec: 0 };
  }

  function renderAtSec(sec, instant = false) {
    const tbl = state.routeTable;
    if (!tbl) return { activeClip: null, clipLocalSec: 0 };

    const isEndHold = sec > state.durationSec;
    const endHoldFrac = isEndHold && state.endHoldSec > 0
      ? Math.min(1, (sec - state.durationSec) / state.endHoldSec)
      : 0;
    const driveFrac = Math.min(1, Math.max(0, sec / state.durationSec));
    const km = driveFrac * tbl.totalKm;

    const s = sampleAt(tbl, km);
    const ahead = sampleAt(tbl, Math.min(tbl.totalKm, km + 0.04));
    const { clip: activeClip, clipLocalSec, clipSlotSec } = isEndHold
      ? { clip: null, clipLocalSec: 0, clipSlotSec: 0 }
      : findActiveClip(km);

    const targetZoom = getDynamicZoom(km, activeClip, isEndHold, endHoldFrac);
    smoothZoom = instant ? targetZoom : smoothZoom + (targetZoom - smoothZoom) * 0.09;

    const targetBearing = state.cameraMode === 'north' ? 0 : s.bearing;
    smoothBearing = instant ? targetBearing : lerpAngle(smoothBearing, targetBearing, 0.14);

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

    // Preview video sync at 1.0x speed
    if (activeClip?.videoEl && !exporting && playing) {
      if (activeClip.mediaDurSec > 0 && clipLocalSec <= activeClip.mediaDurSec) {
        if (Math.abs(activeClip.videoEl.currentTime - clipLocalSec) > 0.35) {
          activeClip.videoEl.currentTime = clipLocalSec;
        }
        activeClip.videoEl.play().catch(() => {});
      } else {
        activeClip.videoEl.pause();
      }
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

    drawOverlayOn(
      ctx,
      $('map').clientWidth,
      $('map').clientHeight,
      map.getCanvas(),
      pt1.x,
      pt1.y,
      smoothAngle,
      km,
      tbl.totalKm,
      activeClip,
      clipLocalSec,
      clipSlotSec,
      exporting
    );

    const totalSec = getTotalTimelineSec();
    $('scrubber').value = Math.round((sec / totalSec) * 1000);
    $('prog-text').textContent = `${sec.toFixed(1)}s / ${totalSec.toFixed(1)}s`;
    return { activeClip, clipLocalSec };
  }

  function loop(ts) {
    if (!playing || exporting) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    const totalSec = getTotalTimelineSec();
    elapsedSec = Math.min(totalSec, elapsedSec + dt);
    renderAtSec(elapsedSec);
    if (elapsedSec >= totalSec) {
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
      renderClipsList();
      elapsedSec = 0;
      smoothZoom = state.zoom;
      smoothBearing = state.cameraMode === 'north' ? 0 : (state.routeTable.bearings[0] || 0);
      lastTs = null;
      playing = true;
      $('btn-play').disabled = false;
      $('btn-replay').disabled = false;
      $('scrubber').disabled = false;
      $('btn-export').disabled = false;
      $('btn-play').textContent = '❚❚ Pause';
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(loop);
      toast('✓ Route तैयार है — Road-fixed Boards & 1x Auto-Cut चालू!');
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

  async function seekVideoExact(videoEl, t) {
    if (!videoEl || videoEl.readyState < 1 || !Number.isFinite(videoEl.duration)) return;
    const clamped = Math.max(0, Math.min(videoEl.duration - 0.04, t));
    if (Math.abs(videoEl.currentTime - clamped) < 0.025) return;
    await new Promise((res) => {
      const done = () => res();
      videoEl.addEventListener('seeked', done, { once: true });
      videoEl.currentTime = clamped;
      setTimeout(done, 180);
    });
  }

  // Export uses WebCodecs for video-only fast MP4, OR MediaRecorder with live audio mixing when audio is enabled + clip has video!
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
    const hasVideoClips = state.clips.some((c) => c.type === 'video' && c.videoEl);
    const useAudioRecorder = Boolean(state.includeAudio && hasVideoClips);

    exporting = true;
    abortExport = false;
    playing = false;
    cancelAnimationFrame(rafId);
    $('btn-export').disabled = true;
    $('btn-stop-export').classList.remove('hidden');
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
    const fileBase = `mapstudio-step4-${state.orientation}-${startSec}s-to-${startSec + lenSec}s`;

    try {
      let doneMp4 = false;

      if (!useAudioRecorder && typeof VideoEncoder !== 'undefined' && typeof Mp4Muxer !== 'undefined') {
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
        encoder.configure({ codec: 'avc1.420028', width: outW, height: outH, bitrate: 6_500_000, framerate: fps });

        const frameUs = Math.round(1_000_000 / fps);
        for (let i = 0; i <= totalFrames && !failed && !abortExport; i++) {
          const curSec = startSec + i / fps;
          // Pre-seek any active video BEFORE drawing so ZERO blinking/black frames!
          const driveFrac = Math.min(1, curSec / state.durationSec);
          const preKm = driveFrac * state.routeTable.totalKm;
          const preInfo = curSec <= state.durationSec ? findActiveClip(preKm) : { clip: null, clipLocalSec: 0 };
          if (preInfo?.clip?.videoEl && preInfo.clipLocalSec <= (preInfo.clip.mediaDurSec || 999)) {
            await seekVideoExact(preInfo.clip.videoEl, preInfo.clipLocalSec);
          }

          renderAtSec(curSec, true);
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

        if (!failed && !abortExport) {
          await encoder.flush();
          encoder.close();
          muxer.finalize();
          downloadBlob(new Blob([muxer.target.buffer], { type: 'video/mp4' }), `${fileBase}.mp4`);
          doneMp4 = true;
        } else {
          try { encoder.close(); } catch {}
        }
      }

      if (!doneMp4 && !abortExport) {
        // Real-time MediaRecorder with AudioContext mixing so uploaded video audio is captured!
        const stream = comp.captureStream(fps);
        let audioCtx = null;
        if (useAudioRecorder && typeof AudioContext !== 'undefined') {
          try {
            audioCtx = new AudioContext();
            const dest = audioCtx.createMediaStreamDestination();
            state.clips.forEach((c) => {
              if (c.videoEl && !c._audioNode) {
                try {
                  c._audioNode = audioCtx.createMediaElementSource(c.videoEl);
                  c._audioNode.connect(dest);
                  c._audioNode.connect(audioCtx.destination);
                } catch {}
              }
            });
            dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
          } catch {}
        }

        const mime = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_500_000 });
        const parts = [];
        rec.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
        rec.start(100);

        const t0 = performance.now();
        await new Promise((resolve) => {
          function step() {
            if (abortExport) return resolve();
            const elapsed = (performance.now() - t0) / 1000;
            const curSec = startSec + elapsed;
            const info = renderAtSec(Math.min(curSec, startSec + lenSec), true);
            if (info?.activeClip?.videoEl && info.clipLocalSec <= (info.activeClip.mediaDurSec || 999)) {
              info.activeClip.videoEl.play().catch(() => {});
            } else {
              state.clips.forEach((c) => { if (c.videoEl && !c.videoEl.paused) c.videoEl.pause(); });
            }
            compCtx.fillStyle = '#070b14';
            compCtx.fillRect(0, 0, outW, outH);
            compCtx.drawImage(mapCanvas, 0, 0, outW, outH);
            compCtx.drawImage(canvas, 0, 0, outW, outH);
            $('rec-text').textContent = `Recording ${Math.min(100, Math.round((elapsed / lenSec) * 100))}%`;
            if (elapsed >= lenSec) return resolve();
            requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        });

        state.clips.forEach((c) => { if (c.videoEl) c.videoEl.pause(); });
        await new Promise((res) => {
          rec.onstop = () => {
            if (!abortExport) {
              downloadBlob(new Blob(parts, { type: mime }), `${fileBase}.${ext}`);
            }
            res();
          };
          rec.stop();
        });
        if (audioCtx) { try { audioCtx.close(); } catch {} }
      }

      if (abortExport) {
        $('exp-status').textContent = '⛔ Export बीच में रोक दिया गया।';
        toast('Export रद्द कर दिया गया');
      } else {
        $('exp-status').textContent = `✓ Export पूरा (${startSec}s → ${startSec + lenSec}s)!`;
        toast('✓ वीडियो डाउनलोड हो गया!');
      }
    } catch {
      $('exp-status').textContent = 'Export में दिक्कत आई — Chrome में दोबारा कोशिश करें।';
    } finally {
      exporting = false;
      abortExport = false;
      frame.setAttribute('style', origFrameStyle);
      map.setPixelRatio(window.devicePixelRatio || 1);
      map.resize();
      resizeOverlay();
      $('btn-export').disabled = false;
      $('btn-stop-export').classList.add('hidden');
      $('rec-badge').classList.add('hidden');
      renderAtSec(elapsedSec, true);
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
    setTimeout(() => { map.resize(); resizeOverlay(); if (state.routeTable) renderAtSec(elapsedSec, true); }, 60);
  });
  $('ori-horizontal').addEventListener('click', () => {
    state.orientation = 'horizontal';
    $('ori-horizontal').classList.add('active');
    $('ori-vertical').classList.remove('active');
    frame.className = 'video-frame horizontal';
    setTimeout(() => { map.resize(); resizeOverlay(); if (state.routeTable) renderAtSec(elapsedSec, true); }, 60);
  });

  function syncCompassControl() {
    const isNorth = state.cameraMode === 'north';
    $('opt-compass').disabled = !isNorth;
    $('compass-row').classList.toggle('disabled-row', !isNorth);
  }

  $('cam-follow').addEventListener('click', () => {
    state.cameraMode = 'follow';
    $('cam-follow').classList.add('active');
    $('cam-north').classList.remove('active');
    syncCompassControl();
  });
  $('cam-north').addEventListener('click', () => {
    state.cameraMode = 'north';
    $('cam-north').classList.add('active');
    $('cam-follow').classList.remove('active');
    syncCompassControl();
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true);
  });
  $('opt-compass').addEventListener('change', (e) => {
    state.showCompass = e.target.checked;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true);
  });

  $('board-green').addEventListener('click', () => {
    state.boardStyle = 'green';
    $('board-green').classList.add('active');
    $('board-yellow').classList.remove('active');
    $('board-pill').classList.remove('active');
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true);
  });
  $('board-yellow').addEventListener('click', () => {
    state.boardStyle = 'yellow';
    $('board-yellow').classList.add('active');
    $('board-green').classList.remove('active');
    $('board-pill').classList.remove('active');
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true);
  });
  $('board-pill').addEventListener('click', () => {
    state.boardStyle = 'pill';
    $('board-pill').classList.add('active');
    $('board-green').classList.remove('active');
    $('board-yellow').classList.remove('active');
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true);
  });

  $('opt-dyn-zoom').addEventListener('change', (e) => { state.dynamicZoom = e.target.checked; });
  $('opt-zoom').addEventListener('input', (e) => {
    state.zoom = Number(e.target.value);
    $('val-zoom').textContent = state.zoom.toFixed(1);
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true);
  });
  $('opt-tilt').addEventListener('input', (e) => {
    state.tilt = Number(e.target.value);
    $('val-tilt').textContent = `${state.tilt}°`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true);
  });
  $('opt-duration').addEventListener('input', (e) => {
    state.durationSec = Number(e.target.value);
    $('val-duration').textContent = `${state.durationSec}s`;
    updateExportButtonLabel();
    renderClipsList();
  });
  $('opt-endhold').addEventListener('input', (e) => {
    state.endHoldSec = Number(e.target.value);
    $('val-endhold').textContent = `${state.endHoldSec}s`;
    updateExportButtonLabel();
  });
  $('opt-include-audio').addEventListener('change', (e) => { state.includeAudio = e.target.checked; });

  $('btn-add-stop').addEventListener('click', () => {
    const total = state.routeTable ? state.routeTable.totalKm : 27;
    const km = Number(Math.min(total - 0.5, Math.max(1, (state.stops.length + 1) * (total / 4))).toFixed(1));
    state.stops.push({ id: `s_${Date.now()}`, name: `स्टॉप ${state.stops.length + 1}`, km });
    renderStopsList();
  });

  $('btn-add-clip').addEventListener('click', () => {
    const total = state.routeTable ? state.routeTable.totalKm : 27;
    const sKm = Number(Math.max(0, total * 0.2).toFixed(1));
    const eKm = Number(Math.min(total, sKm + 4).toFixed(1));
    state.clips.push({
      id: `c_${Date.now()}`,
      startKm: sKm,
      endKm: eKm,
      label: 'Road Clip',
      position: 'center',
      sizePct: 80,
      pipCorner: 'br',
      type: null,
      url: null,
      mediaDurSec: 0,
      imgEl: null,
      videoEl: null
    });
    renderClipsList();
  });

  $('exp-start').addEventListener('input', updateExportButtonLabel);
  $('exp-length').addEventListener('input', updateExportButtonLabel);
  $('btn-export').addEventListener('click', exportPartialMp4);
  $('btn-stop-export').addEventListener('click', () => { abortExport = true; });

  $('btn-build').addEventListener('click', buildAndPlay);
  $('btn-play').addEventListener('click', () => {
    if (!state.routeTable) return;
    if (elapsedSec >= getTotalTimelineSec()) elapsedSec = 0;
    playing = !playing;
    lastTs = null;
    $('btn-play').textContent = playing ? '❚❚ Pause' : '▶ Play';
    if (playing) rafId = requestAnimationFrame(loop);
  });
  $('btn-replay').addEventListener('click', () => {
    if (!state.routeTable) return;
    elapsedSec = 0; lastTs = null; playing = true;
    $('btn-play').textContent = '❚❚ Pause';
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  });
  $('scrubber').addEventListener('input', (e) => {
    if (!state.routeTable) return;
    elapsedSec = (Number(e.target.value) / 1000) * getTotalTimelineSec();
    renderAtSec(elapsedSec, true);
  });

  syncCompassControl();
  updateExportButtonLabel();
  initMap();
})();
