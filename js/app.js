import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

(function () {
  const $ = (id) => document.getElementById(id);

  const state = {
    start: { lat: 25.74944, lng: 82.68494, name: 'जौनपुर शाही पुल', pinImg: null, offX: 0, offY: 0 },
    end: { lat: 25.96654, lng: 82.65333, name: 'गुजर ताल, जौनपुर', pinImg: null, offX: 0, offY: 0 },
    pinSize: 1.0,
    pickTarget: 'start',       // 'start' | 'end' | 'kids' | 'stop:<id>'
    vehicle: 'car',            // 'car' | 'santa' | 'runner' | 'bus' | 'cycle' | 'custom'
    santaOnCar: false,
    customVehImg: null,
    customType: null,          // 'image' | 'glb' | null
    glbRotOffset: 0,
    glbAnimOn: true,
    glbAnimSpeed: 1.0,

    // Initial Attention Hook (High-Zoom + Realistic Jump + Smooth Zoom-Out)
    hookMode: 'sky_drop',      // 'sky_drop' | 'zoom_punch' | 'hero_spin' | 'rev_launch' | 'none'
    startHookZoom: 16.6,
    hookSec: 1.8,

    // End Finale & Happy Kids 3D Crowd
    kids: {
      enabled: true,
      type: null,              // 'glb' | 'image' | null
      img: null,
      size: 2.0,
      rotOffset: 0,
      animOn: true,
      animSpeed: 1.2,
      vis: 'near',             // 'near' | 'arrival'
      lat: null,               // null => Auto use state.end
      lng: null,
      offX: 52,                // default screen offset beside Santa
      offY: -12
    },
    endHoldSec: 5,
    endZoom: 16.8,
    endSantaScale: 1.5,

    orientation: 'vertical',
    cameraMode: 'follow',      // 'follow' | 'north'
    showCompass: true,
    showTopBar: true,
    borderStyle: 'cyan_gold',
    borderWidth: 5,

    // Nearby Places / Exact Pin-Pointing & Style Controls
    showLandmarks: true,
    dblClickPin: true,
    lmFont: 'Noto Sans Devanagari',
    lmStyle: 'halo',           // 'halo' | 'pill' | 'gold'
    lmSize: 12,
    lmColor: '#ffffff',
    lmVis: 'always',           // 'always' | 'proximity'
    lmRadiusKm: 2.5,

    dynamicZoom: true,
    zoom: 14.2,
    tilt: 50,
    carSize: 1.2,
    carOffsetPct: 62,
    durationSec: 24,
    slowStart: true,
    pickupSec: 1.5,
    turnSlow: true,
    showSummary: true,
    showEndConfetti: true,
    confettiTheme: 'festive_deluxe',
    summaryTitle: 'सफर पूरा हुआ!',
    summaryText: 'जौनपुर शाही पुल से गुजर ताल तक की यात्रा',
    summaryXPct: 50,
    summaryYPct: 80,
    exportFps: 30,
    expStartSec: 0,
    expLengthSec: 31,
    landmarks: [
      { id: 'lm_1', name: 'शाही किला, जौनपुर', lat: 25.7528, lng: 82.6881, visible: true, scale: 1.0 },
      { id: 'lm_2', name: 'गोमती नदी', lat: 25.7475, lng: 82.6820, visible: true, scale: 1.0 }
    ],
    stops: [],
    clips: [],
    routeTable: null
  };

  let map = null;
  let startMarker = null;
  let endMarker = null;
  let kidsMarker = null;
  let landmarkMarkers = {};
  let stopMarkers = {};
  let rafId = null;
  let playing = false;
  let exporting = false;
  let abortExport = false;
  let elapsedSec = 0;
  let lastTs = null;
  let smoothAngle = 0;
  let smoothBearing = 0;
  let smoothZoom = state.zoom;
  let smoothTilt = state.tilt;
  let curSpeedFactor = 1.0;
  let wheelSteer = 0;
  let animPhase = 0;

  const CONFETTI_COLORS = ['#facc15', '#22c55e', '#00e5ff', '#f97316', '#ec4899', '#a855f7', '#ffffff', '#fb7185'];
  const FLOWER_COLORS = ['#f43f5e', '#fb7185', '#f59e0b', '#ec4899', '#fde047', '#c084fc', '#fb923c'];
  const GIFT_PALETTES = [
    { box: '#ef4444', rib: '#facc15' },
    { box: '#0ea5e9', rib: '#ffffff' },
    { box: '#22c55e', rib: '#fde047' },
    { box: '#a855f7', rib: '#f472b6' },
    { box: '#f97316', rib: '#fef08a' }
  ];
  let stopPassTimes = {};

  // Hitboxes for interactive preview dragging
  let lastClipRect = null;
  let lastSummaryRect = null;
  let lastStartPinRect = null;
  let lastEndPinRect = null;
  let lastKidsRect = null;
  let dragTarget = null; // 'clip' | 'summary' | 'startPin' | 'endPin' | 'kids' | null
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  const canvas = $('car-canvas');
  const ctx = canvas.getContext('2d');
  const frame = $('video-frame');

  // ---- Offscreen Renderer #1: Main Moving Vehicle / Santa .GLB ----
  const glbRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  glbRenderer.setSize(240, 240);
  glbRenderer.outputColorSpace = THREE.SRGBColorSpace;

  const glbScene = new THREE.Scene();
  const glbCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  glbCamera.position.set(0, 3.2, 2.2);
  glbCamera.lookAt(0, 0, 0);
  glbScene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.45));
  const dirLight1 = new THREE.DirectionalLight(0xffffff, 2.0);
  dirLight1.position.set(3, 6, 4);
  glbScene.add(dirLight1);

  let glbRoot = null;
  let glbMixer = null;
  let glbClockPrev = 0;

  // ---- Offscreen Renderer #2: Destination Happy Kids 3D Crowd .GLB ----
  const kidsRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  kidsRenderer.setSize(260, 260);
  kidsRenderer.outputColorSpace = THREE.SRGBColorSpace;

  const kidsScene = new THREE.Scene();
  const kidsCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  kidsCamera.position.set(0, 2.8, 3.0);
  kidsCamera.lookAt(0, 0, 0);
  kidsScene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.5));
  const dirLight2 = new THREE.DirectionalLight(0xffffff, 2.0);
  dirLight2.position.set(3, 6, 4);
  kidsScene.add(dirLight2);

  let kidsRoot = null;
  let kidsMixer = null;
  let kidsClockPrev = 0;

  function loadGlbFile(file) {
    const url = URL.createObjectURL(file);
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        if (glbRoot) glbScene.remove(glbRoot);
        const wrapper = new THREE.Group();
        const model = gltf.scene;

        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const normScale = 2.05 / maxDim;
        model.scale.setScalar(normScale);
        model.position.sub(center.multiplyScalar(normScale));

        wrapper.add(model);
        glbScene.add(wrapper);
        glbRoot = wrapper;

        glbMixer = null;
        if (gltf.animations && gltf.animations.length > 0) {
          glbMixer = new THREE.AnimationMixer(model);
          gltf.animations.forEach((clip) => glbMixer.clipAction(clip).play());
        }

        state.customType = 'glb';
        state.customVehImg = null;
        $('glb-controls').classList.remove('hidden');
        $('custom-veh-name').textContent = `✓ 3D GLB लोड हो गया: ${file.name.slice(0, 22)}${glbMixer ? ' (Animated!)' : ''}`;
        toast('✓ 3D .GLB मॉडल तैयार है!');
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
        URL.revokeObjectURL(url);
      },
      undefined,
      () => {
        toast('GLB लोड नहीं हो सका — valid .glb/.gltf फ़ाइल चुनें।');
        URL.revokeObjectURL(url);
      }
    );
  }

  function loadKidsFile(file) {
    const lower = file.name.toLowerCase();
    const url = URL.createObjectURL(file);
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      const loader = new GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          if (kidsRoot) kidsScene.remove(kidsRoot);
          const wrapper = new THREE.Group();
          const model = gltf.scene;

          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z, 0.001);
          const normScale = 2.15 / maxDim;
          model.scale.setScalar(normScale);
          model.position.sub(center.multiplyScalar(normScale));

          wrapper.add(model);
          kidsScene.add(wrapper);
          kidsRoot = wrapper;

          kidsMixer = null;
          if (gltf.animations && gltf.animations.length > 0) {
            kidsMixer = new THREE.AnimationMixer(model);
            gltf.animations.forEach((clip) => kidsMixer.clipAction(clip).play());
          }

          state.kids.type = 'glb';
          state.kids.img = null;
          state.kids.enabled = true;
          $('opt-show-kids').checked = true;
          $('kids-controls').classList.remove('hidden');
          $('kids-file-name').textContent = `✓ Happy Kids 3D लोड हो गया: ${file.name.slice(0, 24)}${kidsMixer ? ' (Animated!)' : ''}`;
          syncInteractiveMarkers();
          toast('✓ Happy Kids 3D क्राउड जुड़ गया! प्रिव्यू में ड्रैग या Pick से सेट करें।');
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
          URL.revokeObjectURL(url);
        },
        undefined,
        () => {
          toast('Happy Kids GLB लोड नहीं हो सका।');
          URL.revokeObjectURL(url);
        }
      );
    } else {
      const im = new Image();
      im.onload = () => {
        state.kids.type = 'image';
        state.kids.img = im;
        state.kids.enabled = true;
        $('opt-show-kids').checked = true;
        $('kids-controls').classList.remove('hidden');
        $('kids-file-name').textContent = `✓ अपलोड हो गया: ${file.name.slice(0, 24)}`;
        syncInteractiveMarkers();
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
        toast('✓ Happy Kids इमेज जुड़ गई!');
      };
      im.src = url;
    }
  }

  function renderGlbSnapshot(angRad, sec, tiltOverride = null) {
    if (!glbRoot) return null;
    glbRoot.rotation.set(0, -angRad + state.glbRotOffset, 0);

    const effTilt = tiltOverride !== null ? tiltOverride : state.tilt;
    const tiltRad = THREE.MathUtils.degToRad(Math.max(15, Math.min(75, effTilt)));
    const dist = 3.7;
    glbCamera.position.set(0, Math.cos(tiltRad) * dist, Math.sin(tiltRad) * dist);
    glbCamera.lookAt(0, 0, 0);

    if (glbMixer && state.glbAnimOn) {
      const dt = Math.min(0.1, Math.max(0, sec - glbClockPrev));
      glbMixer.update(dt * state.glbAnimSpeed);
    }
    glbClockPrev = sec;

    glbRenderer.render(glbScene, glbCamera);
    return glbRenderer.domElement;
  }

  function renderKidsSnapshot(sec, tiltOverride = null) {
    if (!kidsRoot) return null;
    kidsRoot.rotation.set(0, state.kids.rotOffset, 0);

    const effTilt = tiltOverride !== null ? tiltOverride : state.tilt;
    const tiltRad = THREE.MathUtils.degToRad(Math.max(22, Math.min(70, effTilt)));
    const dist = 3.5;
    kidsCamera.position.set(0, Math.cos(tiltRad) * dist * 0.85, Math.sin(tiltRad) * dist);
    kidsCamera.lookAt(0, 0, 0);

    if (kidsMixer && state.kids.animOn) {
      const dt = Math.min(0.1, Math.max(0, sec - kidsClockPrev));
      kidsMixer.update(dt * state.kids.animSpeed);
    }
    kidsClockPrev = sec;

    kidsRenderer.render(kidsScene, kidsCamera);
    return kidsRenderer.domElement;
  }

  function getHookDurationSec() {
    return state.hookMode === 'none' ? 0 : state.hookSec;
  }

  function getTotalTimelineSec() {
    return getHookDurationSec() + state.durationSec + state.endHoldSec;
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

  function smoothRouteCorners(rawCoords, iterations = 2) {
    if (!Array.isArray(rawCoords) || rawCoords.length < 3) return rawCoords;
    let pts = rawCoords.slice();
    for (let it = 0; it < iterations; it++) {
      const next = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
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

  function buildTable(rawCoords) {
    const coords = smoothRouteCorners(rawCoords, 2);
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
    const step = Math.max(1, Math.floor(coords.length / 200));
    for (let i = step; i < coords.length - step; i += step) {
      const b1 = bearingDeg(coords[i - step][0], coords[i - step][1], coords[i][0], coords[i][1]);
      const b2 = bearingDeg(coords[i][0], coords[i][1], coords[i + step][0], coords[i + step][1]);
      const diff = angleDiff(b1, b2);
      if (diff >= 24) turns.push({ km: cumKm[i], sev: Math.min(1, (diff - 24) / 60) });
    }
    return { coords, cumKm, bearings, totalKm, turns };
  }

  function findNearestKmOnRoute(table, lat, lng) {
    if (!table || !table.coords.length) return 1.0;
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < table.coords.length; i++) {
      const c = table.coords[i];
      const d = (c[1] - lat) ** 2 + (c[0] - lng) ** 2;
      if (d < bestD) { bestD = d; bestIdx = i; }
    }
    return Number(Math.max(0.1, Math.min(table.totalKm - 0.1, table.cumKm[bestIdx])).toFixed(2));
  }

  function buildSpeedCurve(table) {
    const N = 260;
    const weights = new Float64Array(N + 1);
    const pickupFrac = state.slowStart ? Math.min(0.28, state.pickupSec / Math.max(1, state.durationSec)) : 0;

    for (let i = 0; i <= N; i++) {
      const u = i / N;
      let spd = 1.0;

      if (pickupFrac > 0.01 && u < pickupFrac) {
        const p = u / pickupFrac;
        spd *= 0.22 + 0.78 * (0.5 - 0.5 * Math.cos(p * Math.PI));
      }

      if (state.turnSlow && u > 0.90) {
        const p = (1 - u) / 0.10;
        spd *= 0.18 + 0.82 * Math.sin(p * (Math.PI / 2));
      }

      if (state.turnSlow && table && table.turns.length) {
        const approxKm = u * table.totalKm;
        for (const t of table.turns) {
          const d = approxKm - t.km;
          if (d >= -0.75 && d <= 0) {
            const p = 1 - Math.abs(d) / 0.75;
            spd *= Math.max(0.38, 1 - Math.sin(p * Math.PI * 0.5) * (0.28 + 0.32 * t.sev));
            break;
          } else if (d > 0 && d <= 0.25) {
            const p = d / 0.25;
            spd *= Math.max(0.38, 1 - (1 - p) * (0.28 + 0.32 * t.sev));
            break;
          }
        }
      }

      if (table && state.stops.length) {
        const approxKm = u * table.totalKm;
        for (const st of state.stops) {
          if (st.action === 'slow' || st.action === 'halt') {
            const d = approxKm - st.km;
            const preZone = st.action === 'halt' ? 0.95 : 0.80;
            const postZone = 0.22;
            const minSpd = st.action === 'halt' ? 0.10 : 0.38;
            if (d >= -preZone && d <= 0) {
              const p = 1 - Math.abs(d) / preZone;
              spd *= 1 - (1 - minSpd) * (0.5 - 0.5 * Math.cos(p * Math.PI));
            } else if (d > 0 && d <= postZone) {
              const p = d / postZone;
              spd *= minSpd + (1 - minSpd) * (0.5 - 0.5 * Math.cos(p * Math.PI));
            }
          }
        }
      }
      weights[i] = Math.max(0.08, spd);
    }

    const cum = new Float64Array(N + 1);
    cum[0] = 0;
    for (let i = 1; i <= N; i++) cum[i] = cum[i - 1] + (weights[i - 1] + weights[i]) * 0.5;
    const sum = cum[N] || 1;
    for (let i = 0; i <= N; i++) cum[i] /= sum;
    return { cum, weights };
  }

  function mapTimeToDistAndSpeed(u) {
    if (!state.routeTable || !state.routeTable.speedProfile) return { distFrac: Math.min(1, Math.max(0, u)), speedFactor: 1.0 };
    const { cum, weights } = state.routeTable.speedProfile;
    const n = cum.length - 1;
    const clamped = Math.min(1, Math.max(0, u));
    const f = clamped * n;
    const lo = Math.floor(f);
    const hi = Math.min(n, lo + 1);
    const t = f - lo;
    return {
      distFrac: cum[lo] + (cum[hi] - cum[lo]) * t,
      speedFactor: weights[lo] + (weights[hi] - weights[lo]) * t
    };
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

  function getLookAheadBearing(table, km) {
    const lookKm = Math.min(0.55, Math.max(0.20, table.totalKm * 0.03));
    const pNow = sampleAt(table, km);
    const pFar = sampleAt(table, Math.min(table.totalKm, km + lookKm));
    if (haversineKm(pNow.lat, pNow.lng, pFar.lat, pFar.lng) < 0.01) return pNow.bearing;
    return bearingDeg(pNow.lng, pNow.lat, pFar.lng, pFar.lat);
  }

  function sliceCoords(table, endKm) {
    const pEnd = sampleAt(table, endKm);
    const out = table.coords.slice(0, pEnd.idx + 1);
    out.push([pEnd.lng, pEnd.lat]);
    return out;
  }

  function parseCoords(text) {
    const m = String(text || '').trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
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

  async function reverseGeocodeName(lat, lng) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14&accept-language=hi,en`;
      const r = await fetch(url);
      if (!r.ok) return null;
      const d = await r.json();
      const a = d.address || {};
      const picked = a.village || a.suburb || a.town || a.hamlet || a.neighbourhood || a.road || a.city || a.county || (d.name && d.name.trim());
      return picked ? String(picked).trim() : null;
    } catch {
      return null;
    }
  }

  function updateExportButtonLabel() {
    const total = getTotalTimelineSec();
    const s = Math.max(0, Math.min(total - 1, Number($('exp-start').value) || 0));
    const len = Math.max(2, Math.min(total - s, Number($('exp-length').value) || Math.ceil(total)));
    state.expStartSec = s;
    state.expLengthSec = len;
    $('btn-export').textContent = `⬇ Export MP4 (${s}s → ${Math.round((s + len) * 10) / 10}s • ${state.exportFps}fps)`;
    if (!playing && !state.routeTable) {
      $('prog-text').textContent = `0.0s / ${total.toFixed(1)}s`;
    }
  }

  function resizeOverlay() {
    if (exporting) return;
    const rect = $('map').getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function setPickTarget(target) {
    state.pickTarget = target;
    $('btn-pick-start').classList.toggle('active', target === 'start');
    $('btn-pick-end').classList.toggle('active', target === 'end');
    $('btn-pick-kids').classList.toggle('active', target === 'kids');
    document.querySelectorAll('.st-pick-btn').forEach((btn) => {
      btn.classList.toggle('active', target === `stop:${btn.dataset.sid}`);
    });
  }

  // ---- Draggable MapLibre Markers for Landmarks, Stops & Happy Kids ----
  function syncInteractiveMarkers() {
    if (!map) return;
    const showEditPins = !playing && !exporting;

    // 1. Landmarks (Purple)
    const validLmIds = new Set(state.landmarks.map((l) => l.id));
    Object.keys(landmarkMarkers).forEach((id) => {
      if (!validLmIds.has(id)) { landmarkMarkers[id].remove(); delete landmarkMarkers[id]; }
    });
    state.landmarks.forEach((lm) => {
      let mk = landmarkMarkers[lm.id];
      if (!mk) {
        mk = new maplibregl.Marker({ color: '#a855f7', draggable: true, scale: 0.76 })
          .setLngLat([lm.lng, lm.lat]).addTo(map);
        mk.on('dragend', () => {
          const p = mk.getLngLat();
          lm.lat = p.lat; lm.lng = p.lng;
          renderLandmarksList();
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
          toast(`📍 "${lm.name}" पिन अपडेट हो गई!`);
        });
        landmarkMarkers[lm.id] = mk;
      } else {
        mk.setLngLat([lm.lng, lm.lat]);
      }
      mk.getElement().style.display = (showEditPins && state.showLandmarks && lm.visible) ? '' : 'none';
      mk.getElement().title = `${lm.name} (ड्रैग करके Exact पोज़ीशन सेट करें)`;
    });

    // 2. Stops (Orange/Yellow)
    const validStopIds = new Set(state.stops.map((s) => s.id));
    Object.keys(stopMarkers).forEach((id) => {
      if (!validStopIds.has(id)) { stopMarkers[id].remove(); delete stopMarkers[id]; }
    });
    state.stops.forEach((st) => {
      const hasCoords = Number.isFinite(st.lat) && Number.isFinite(st.lng);
      let sLat = st.lat, sLng = st.lng;
      if (!hasCoords && state.routeTable) {
        const sp = sampleAt(state.routeTable, st.km);
        sLat = sp.lat; sLng = sp.lng;
      }
      if (!Number.isFinite(sLat) || !Number.isFinite(sLng)) return;

      let mk = stopMarkers[st.id];
      if (!mk) {
        mk = new maplibregl.Marker({ color: '#f97316', draggable: true, scale: 0.82 })
          .setLngLat([sLng, sLat]).addTo(map);
        mk.on('dragend', () => {
          const p = mk.getLngLat();
          st.lat = p.lat; st.lng = p.lng;
          if (state.routeTable) st.km = findNearestKmOnRoute(state.routeTable, p.lat, p.lng);
          refreshSpeedProfile();
          renderStopsList();
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
          toast(`🚩 "${st.name}" पिन अपडेट (${st.km} km)!`);
        });
        stopMarkers[st.id] = mk;
      } else {
        mk.setLngLat([sLng, sLat]);
      }
      mk.getElement().style.display = showEditPins ? '' : 'none';
      mk.getElement().title = `Stop: ${st.name} (ड्रैग करके Exact पोज़ीशन सेट करें)`;
    });

    // 3. Kids Marker (Gold, shown only when Kids uploaded & explicit GPS set)
    if (state.kids.type && state.kids.enabled && Number.isFinite(state.kids.lat) && Number.isFinite(state.kids.lng)) {
      if (!kidsMarker) {
        kidsMarker = new maplibregl.Marker({ color: '#facc15', draggable: true, scale: 0.84 })
          .setLngLat([state.kids.lng, state.kids.lat]).addTo(map);
        kidsMarker.on('dragend', () => {
          const p = kidsMarker.getLngLat();
          state.kids.lat = p.lat; state.kids.lng = p.lng;
          $('kids-coords').value = `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
          toast('🧒 Happy Kids पिन अपडेट हो गई!');
        });
      } else {
        kidsMarker.setLngLat([state.kids.lng, state.kids.lat]);
      }
      kidsMarker.getElement().style.display = showEditPins ? '' : 'none';
      kidsMarker.getElement().title = 'Happy Kids 3D लोकेशन (ड्रैग करें)';
    } else if (kidsMarker) {
      kidsMarker.getElement().style.display = 'none';
    }
  }

  async function addLandmarkAt(lat, lng, customName = null) {
    const id = `lm_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const lm = {
      id,
      name: customName || 'जगह लोड हो रही है...',
      lat,
      lng,
      visible: true,
      scale: 1.0
    };
    state.landmarks.push(lm);
    renderLandmarksList();
    syncInteractiveMarkers();
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);

    if (!customName) {
      toast('📍 Exact Pin लग गई! नाम खोज रहे हैं...');
      const fetched = await reverseGeocodeName(lat, lng);
      lm.name = fetched || 'खास जगह';
      renderLandmarksList();
      syncInteractiveMarkers();
      if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
    }
  }

  async function autoFetchLandmarksAlongRoute() {
    if (!state.routeTable) {
      toast('पहले "Route बनाएँ" दबाएँ ताकि रास्ते की जगहें मिल सकें!');
      return;
    }
    const btn = $('btn-auto-landmarks');
    btn.disabled = true;
    btn.textContent = '⏳...';
    toast('✨ रूट के आस-पास की खास जगहें खोजी जा रही हैं...');

    const fracs = [0.14, 0.30, 0.46, 0.62, 0.78, 0.90];
    const existingNames = new Set(state.landmarks.map((l) => l.name.toLowerCase()));
    let added = 0;

    for (const f of fracs) {
      const pt = sampleAt(state.routeTable, f * state.routeTable.totalKm);
      const nm = await reverseGeocodeName(pt.lat, pt.lng);
      if (nm && !existingNames.has(nm.toLowerCase())) {
        existingNames.add(nm.toLowerCase());
        state.landmarks.push({
          id: `lm_${Date.now()}_${added}`,
          name: nm,
          lat: pt.lat,
          lng: pt.lng,
          visible: true,
          scale: 1.0
        });
        added++;
      }
      await new Promise((r) => setTimeout(r, 380));
    }

    renderLandmarksList();
    syncInteractiveMarkers();
    if (!playing) renderAtSec(elapsedSec, true, 0.033);
    btn.disabled = false;
    btn.textContent = '✨ Auto';
    toast(added > 0 ? `✓ ${added} नई जगहें रूट पर जुड़ गईं!` : 'कोई नई जगह नहीं मिली — मैप पर Double-Click करके जोड़ सकते हैं।');
  }

  function initMap() {
    map = new maplibregl.Map({
      container: 'map',
      maxPitch: 70,
      preserveDrawingBuffer: true,
      style: {
        version: 8,
        sources: {
          esriSat: {
            type: 'raster',
            tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
            tileSize: 256,
            maxzoom: 17,
            attribution: 'Imagery © Esri'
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
    if (state.dblClickPin) map.doubleClickZoom.disable();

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

    // Single click: pick Start, End, Happy Kids, or a specific Stop!
    map.on('click', (e) => {
      if (playing || exporting || dragTarget) return;
      const { lat, lng } = e.lngLat;

      if (state.pickTarget === 'start') {
        state.start.lat = lat; state.start.lng = lng;
        startMarker.setLngLat([lng, lat]);
        $('start-input').value = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      } else if (state.pickTarget === 'end') {
        state.end.lat = lat; state.end.lng = lng;
        endMarker.setLngLat([lng, lat]);
        $('end-input').value = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      } else if (state.pickTarget === 'kids') {
        state.kids.lat = lat; state.kids.lng = lng;
        state.kids.offX = 0; state.kids.offY = 0;
        $('kids-coords').value = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        syncInteractiveMarkers();
        if (state.routeTable) renderAtSec(elapsedSec, true, 0.033);
        toast('🧒 Happy Kids की Exact लोकेशन सेट हो गई!');
        setPickTarget('start');
      } else if (state.pickTarget.startsWith('stop:')) {
        const sid = state.pickTarget.slice(5);
        const st = state.stops.find((x) => x.id === sid);
        if (st) {
          st.lat = lat; st.lng = lng;
          if (state.routeTable) st.km = findNearestKmOnRoute(state.routeTable, lat, lng);
          refreshSpeedProfile();
          renderStopsList();
          syncInteractiveMarkers();
          if (state.routeTable) renderAtSec(elapsedSec, true, 0.033);
          toast(`🚩 "${st.name}" की Exact लोकेशन सेट हो गई (${st.km} km)!`);
        }
        setPickTarget('start');
      }
    });

    // Double-Click ANYWHERE on map to drop an exact Nearby Place pin
    map.on('dblclick', (e) => {
      if (exporting || !state.dblClickPin) return;
      e.preventDefault();
      if (playing) {
        playing = false;
        $('btn-play').textContent = '▶ Play';
        cancelAnimationFrame(rafId);
      }
      addLandmarkAt(e.lngLat.lat, e.lngLat.lng, null);
    });

    map.on('load', () => {
      resizeOverlay();
      syncInteractiveMarkers();
    });
    window.addEventListener('resize', () => { if (!exporting) { map.resize(); resizeOverlay(); } });
    renderLandmarksList();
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
      id: 'route-shoulder', type: 'line', source: 'route-full',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#f8fafc', 'line-width': 13, 'line-opacity': 0.9 }
    });
    map.addLayer({
      id: 'route-asphalt', type: 'line', source: 'route-full',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#1e293b', 'line-width': 9.5 }
    });
    map.addLayer({
      id: 'route-dash', type: 'line', source: 'route-full',
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: { 'line-color': '#f8fafc', 'line-width': 1.8, 'line-dasharray': [2.5, 2.5], 'line-opacity': 0.85 }
    });
    map.addLayer({
      id: 'route-done-line', type: 'line', source: 'route-done',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#22c55e', 'line-width': 6, 'line-opacity': 0.72 }
    });
  }

  function renderLandmarksList() {
    const list = $('landmarks-list');
    list.innerHTML = '';
    state.landmarks.forEach((lm, idx) => {
      const div = document.createElement('div');
      div.className = `lm-item${lm.visible ? '' : ' hidden-lm'}`;
      div.innerHTML = `
        <div class="row" style="gap:4px;">
          <button class="btn-icon lm-eye ${lm.visible ? '' : 'off'}" title="दिखाएँ / छुपाएँ">${lm.visible ? '👁️' : '🙈'}</button>
          <input type="text" class="lm-name" value="${lm.name}" placeholder="खास जगह का नाम..." />
          <button class="btn-icon lm-focus" title="मैप पर इस पिन पर जाएँ">🎯</button>
          <button class="btn-x" title="हटाएँ">✕</button>
        </div>
        <div class="row" style="gap:5px;">
          <input type="text" class="lm-coords" value="${lm.lat.toFixed(5)}, ${lm.lng.toFixed(5)}" placeholder="lat, lng पेस्ट करें..." title="Exact Coordinates" />
          <select class="lm-scale" style="width:74px; flex-shrink:0;" title="इस नाम का साइज़">
            <option value="0.8" ${lm.scale === 0.8 ? 'selected' : ''}>0.8x</option>
            <option value="1" ${lm.scale === 1 ? 'selected' : ''}>1.0x</option>
            <option value="1.25" ${lm.scale === 1.25 ? 'selected' : ''}>1.25x</option>
            <option value="1.5" ${lm.scale === 1.5 ? 'selected' : ''}>1.5x</option>
          </select>
        </div>
      `;

      div.querySelector('.lm-eye').addEventListener('click', () => {
        lm.visible = !lm.visible;
        renderLandmarksList();
        syncInteractiveMarkers();
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });
      div.querySelector('.lm-name').addEventListener('input', (e) => {
        lm.name = e.target.value;
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });
      div.querySelector('.lm-focus').addEventListener('click', () => {
        if (playing) { playing = false; $('btn-play').textContent = '▶ Play'; cancelAnimationFrame(rafId); }
        syncInteractiveMarkers();
        map.flyTo({ center: [lm.lng, lm.lat], zoom: Math.max(14.5, map.getZoom()), duration: 650 });
        toast(`🎯 "${lm.name}" पर फोकस — पिन ड्रैग करके सेट करें!`);
      });
      div.querySelector('.lm-coords').addEventListener('change', (e) => {
        const parsed = parseCoords(e.target.value);
        if (parsed) {
          lm.lat = parsed.lat; lm.lng = parsed.lng;
          syncInteractiveMarkers();
          map.flyTo({ center: [lm.lng, lm.lat], zoom: Math.max(14.2, map.getZoom()), duration: 500 });
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
          toast('✓ Exact Coordinates सेट हो गए!');
        } else {
          toast('सही फॉर्मेट डालें: 25.75280, 82.68810');
          e.target.value = `${lm.lat.toFixed(5)}, ${lm.lng.toFixed(5)}`;
        }
      });
      div.querySelector('.lm-scale').addEventListener('change', (e) => {
        lm.scale = Number(e.target.value) || 1.0;
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });
      div.querySelector('.btn-x').addEventListener('click', () => {
        state.landmarks.splice(idx, 1);
        renderLandmarksList();
        syncInteractiveMarkers();
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });
      list.appendChild(div);
    });
  }

  // ---- UPGRADED: Stops with Exact Coordinates + Map Pick + Auto-Snap ----
  function renderStopsList() {
    const list = $('stops-list');
    list.innerHTML = '';
    const maxKm = state.routeTable ? state.routeTable.totalKm : 35;

    state.stops.forEach((st, idx) => {
      const coordVal = (Number.isFinite(st.lat) && Number.isFinite(st.lng))
        ? `${st.lat.toFixed(5)}, ${st.lng.toFixed(5)}`
        : '';
      const isPicking = state.pickTarget === `stop:${st.id}`;

      const div = document.createElement('div');
      div.className = 'stop-item';
      div.innerHTML = `
        <div class="stop-head">
          <span>🚩 Stop #${idx + 1} (${st.km} km)</span>
          <div class="row" style="gap:4px;">
            <button class="btn-chip st-pick-btn ${isPicking ? 'active' : ''}" data-sid="${st.id}" title="मैप पर क्लिक करके यह स्टॉप चुनें">📍 Pick</button>
            <button class="btn-x">✕</button>
          </div>
        </div>
        <div class="grid-3">
          <input type="text" class="st-name" value="${st.name}" placeholder="स्टॉप का नाम..." />
          <input type="number" class="st-km" step="0.2" min="0.1" max="${maxKm.toFixed(1)}" value="${st.km}" title="KM" />
          <select class="st-color" title="बोर्ड कलर">
            <option value="green" ${st.color === 'green' ? 'selected' : ''}>Green</option>
            <option value="yellow" ${st.color === 'yellow' ? 'selected' : ''}>Yellow</option>
            <option value="blue" ${st.color === 'blue' ? 'selected' : ''}>Blue</option>
            <option value="red" ${st.color === 'red' ? 'selected' : ''}>Red</option>
            <option value="pill" ${st.color === 'pill' ? 'selected' : ''}>Pill</option>
          </select>
        </div>
        <input type="text" class="lm-coords st-coords" value="${coordVal}" placeholder="Exact Coords: lat, lng (Google Maps से पेस्ट करें)" />
        <div class="grid-2" style="align-items:center;">
          <label class="check-row" style="font-size:10.5px;">
            <input type="checkbox" class="st-confetti" ${st.confetti ? 'checked' : ''} />
            <span>🎉 Confetti</span>
          </label>
          <select class="st-action" title="स्टॉप पर स्पीड">
            <option value="pass" ${st.action === 'pass' ? 'selected' : ''}>Normal Pass</option>
            <option value="slow" ${st.action === 'slow' ? 'selected' : ''}>Slow Before Stop</option>
            <option value="halt" ${st.action === 'halt' ? 'selected' : ''}>Halt Before Stop</option>
          </select>
        </div>
      `;

      div.querySelector('.st-pick-btn').addEventListener('click', () => {
        if (playing) { playing = false; $('btn-play').textContent = '▶ Play'; cancelAnimationFrame(rafId); syncInteractiveMarkers(); }
        setPickTarget(`stop:${st.id}`);
        toast(`📍 मैप पर क्लिक करके "${st.name}" की Exact जगह चुनें!`);
      });

      div.querySelector('.btn-x').addEventListener('click', () => {
        state.stops.splice(idx, 1);
        refreshSpeedProfile();
        renderStopsList();
        syncInteractiveMarkers();
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });

      div.querySelector('.st-name').addEventListener('input', (e) => {
        st.name = e.target.value;
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });

      div.querySelector('.st-km').addEventListener('input', (e) => {
        st.km = Math.max(0.1, Math.min(maxKm, parseFloat(e.target.value) || 0.5));
        if (state.routeTable) {
          const sp = sampleAt(state.routeTable, st.km);
          st.lat = sp.lat; st.lng = sp.lng;
          div.querySelector('.st-coords').value = `${st.lat.toFixed(5)}, ${st.lng.toFixed(5)}`;
          syncInteractiveMarkers();
        }
        refreshSpeedProfile();
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });

      div.querySelector('.st-coords').addEventListener('change', (e) => {
        const parsed = parseCoords(e.target.value);
        if (parsed) {
          st.lat = parsed.lat; st.lng = parsed.lng;
          if (state.routeTable) {
            st.km = findNearestKmOnRoute(state.routeTable, st.lat, st.lng);
            div.querySelector('.st-km').value = st.km;
            div.querySelector('.stop-head span').textContent = `🚩 Stop #${idx + 1} (${st.km} km)`;
          }
          refreshSpeedProfile();
          syncInteractiveMarkers();
          map.flyTo({ center: [st.lng, st.lat], zoom: Math.max(14.2, map.getZoom()), duration: 500 });
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
          toast(`✓ "${st.name}" Exact Coordinates पर सेट हो गया (${st.km} km)!`);
        } else if (e.target.value.trim() !== '') {
          toast('सही फॉर्मेट डालें: 25.81234, 82.66123');
        }
      });

      div.querySelector('.st-color').addEventListener('change', (e) => {
        st.color = e.target.value;
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });
      div.querySelector('.st-confetti').addEventListener('change', (e) => { st.confetti = e.target.checked; });
      div.querySelector('.st-action').addEventListener('change', (e) => {
        st.action = e.target.value;
        refreshSpeedProfile();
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
        return `1.0x पर ${slotSec.toFixed(1)}s चलेगा (${(clip.mediaDurSec - slotSec).toFixed(1)}s कट)`;
      }
      return `1.0x पर पूरा ${clip.mediaDurSec.toFixed(1)}s चलेगा`;
    }
    return `स्लॉट: ~${slotSec.toFixed(1)}s (${clip.startKm.toFixed(1)}–${clip.endKm.toFixed(1)} km)`;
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
            <option value="custom" ${clip.position === 'custom' ? 'selected' : ''}>Custom (Drag करें)</option>
            <option value="center" ${clip.position === 'center' ? 'selected' : ''}>Card: Center</option>
            <option value="top" ${clip.position === 'top' ? 'selected' : ''}>Card: Top</option>
            <option value="bottom" ${clip.position === 'bottom' ? 'selected' : ''}>Card: Bottom</option>
            <option value="pip_full" ${clip.position === 'pip_full' ? 'selected' : ''}>PiP Swap (Clip Full)</option>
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
          <input type="range" class="c-size" min="30" max="95" step="5" value="${clip.sizePct}" />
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
      div.querySelector('.c-pos').addEventListener('change', (e) => {
        clip.position = e.target.value;
        if (clip.position === 'center') { clip.xPct = 50; clip.yPct = 50; }
        else if (clip.position === 'top') { clip.xPct = 50; clip.yPct = 26; }
        else if (clip.position === 'bottom') { clip.xPct = 50; clip.yPct = 74; }
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });
      div.querySelector('.c-pip').addEventListener('change', (e) => { clip.pipCorner = e.target.value; });
      div.querySelector('.c-size').addEventListener('input', (e) => {
        clip.sizePct = Number(e.target.value);
        div.querySelector('.slider-row strong').textContent = `${clip.sizePct}%`;
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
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
          v.muted = true;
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
        toast('✓ क्लिप जुड़ गई — प्रिव्यू में ड्रैग करके पोज़ीशन सेट करें!');
      });
      list.appendChild(div);
    });
  }

  // ---- UPGRADED: High-Zoom Start + Realistic Jump + Smooth Zoom-Out ----
  function computeHookFx(isHook, hookFrac) {
    const base = {
      active: false, offX: 0, offY: 0, scaleX: 1, scaleY: 1,
      extraRot: 0, alpha: 1, targetZoom: state.zoom, tiltAdd: 0,
      shadowScale: 0, ringProg: -1, sparksProg: -1
    };
    if (!isHook || state.hookMode === 'none') return base;
    base.active = true;
    const t = Math.max(0, Math.min(1, hookFrac));
    const easeOutCubic = 1 - Math.pow(1 - t, 3);
    const easeInOutCubic = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    // Smooth Zoom-Out from High Start Hook Zoom down to Base Zoom
    const zStart = Math.max(state.zoom, state.startHookZoom);
    const zoomOutFrac = t < 0.35 ? 0 : Math.min(1, (t - 0.35) / 0.65);
    const zEase = zoomOutFrac < 0.5 ? 2 * zoomOutFrac * zoomOutFrac : 1 - Math.pow(-2 * zoomOutFrac + 2, 2) / 2;
    base.targetZoom = zStart + (state.zoom - zStart) * zEase;

    if (state.hookMode === 'sky_drop') {
      base.tiltAdd = (1 - zEase) * 14;
      if (t < 0.36) {
        const p = t / 0.36;
        const p2 = p * p;
        base.offY = -260 * (1 - p2);
        base.scaleX = 1.95 - 0.95 * p2;
        base.scaleY = 2.10 - 1.10 * p2;
        base.alpha = Math.min(1, p * 4.5);
        base.shadowScale = 0.25 + 0.75 * p2;
      } else {
        const q = (t - 0.36) / 0.64;
        // Realistic secondary hop + elastic spring settle
        const bounce = Math.exp(-4.6 * q) * Math.abs(Math.cos(q * Math.PI * 2.5));
        const squash = Math.exp(-5.0 * q) * Math.sin(q * Math.PI * 3.0);
        base.offY = -bounce * 46;
        base.scaleX = 1 + squash * 0.28;
        base.scaleY = 1 - squash * 0.24;
        base.shadowScale = Math.max(0.55, 1 - bounce * 0.45);
        base.ringProg = q;
        base.sparksProg = q;
      }
    } else if (state.hookMode === 'zoom_punch') {
      base.targetZoom = zStart + (state.zoom - zStart) * easeInOutCubic;
      base.tiltAdd = (1 - easeInOutCubic) * 16;
      const pulse = Math.sin(t * Math.PI);
      base.scaleX = 1 + pulse * 0.20;
      base.scaleY = 1 + pulse * 0.20;
      base.ringProg = t;
    } else if (state.hookMode === 'hero_spin') {
      base.tiltAdd = (1 - easeOutCubic) * 12;
      const c1 = 1.70158, c3 = c1 + 1;
      const spinEase = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
      base.extraRot = spinEase * Math.PI * 2;
      base.offY = -Math.sin(t * Math.PI) * 42;
      const pop = 1 + Math.sin(t * Math.PI) * 0.24;
      base.scaleX = pop;
      base.scaleY = pop;
      base.shadowScale = 0.7 + 0.3 * (1 - Math.sin(t * Math.PI));
      base.ringProg = t;
    } else if (state.hookMode === 'rev_launch') {
      base.tiltAdd = (1 - easeOutCubic) * 10;
      if (t < 0.65) {
        const p = t / 0.65;
        base.offY = 16 * p;
        base.offX = Math.sin(t * 64) * 3.0 * p;
        base.scaleX = 1 + 0.14 * p;
        base.scaleY = 1 - 0.12 * p;
        base.sparksProg = p;
      } else {
        const q = (t - 0.65) / 0.35;
        const snap = 1 - Math.pow(1 - q, 3);
        base.offY = 16 * (1 - snap) - Math.sin(q * Math.PI) * 14;
        base.scaleX = 1 + 0.14 * (1 - snap) - Math.sin(q * Math.PI) * 0.08;
        base.scaleY = 1 - 0.12 * (1 - snap) + Math.sin(q * Math.PI) * 0.14;
        base.ringProg = q;
      }
    }
    return base;
  }

  function drawHookUnderFx(c, x, y, hookFx) {
    if (!hookFx || !hookFx.active) return;

    // Realistic Ground Landing Shadow
    if (hookFx.shadowScale > 0) {
      c.save();
      c.fillStyle = `rgba(0, 0, 0, ${0.42 * hookFx.shadowScale})`;
      c.beginPath();
      c.ellipse(x, y + 6, 26 * hookFx.shadowScale, 12 * hookFx.shadowScale, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    if (hookFx.ringProg >= 0 && hookFx.ringProg <= 1) {
      const p = hookFx.ringProg;
      const alpha = Math.max(0, 1 - p);
      c.save();
      c.globalAlpha = alpha * 0.85;
      const r1 = 14 + p * 76;
      c.strokeStyle = '#00e5ff';
      c.lineWidth = Math.max(1.2, 4.5 * (1 - p));
      c.beginPath(); c.arc(x, y, r1, 0, Math.PI * 2); c.stroke();

      const r2 = 8 + p * 48;
      c.strokeStyle = '#facc15';
      c.lineWidth = Math.max(1, 3.2 * (1 - p));
      c.beginPath(); c.arc(x, y, r2, 0, Math.PI * 2); c.stroke();
      c.restore();
    }

    if (hookFx.sparksProg >= 0 && hookFx.sparksProg <= 1) {
      const p = hookFx.sparksProg;
      const alpha = Math.max(0, 1 - p * 1.1);
      c.save();
      c.globalAlpha = alpha;
      const count = 16;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + 0.3;
        const dist = 12 + p * (42 + (i % 3) * 18);
        const sx = x + Math.cos(a) * dist;
        const sy = y + Math.sin(a) * dist * 0.65;
        c.fillStyle = i % 2 === 0 ? '#facc15' : '#ffffff';
        c.beginPath();
        c.arc(sx, sy, Math.max(1.2, 3.8 * (1 - p)), 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
  }

  function getDynamicZoom(km, activeClip, isEndHold, endHoldFrac, hookFx) {
    if (hookFx && hookFx.active) return Math.min(18.0, hookFx.targetZoom);
    if (isEndHold && state.endHoldSec > 0) {
      // Smoothly zoom in to user's exact End Map Zoom!
      const ease = 1 - Math.pow(1 - Math.min(1, endHoldFrac * 1.6), 3);
      return Math.min(18.0, state.zoom + (state.endZoom - state.zoom) * ease);
    }
    let target = state.zoom;
    if (!state.dynamicZoom || !state.routeTable) return target;
    if (activeClip) return Math.min(17.2, state.zoom + 1.0);
    for (const t of state.routeTable.turns) {
      const d = Math.abs(km - t.km);
      if (d < 0.75) {
        const prox = 1 - d / 0.75;
        const bell = 0.5 - 0.5 * Math.cos(prox * Math.PI);
        target = Math.max(target, Math.min(16.6, state.zoom + bell * (0.9 + 0.45 * t.sev)));
      }
    }
    return target;
  }

  function drawMapPin(c, x, y, fillColor) {
    c.save();
    c.translate(x, y);
    c.fillStyle = fillColor;
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(-7, -8, -7, -15, 0, -15);
    c.bezierCurveTo(7, -15, 7, -8, 0, 0);
    c.fill(); c.stroke();
    c.fillStyle = '#0f172a';
    c.beginPath(); c.arc(0, -9.5, 2.3, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  function drawFlowingWaveBorder(c, w, h, sec) {
    if (state.borderStyle === 'none') return;
    const bw = Math.max(2, state.borderWidth);
    const wave = 0.5 + 0.5 * Math.sin(sec * 1.15);
    const x1 = w * (0.1 + 0.4 * Math.sin(sec * 0.7));
    const y1 = h * (0.0 + 0.25 * wave);
    const x2 = w * (0.9 - 0.4 * Math.cos(sec * 0.6));
    const y2 = h * (1.0 - 0.25 * wave);

    c.save();
    const grad = c.createLinearGradient(x1, y1, x2, y2);
    if (state.borderStyle === 'cyan_gold') {
      grad.addColorStop(0, '#00e5ff');
      grad.addColorStop(0.25 + 0.2 * wave, '#facc15');
      grad.addColorStop(1, '#22c55e');
    } else if (state.borderStyle === 'sunset') {
      grad.addColorStop(0, '#f97316');
      grad.addColorStop(0.25 + 0.2 * wave, '#ec4899');
      grad.addColorStop(1, '#a855f7');
    } else if (state.borderStyle === 'neon_green') {
      grad.addColorStop(0, '#22c55e');
      grad.addColorStop(0.25 + 0.2 * wave, '#4ade80');
      grad.addColorStop(1, '#00e5ff');
    } else {
      grad.addColorStop(0, '#ff9933');
      grad.addColorStop(0.35 + 0.15 * wave, '#ffffff');
      grad.addColorStop(1, '#138808');
    }

    c.strokeStyle = grad;
    c.lineWidth = bw * 2;
    c.strokeRect(0, 0, w, h);
    c.restore();
  }

  function drawTopDistanceBar(c, w, curKm, totalKm, driveFrac) {
    if (!state.showTopBar) return;
    const padX = 14;
    const barW = Math.min(w - padX * 2, 360);
    const x = (w - barW) / 2;
    const y = 10;
    const h = 44;

    c.save();
    c.fillStyle = 'rgba(7, 11, 20, 0.86)';
    c.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    c.lineWidth = 1.1;
    c.beginPath(); c.roundRect(x, y, barW, h, 12); c.fill(); c.stroke();

    const lineX1 = x + 22;
    const lineX2 = x + barW - 22;
    const lineY = y + 29;

    c.strokeStyle = '#334155';
    c.lineWidth = 8;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(lineX1, lineY); c.lineTo(lineX2, lineY); c.stroke();

    c.strokeStyle = 'rgba(248,250,252,0.75)';
    c.lineWidth = 1.2;
    c.setLineDash([4, 4]);
    c.beginPath(); c.moveTo(lineX1, lineY); c.lineTo(lineX2, lineY); c.stroke();
    c.setLineDash([]);

    const carX = lineX1 + (lineX2 - lineX1) * Math.min(1, Math.max(0, driveFrac));
    c.strokeStyle = '#22c55e';
    c.lineWidth = 5;
    c.beginPath(); c.moveTo(lineX1, lineY); c.lineTo(carX, lineY); c.stroke();

    drawMapPin(c, lineX1, lineY + 1, '#22c55e');
    drawMapPin(c, lineX2, lineY + 1, '#ef4444');

    const curRound = Math.round(curKm);
    const totRound = Math.ceil(totalKm);
    c.font = '800 11.5px Inter, sans-serif';
    c.fillStyle = '#4ade80';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(`${curRound} / ${totRound} km`, w / 2, y + 12);

    c.save();
    c.translate(carX, lineY - 2);
    if (state.vehicle === 'runner' || state.vehicle === 'santa') {
      c.font = '13px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(state.vehicle === 'santa' ? '🎅' : '🏃', 0, -2);
    } else if (state.vehicle === 'cycle') {
      c.font = '13px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('🚴', 0, -2);
    } else {
      c.fillStyle = state.vehicle === 'bus' ? '#f59e0b' : '#ffffff';
      c.beginPath();
      c.moveTo(-10, 1); c.lineTo(-9, -4); c.lineTo(-4.5, -8); c.lineTo(4.5, -8);
      c.lineTo(8.5, -3.5); c.lineTo(10, -2.5); c.lineTo(10, 1); c.closePath();
      c.fill();
      c.fillStyle = '#0ea5e9';
      c.beginPath();
      c.moveTo(-3.8, -6.8); c.lineTo(3.8, -6.8); c.lineTo(6.2, -3.5); c.lineTo(-5.5, -3.5); c.closePath();
      c.fill();
      c.fillStyle = '#0f172a';
      c.strokeStyle = '#cbd5e1';
      c.lineWidth = 0.8;
      c.beginPath(); c.arc(-5.5, 1.5, 2.5, 0, Math.PI * 2); c.fill(); c.stroke();
      c.beginPath(); c.arc(5.5, 1.5, 2.5, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    c.restore();

    c.restore();
  }

  function drawEndSummaryCard(c, w, h, endHoldFrac, totalKm) {
    lastSummaryRect = null;
    if (!state.showSummary || endHoldFrac <= 0) return;
    const alpha = Math.min(1, endHoldFrac * 2.5);
    const cardW = Math.min(w - 32, 336);
    const cardH = 92;
    let cx = Math.round((w * (state.summaryXPct / 100)) - cardW / 2);
    let cy = Math.round((h * (state.summaryYPct / 100)) - cardH / 2);
    cx = Math.max(10, Math.min(w - cardW - 10, cx));
    cy = Math.max(58, Math.min(h - cardH - 18, cy));
    lastSummaryRect = { cx, cy, cw: cardW, ch: cardH };

    c.save();
    c.globalAlpha = alpha;
    c.shadowColor = 'rgba(0,0,0,0.72)';
    c.shadowBlur = 24;

    const bgGrad = c.createLinearGradient(cx, cy, cx + cardW, cy + cardH);
    bgGrad.addColorStop(0, 'rgba(15, 23, 42, 0.90)');
    bgGrad.addColorStop(1, 'rgba(9, 13, 22, 0.94)');
    c.fillStyle = bgGrad;
    c.beginPath(); c.roundRect(cx, cy, cardW, cardH, 16); c.fill();
    c.shadowBlur = 0;

    const brdGrad = c.createLinearGradient(cx, cy, cx + cardW, cy + cardH);
    brdGrad.addColorStop(0, '#00e5ff');
    brdGrad.addColorStop(0.5, '#22c55e');
    brdGrad.addColorStop(1, '#facc15');
    c.strokeStyle = brdGrad;
    c.lineWidth = 2;
    c.beginPath(); c.roundRect(cx, cy, cardW, cardH, 16); c.stroke();

    c.fillStyle = 'rgba(255,255,255,0.06)';
    c.beginPath(); c.roundRect(cx + 2, cy + 2, cardW - 4, 24, [14, 14, 0, 0]); c.fill();

    c.font = '800 15.5px "Noto Sans Devanagari", "Inter", sans-serif';
    c.fillStyle = '#4ade80';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(state.summaryTitle || 'सफर पूरा हुआ!', cx + cardW / 2, cy + 26, cardW - 24);

    c.font = '600 12.5px "Noto Sans Devanagari", "Inter", sans-serif';
    c.fillStyle = '#f8fafc';
    c.fillText(state.summaryText || `${state.start.name} → ${state.end.name}`, cx + cardW / 2, cy + 50, cardW - 24);

    c.font = '800 11.5px Inter, sans-serif';
    c.fillStyle = '#00e5ff';
    c.fillText(`कुल दूरी: ${Math.ceil(totalKm)} km`, cx + cardW / 2, cy + 73, cardW - 24);
    c.restore();
  }

  function drawPhotoPin(c, w, h, baseX, baseY, obj, color) {
    if (!obj.name || baseX < -80 || baseX > w + 80 || baseY < -80 || baseY > h + 80) return;
    const x = baseX + (obj.offX || 0);
    const y = baseY + (obj.offY || 0);
    const s = state.pinSize;
    const r = Math.round(18 * s);
    const stemH = Math.round(14 * s);
    const cy = y - stemH - r;

    if (Math.hypot(obj.offX || 0, obj.offY || 0) > 4) {
      c.save();
      c.strokeStyle = 'rgba(255,255,255,0.6)';
      c.lineWidth = 1.2;
      c.setLineDash([3, 3]);
      c.beginPath(); c.moveTo(baseX, baseY); c.lineTo(x, y); c.stroke();
      c.setLineDash([]);
      c.fillStyle = color;
      c.beginPath(); c.arc(baseX, baseY, 3.5, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    let rect = { cx: x - r, cy: cy - r, cw: r * 2, ch: r * 2 + stemH };

    c.save();
    if (obj.pinImg) {
      c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 10;
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x - r * 0.48, cy + r * 0.72);
      c.lineTo(x + r * 0.48, cy + r * 0.72);
      c.closePath();
      c.fill();
      c.beginPath(); c.arc(x, cy, r + 2.5, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;

      c.save();
      c.beginPath(); c.arc(x, cy, r, 0, Math.PI * 2); c.clip();
      const iw = obj.pinImg.naturalWidth || 1, ih = obj.pinImg.naturalHeight || 1;
      const sc = Math.max((r * 2) / iw, (r * 2) / ih);
      const dw = iw * sc, dh = ih * sc;
      c.drawImage(obj.pinImg, x - dw / 2, cy - dh / 2, dw, dh);
      c.restore();

      c.strokeStyle = '#ffffff';
      c.lineWidth = 2;
      c.beginPath(); c.arc(x, cy, r, 0, Math.PI * 2); c.stroke();

      drawTagFixed(c, w, h, x, cy - r - 15, obj.name, color);
    } else {
      drawMapPin(c, x, y, color);
      drawTagFixed(c, w, h, x, y - 28, obj.name, color);
      rect = { cx: x - 48, cy: y - 44, cw: 96, ch: 46 };
    }
    c.restore();
    return rect;
  }

  // ---- NEW: Draw Happy Kids 3D Crowd (or Image) at Destination ----
  function drawHappyKids(c, w, h, curKm, totalKm, isEndHold, endHoldFrac, sec) {
    lastKidsRect = null;
    if (!state.kids.enabled || !state.kids.type) return;

    const remKm = Math.max(0, totalKm - curKm);
    let popAlpha = 1.0;
    let popScale = 1.0;

    if (state.kids.vis === 'arrival') {
      if (!isEndHold) return;
      popAlpha = Math.min(1, endHoldFrac * 4.0);
      const q = Math.min(1, endHoldFrac * 3.0);
      popScale = 0.7 + 0.3 * (1 - Math.pow(1 - q, 3));
    } else {
      if (!isEndHold && remKm > 1.8) return;
      if (!isEndHold) {
        const prox = 1 - remKm / 1.8;
        popAlpha = Math.min(1, prox * 2.2);
        popScale = 0.72 + prox * 0.28;
      } else {
        // Extra joyful pop when Santa arrives!
        const arrivalBoost = 1 + Math.min(1, endHoldFrac * 2.5) * 0.16;
        popScale = arrivalBoost;
      }
    }

    const kLat = Number.isFinite(state.kids.lat) ? state.kids.lat : state.end.lat;
    const kLng = Number.isFinite(state.kids.lng) ? state.kids.lng : state.end.lng;
    const pt = map.project([kLng, kLat]);
    const kx = pt.x + (state.kids.offX || 0);
    const ky = pt.y + (state.kids.offY || 0);

    if (kx < -160 || kx > w + 160 || ky < -160 || ky > h + 160) return;

    const baseSize = Math.round(74 * state.kids.size * popScale);
    lastKidsRect = { cx: kx - baseSize / 2, cy: ky - baseSize / 2, cw: baseSize, ch: baseSize };

    c.save();
    c.globalAlpha = popAlpha;

    // Soft celebratory glow beneath happy kids during End Hold
    if (isEndHold) {
      const glow = c.createRadialGradient(kx, ky + baseSize * 0.18, 4, kx, ky + baseSize * 0.18, baseSize * 0.48);
      glow.addColorStop(0, 'rgba(250, 204, 21, 0.42)');
      glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
      c.fillStyle = glow;
      c.beginPath(); c.arc(kx, ky + baseSize * 0.18, baseSize * 0.48, 0, Math.PI * 2); c.fill();
    }

    if (state.kids.type === 'glb' && kidsRoot) {
      const snap = renderKidsSnapshot(sec, smoothTilt);
      if (snap) {
        c.drawImage(snap, kx - baseSize / 2, ky - baseSize / 2, baseSize, baseSize);
      }
    } else if (state.kids.type === 'image' && state.kids.img) {
      const im = state.kids.img;
      const sc = baseSize / Math.max(im.naturalWidth || 1, im.naturalHeight || 1);
      const dw = (im.naturalWidth || baseSize) * sc;
      const dh = (im.naturalHeight || baseSize) * sc;
      const hop = isEndHold ? Math.abs(Math.sin(sec * 7.5)) * 10 : 0;
      c.drawImage(im, kx - dw / 2, ky - dh / 2 - hop, dw, dh);
    }
    c.restore();
  }

  function drawLandmarks(c, w, h, vehLat, vehLng) {
    if (!state.showLandmarks) return;
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';

    state.landmarks.forEach((lm) => {
      if (!lm.name || !lm.visible) return;
      const pt = map.project([lm.lng, lm.lat]);
      if (pt.x < 10 || pt.x > w - 10 || pt.y < 58 || pt.y > h - 22) return;

      let alpha = 0.92;
      let proxScale = 1.0;

      if (state.lmVis === 'proximity' && Number.isFinite(vehLat) && Number.isFinite(vehLng)) {
        const dKm = haversineKm(vehLat, vehLng, lm.lat, lm.lng);
        if (dKm > state.lmRadiusKm) return;
        const prox = 1 - dKm / state.lmRadiusKm;
        alpha = Math.min(1, prox * 2.4);
        proxScale = 0.88 + prox * 0.22;
      }

      const fontSize = Math.round(state.lmSize * (lm.scale || 1.0) * proxScale);
      const fontSpec = `700 ${fontSize}px "${state.lmFont}", "Noto Sans Devanagari", "Inter", sans-serif`;

      c.save();
      c.globalAlpha = alpha;
      c.font = fontSpec;
      const labelTxt = lm.name;
      const tw = c.measureText(labelTxt).width;

      c.fillStyle = state.lmStyle === 'gold' ? '#facc15' : '#00e5ff';
      c.strokeStyle = 'rgba(0,0,0,0.8)';
      c.lineWidth = 1.2;
      c.beginPath(); c.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2); c.fill(); c.stroke();

      const ty = pt.y - Math.max(12, fontSize * 0.95);

      if (state.lmStyle === 'pill' || state.lmStyle === 'gold') {
        const padX = 8, padY = 4;
        const bw = tw + padX * 2;
        const bh = fontSize + padY * 2;
        c.fillStyle = state.lmStyle === 'gold' ? 'rgba(20, 14, 4, 0.86)' : 'rgba(9, 13, 22, 0.78)';
        c.strokeStyle = state.lmStyle === 'gold' ? '#facc15' : 'rgba(255,255,255,0.28)';
        c.lineWidth = 1.2;
        c.beginPath(); c.roundRect(pt.x - bw / 2, ty - bh / 2, bw, bh, 7); c.fill(); c.stroke();
        c.fillStyle = state.lmStyle === 'gold' ? '#fef08a' : state.lmColor;
        c.fillText(labelTxt, pt.x, ty + 0.5);
      } else {
        c.lineWidth = 3.2;
        c.strokeStyle = 'rgba(0, 0, 0, 0.85)';
        c.lineJoin = 'round';
        c.strokeText(labelTxt, pt.x, ty);
        c.fillStyle = state.lmColor;
        c.fillText(labelTxt, pt.x, ty);
      }
      c.restore();
    });
    c.restore();
  }

  function drawCompass(c, w, h) {
    if (state.cameraMode !== 'north' || !state.showCompass) return;
    const pad = 16;
    c.save();
    c.font = '800 13px Inter, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.shadowColor = 'rgba(0,0,0,0.85)';
    c.shadowBlur = 6;
    c.fillStyle = 'rgba(248, 250, 252, 0.46)';
    c.fillText('N', w / 2, state.showTopBar ? 70 : pad + 6);
    c.fillText('S', w / 2, h - pad - 12);
    c.fillText('W', pad + 6, h / 2);
    c.fillText('E', w - pad - 6, h / 2);
    c.restore();
  }

  // ---- UPGRADED: Full-Screen Multi-Wave Confetti, Gifts & Flowers ----
  function drawMiniGift(c, size, pal) {
    const s = size;
    c.fillStyle = pal.box;
    c.beginPath(); c.roundRect(-s / 2, -s / 2, s, s, 2.2); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.28)';
    c.lineWidth = 0.8;
    c.stroke();
    c.fillStyle = pal.rib;
    c.fillRect(-s * 0.14, -s / 2, s * 0.28, s);
    c.fillRect(-s / 2, -s * 0.14, s, s * 0.28);
    c.strokeStyle = pal.rib;
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(-s * 0.22, -s * 0.56, s * 0.19, 0, Math.PI * 2);
    c.arc(s * 0.22, -s * 0.56, s * 0.19, 0, Math.PI * 2);
    c.stroke();
  }

  function drawFlower(c, r, petalColor) {
    c.fillStyle = petalColor;
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI * 2) / 5;
      c.beginPath();
      c.ellipse(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * 0.44, r * 0.28, a, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#fef08a';
    c.beginPath(); c.arc(0, 0, r * 0.27, 0, Math.PI * 2); c.fill();
  }

  function drawSparkleStar(c, r, color) {
    c.fillStyle = color;
    c.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const rad = k % 2 === 0 ? r : r * 0.35;
      if (k === 0) c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    c.closePath();
    c.fill();
  }

  function drawPetal(c, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(0, 0, r * 0.74, r * 0.38, 0, 0, Math.PI * 2);
    c.fill();
  }

  function renderConfettiParticle(c, px, py, rot, flip, size, kind, idx) {
    c.save();
    c.translate(px, py);
    c.rotate(rot);

    if (kind === 'gift') {
      drawMiniGift(c, size * 1.28, GIFT_PALETTES[idx % GIFT_PALETTES.length]);
    } else if (kind === 'flower') {
      drawFlower(c, size * 0.78, FLOWER_COLORS[idx % FLOWER_COLORS.length]);
    } else if (kind === 'petal') {
      c.scale(1, Math.max(0.28, Math.abs(Math.cos(flip))));
      drawPetal(c, size * 0.78, FLOWER_COLORS[idx % FLOWER_COLORS.length]);
    } else if (kind === 'star') {
      drawSparkleStar(c, size * 0.70, idx % 2 === 0 ? '#fef08a' : '#ffffff');
    } else {
      const scaleY = Math.max(0.22, Math.abs(Math.cos(flip)));
      c.scale(1, scaleY);
      const colA = CONFETTI_COLORS[idx % CONFETTI_COLORS.length];
      const colB = CONFETTI_COLORS[(idx + 2) % CONFETTI_COLORS.length];
      const grad = c.createLinearGradient(-size / 2, 0, size / 2, 0);
      grad.addColorStop(0, colA);
      grad.addColorStop(0.5, '#ffffff');
      grad.addColorStop(1, colB);
      c.fillStyle = grad;
      c.fillRect(-size / 2, -size * 0.3, size, size * 0.6);
    }
    c.restore();
  }

  function pickParticleKind(i) {
    if (state.confettiTheme === 'flowers_gold') {
      const m = i % 10;
      if (m < 4) return 'flower';
      if (m < 7) return 'petal';
      if (m < 9) return 'foil';
      return 'star';
    }
    if (state.confettiTheme === 'neon_party') {
      const m = i % 10;
      if (m < 6) return 'foil';
      if (m < 9) return 'star';
      return 'gift';
    }
    // festive_deluxe: Rich mix of Gifts + Flowers + Petals + Gradient Foil + Stars
    const m = i % 10;
    if (m < 2) return 'gift';
    if (m < 4) return 'flower';
    if (m < 6) return 'petal';
    if (m < 8) return 'foil';
    return 'star';
  }

  function drawSingleConfettiWave(c, cx, cy, waveAge, isBig, w, h, waveIdx) {
    const dur = isBig ? 2.9 : 1.35;
    if (waveAge < 0 || waveAge > dur) return;
    const t = waveAge / dur;
    const alpha = Math.max(0, 1 - Math.pow(t, 2.5));
    const seedBase = waveIdx * 517;

    c.save();

    // Expanding Golden Glow Ring on wave launch
    if (isBig && waveAge < 0.75) {
      const rp = waveAge / 0.75;
      c.save();
      c.globalAlpha = (1 - rp) * 0.55;
      const g = c.createRadialGradient(cx, cy, 4, cx, cy, 22 + rp * 130);
      g.addColorStop(0, 'rgba(250, 204, 21, 0.75)');
      g.addColorStop(0.55, 'rgba(0, 229, 255, 0.35)');
      g.addColorStop(1, 'rgba(250, 204, 21, 0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(cx, cy, 22 + rp * 130, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    // 1. Center Destination Burst
    c.globalAlpha = alpha;
    const centerCount = isBig ? 64 : 34;
    for (let i = 0; i < centerCount; i++) {
      const idx = seedBase + i;
      const seed = (idx + 1) * 137.508;
      const angle = (seed % 360) * (Math.PI / 180);
      const speed = (isBig ? 120 : 58) + ((idx * 41) % (isBig ? 240 : 88));
      const drag = 1 - Math.exp(-2.0 * waveAge);
      const sway = Math.sin(waveAge * (3.5 + (i % 4)) + seed) * (isBig ? 18 : 6) * t;
      const px = cx + Math.cos(angle) * speed * drag * 0.9 + sway;
      const py = cy + Math.sin(angle) * speed * drag * 0.9 - (isBig ? 135 : 48) * drag + (isBig ? 260 : 105) * t * t;
      const rot = seed + waveAge * (i % 2 === 0 ? 5.2 : -5.2);
      const flip = seed + waveAge * (6.2 + (i % 5));
      const size = isBig ? (11 + (i % 5) * 1.6) : 8.5;
      const kind = isBig ? pickParticleKind(idx) : (i % 4 === 0 ? 'star' : 'foil');
      renderConfettiParticle(c, px, py, rot, flip, size, kind, idx);
    }

    // 2. Dual Side Cannons (Bottom-Left + Bottom-Right firing high across ENTIRE screen!)
    if (isBig) {
      const cannons = [
        { ox: -4, oy: h * 0.88, dirX: 1 },
        { ox: w + 4, oy: h * 0.88, dirX: -1 }
      ];
      cannons.forEach((cn, cIdx) => {
        const perCannon = 48;
        for (let i = 0; i < perCannon; i++) {
          const idx = seedBase + cIdx * 100 + i;
          const seed = (idx + 7) * 97.31;
          const spreadDeg = 28 + ((i * 31) % 54);
          const rad = toRad(spreadDeg);
          const v0 = (Math.max(w, h) * 0.56) + ((i * 59) % Math.round(Math.max(w, h) * 0.55));
          const vx = Math.cos(rad) * v0 * cn.dirX;
          const vy = -Math.sin(rad) * v0 * 1.18;
          const drag = (1 - Math.exp(-1.55 * waveAge)) / 1.55;
          const sway = Math.sin(waveAge * (3.1 + (i % 5)) + seed) * 20 * t;

          const px = cn.ox + vx * drag + sway;
          const py = cn.oy + vy * drag + 280 * t * t;
          if (px < -35 || px > w + 35 || py < -35 || py > h + 35) continue;

          const rot = seed + waveAge * (i % 2 === 0 ? 4.5 : -4.5);
          const flip = seed + waveAge * (5.8 + (i % 5));
          const size = 11.5 + (i % 5) * 1.6;
          renderConfettiParticle(c, px, py, rot, flip, size, pickParticleKind(idx), idx);
        }
      });

      // 3. Top Full-Width Gift & Flower Shower (Fills upper & middle screen!)
      const topCount = 44;
      for (let i = 0; i < topCount; i++) {
        const idx = seedBase + 300 + i;
        const seed = (idx + 13) * 73.19;
        const startX = ((seed * 17) % 100) / 100 * w;
        const fallSpeed = (h * 0.34) + ((i * 47) % Math.round(h * 0.38));
        const sway = Math.sin(waveAge * (2.6 + (i % 4)) + seed) * 24;
        const px = startX + sway;
        const py = -16 + fallSpeed * waveAge;
        if (py > h + 30) continue;

        const rot = seed + waveAge * (i % 2 === 0 ? 3.2 : -3.2);
        const flip = seed + waveAge * (4.5 + (i % 4));
        const size = 11 + (i % 5) * 1.5;
        renderConfettiParticle(c, px, py, rot, flip, size, pickParticleKind(idx), idx);
      }
    }

    c.restore();
  }

  function drawConfettiBurst(c, cx, cy, ageSec, isBig = false, w = 400, h = 700) {
    if (ageSec < 0) return;
    if (!isBig) {
      drawSingleConfettiWave(c, cx, cy, ageSec, false, w, h, 0);
      return;
    }
    // Continuous multi-wave celebration throughout the ENTIRE End Hold!
    const waveInterval = 1.15;
    const maxWaves = Math.max(2, Math.ceil((state.endHoldSec + 0.5) / waveInterval));
    for (let wIdx = 0; wIdx < maxWaves; wIdx++) {
      const wAge = ageSec - wIdx * waveInterval;
      if (wAge >= 0 && wAge <= 2.95) {
        drawSingleConfettiWave(c, cx, cy, wAge, true, w, h, wIdx);
      }
    }
  }

  function getBoardPalette(color) {
    if (color === 'yellow') return { bg: '#facc15', border: '#111827', text: '#090d16', pole: true, dot: '#facc15' };
    if (color === 'blue') return { bg: '#1d4ed8', border: '#f8fafc', text: '#ffffff', pole: true, dot: '#3b82f6' };
    if (color === 'red') return { bg: '#b91c1c', border: '#f8fafc', text: '#ffffff', pole: true, dot: '#ef4444' };
    if (color === 'pill') return { bg: 'rgba(9,13,22,0.9)', border: '#22c55e', text: '#ffffff', pole: false, dot: '#22c55e' };
    return { bg: '#166534', border: '#f8fafc', text: '#ffffff', pole: true, dot: '#22c55e' };
  }

  function drawStopBoardFixed(c, w, h, x, y, name, color, distKm, isPassed) {
    if (!name || x < -30 || x > w + 30 || y < -10 || y > h + 40) return;
    const maxVisKm = Math.max(3.0, (state.routeTable?.totalKm || 20) * 0.25);
    if (distKm > maxVisKm) return;
    const prox = Math.max(0, 1 - distKm / maxVisKm);
    const scale = isPassed ? Math.max(0.65, 1.0 - (1 - prox) * 0.35) : (0.72 + prox * 0.44);
    const pal = getBoardPalette(color || 'green');

    c.save();
    const fs = Math.round(12 * scale);
    c.font = `800 ${fs}px "Noto Sans Devanagari", "Inter", sans-serif`;
    const bw = Math.min(w * 0.62, c.measureText(name).width + 20 * scale);
    const bh = Math.round(25 * scale);
    const poleH = Math.round(18 * scale);

    const bx = x - bw / 2;
    const by = y - poleH - bh;

    if (pal.pole) {
      c.strokeStyle = '#cbd5e1';
      c.lineWidth = Math.max(1.5, 2 * scale);
      c.beginPath();
      c.moveTo(bx + bw * 0.24, by + bh);
      c.lineTo(bx + bw * 0.24, y);
      c.moveTo(bx + bw * 0.76, by + bh);
      c.lineTo(bx + bw * 0.76, y);
      c.stroke();
    }

    c.fillStyle = pal.bg;
    c.strokeStyle = pal.border;
    c.lineWidth = Math.max(1.2, 1.8 * scale);
    c.beginPath(); c.roundRect(bx, by, bw, bh, 5 * scale); c.fill(); c.stroke();

    c.fillStyle = pal.text;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(name, bx + bw / 2, by + bh / 2 + 0.5, bw - 8);
    c.restore();
  }

  function getClipRect(w, h, clip, iw, ih) {
    const cw = Math.round(w * (clip.sizePct / 100));
    const aspect = ih / Math.max(1, iw);
    const ch = Math.min(Math.round(h * 0.62), Math.round(cw * Math.max(0.5, Math.min(1.2, aspect))));
    let cx = Math.round((w * (clip.xPct / 100)) - cw / 2);
    let cy = Math.round((h * (clip.yPct / 100)) - ch / 2);
    cx = Math.max(6, Math.min(w - cw - 6, cx));
    cy = Math.max(6, Math.min(h - ch - 6, cy));
    return { cx, cy, cw, ch };
  }

  function drawSantaIcon(c, phase) {
    const legSwing = Math.sin(phase * 2.2) * 5;
    c.fillStyle = 'rgba(0,0,0,0.42)';
    c.beginPath(); c.ellipse(0, 4, 14, 16, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111827';
    c.beginPath(); c.ellipse(-6, 5 + legSwing, 4, 6, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(6, 5 - legSwing, 4, 6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#dc2626'; c.strokeStyle = '#ffffff'; c.lineWidth = 2;
    c.beginPath(); c.ellipse(0, 0, 14, 10, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#92400e'; c.strokeStyle = '#facc15'; c.lineWidth = 1.2;
    c.beginPath(); c.ellipse(0, 9, 9, 6.5, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#ef4444';
    c.beginPath(); c.moveTo(-7, -3); c.lineTo(7, -3); c.lineTo(2, 12); c.closePath(); c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(2, 13, 3.2, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(0, -10, 6, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#f8fafc'; c.beginPath(); c.roundRect(-8, -7, 16, 4.5, 2.5); c.fill();
  }

  function drawRunnerIcon(c, phase) {
    const leg = Math.sin(phase * 2.6) * 6.5;
    const arm = -Math.sin(phase * 2.6) * 5;
    c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(0, 4, 11, 13, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0f172a';
    c.beginPath(); c.ellipse(-4.5, 4 + leg, 3.2, 5.5, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(4.5, 4 - leg, 3.2, 5.5, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#f59e0b';
    c.beginPath(); c.roundRect(-11.5, -6 + arm * 0.5, 4, 10, 2); c.fill();
    c.beginPath(); c.roundRect(7.5, -6 - arm * 0.5, 4, 10, 2); c.fill();
    c.fillStyle = '#2563eb'; c.strokeStyle = '#ffffff'; c.lineWidth = 1.5;
    c.beginPath(); c.ellipse(0, -1, 9, 7, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#fde68a'; c.beginPath(); c.arc(0, -7, 5, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#1e293b'; c.beginPath(); c.arc(0, -6.2, 4.6, 0, Math.PI, false); c.fill();
  }

  function drawBusIcon(c, braking) {
    c.fillStyle = 'rgba(0,0,0,0.48)'; c.beginPath(); c.roundRect(-14, -30, 28, 60, 7); c.fill();
    c.fillStyle = '#0f172a';
    c.fillRect(-14.5, -22, 3, 9); c.fillRect(11.5, -22, 3, 9);
    c.fillRect(-14.5, 13, 3, 9); c.fillRect(11.5, 13, 3, 9);
    c.fillStyle = '#f59e0b'; c.strokeStyle = '#1e293b'; c.lineWidth = 1.5;
    c.beginPath(); c.roundRect(-12, -31, 24, 62, 5); c.fill(); c.stroke();
    c.fillStyle = '#fef3c7'; c.beginPath(); c.roundRect(-8, -14, 16, 28, 3); c.fill();
    c.fillStyle = '#0f172a'; c.beginPath(); c.roundRect(-10, -29, 20, 8, 2); c.fill();
    c.fillStyle = '#fef08a'; c.fillRect(-9.5, -31.5, 5, 2.2); c.fillRect(4.5, -31.5, 5, 2.2);
    if (braking) {
      c.save(); c.shadowColor = '#ef4444'; c.shadowBlur = 12; c.fillStyle = '#ff2222';
      c.fillRect(-9.5, 29.5, 5.5, 3); c.fillRect(4, 29.5, 5.5, 3); c.restore();
    }
  }

  function drawCycleIcon(c, phase) {
    const pedal = Math.sin(phase * 3.0) * 3;
    c.fillStyle = 'rgba(0,0,0,0.38)'; c.beginPath(); c.ellipse(0, 2, 7, 16, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0f172a';
    c.beginPath(); c.roundRect(-2.2, -16, 4.4, 9, 2); c.fill();
    c.beginPath(); c.roundRect(-2.2, 7, 4.4, 9, 2); c.fill();
    c.strokeStyle = '#cbd5e1'; c.lineWidth = 2.4;
    c.beginPath(); c.moveTo(-10, -8); c.lineTo(10, -8); c.stroke();
    c.fillStyle = '#10b981'; c.beginPath(); c.ellipse(0, 1 + pedal * 0.3, 6.5, 7, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#f97316'; c.strokeStyle = '#fff'; c.lineWidth = 1.2;
    c.beginPath(); c.arc(0, -3, 4.5, 0, Math.PI * 2); c.fill(); c.stroke();
  }

  function drawVehicleSprite(c, x, y, ang, scale = 1, braking = false, sec = 0, hookFx = null) {
    const s = scale * state.carSize;
    const hx = hookFx ? hookFx.offX : 0;
    const hy = hookFx ? hookFx.offY : 0;
    const hsx = hookFx ? hookFx.scaleX : 1;
    const hsy = hookFx ? hookFx.scaleY : 1;
    const hRot = hookFx ? hookFx.extraRot : 0;
    const hAlpha = hookFx ? hookFx.alpha : 1;

    if (hookFx && hookFx.active) {
      drawHookUnderFx(c, x, y, hookFx);
    }

    if (state.vehicle === 'custom' && state.customType === 'glb' && glbRoot) {
      const snap = renderGlbSnapshot(ang + hRot, sec, smoothTilt);
      if (snap) {
        const size = Math.round(70 * s);
        c.save();
        c.globalAlpha = hAlpha;
        c.translate(x + hx, y + hy);
        c.scale(hsx, hsy);
        c.drawImage(snap, -size / 2, -size / 2, size, size);
        c.restore();
      }
      return;
    }

    const tiltRatio = Math.max(0, Math.min(1, smoothTilt / 70));
    const squashY = 1 - tiltRatio * 0.22;

    c.save();
    c.globalAlpha = hAlpha;
    c.translate(x + hx, y + hy);
    c.rotate(ang + hRot);
    c.scale(s * hsx, s * squashY * hsy);

    if (state.vehicle === 'custom' && state.customType === 'image' && state.customVehImg) {
      const im = state.customVehImg;
      const maxDim = 48;
      const sc = maxDim / Math.max(im.naturalWidth || 1, im.naturalHeight || 1);
      const dw = (im.naturalWidth || 48) * sc;
      const dh = (im.naturalHeight || 48) * sc;
      c.drawImage(im, -dw / 2, -dh / 2, dw, dh);
      c.restore();
      return;
    }

    if (state.vehicle === 'santa') { drawSantaIcon(c, animPhase); c.restore(); return; }
    if (state.vehicle === 'runner') { drawRunnerIcon(c, animPhase); c.restore(); return; }
    if (state.vehicle === 'bus') { drawBusIcon(c, braking); c.restore(); return; }
    if (state.vehicle === 'cycle') { drawCycleIcon(c, animPhase); c.restore(); return; }

    c.fillStyle = 'rgba(0,0,0,0.48)';
    c.beginPath(); c.roundRect(-12, -21 + tiltRatio * 4, 24, 46, 7); c.fill();
    c.fillStyle = '#0f172a';
    c.fillRect(-12.5, 9, 3, 8); c.fillRect(9.5, 9, 3, 8);
    const steerAng = Math.max(-0.35, Math.min(0.35, wheelSteer * 1.8));
    [-11, 11].forEach((wx) => {
      c.save(); c.translate(wx, -13); c.rotate(steerAng);
      c.fillStyle = '#0f172a'; c.fillRect(-1.6, -4, 3.2, 8); c.restore();
    });
    c.fillStyle = '#ffffff'; c.strokeStyle = '#334155'; c.lineWidth = 1.4;
    c.beginPath(); c.roundRect(-10.5, -22, 21, 44, 6); c.fill(); c.stroke();
    c.fillStyle = '#0f172a'; c.beginPath(); c.roundRect(-7.5, -10, 15, 22, 3); c.fill();
    c.fillStyle = '#f1f5f9'; c.beginPath(); c.roundRect(-6.5, -3, 13, 11, 2); c.fill();
    c.fillStyle = '#fef08a'; c.fillRect(-8, -21.5, 4.5, 2.2); c.fillRect(3.5, -21.5, 4.5, 2.2);
    if (braking) {
      c.save(); c.shadowColor = '#ef4444'; c.shadowBlur = 12; c.fillStyle = '#ff1f1f';
      c.fillRect(-8.5, 20.5, 5, 2.8); c.fillRect(3.5, 20.5, 5, 2.8); c.restore();
    }
    if (state.santaOnCar) {
      c.save(); c.translate(0, 1); c.scale(0.62, 0.62);
      drawSantaIcon(c, animPhase * 0.6); c.restore();
    }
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

  function drawOverlayOn(c, w, h, mapCanvas, carX, carY, ang, curKm, totalKm, driveFrac, spdFactor, curSec, driveSec, isEndHold, endHoldFrac, activeClip, clipLocalSec, clipSlotSec, includeAttribution, vehLat, vehLng, hookFx) {
    c.clearRect(0, 0, w, h);
    lastClipRect = null;
    lastStartPinRect = null;
    lastEndPinRect = null;
    lastKidsRect = null;

    const braking = !hookFx?.active && spdFactor < 0.70;
    const hasMedia = Boolean(activeClip && (activeClip.videoEl || activeClip.imgEl));
    const fadeSec = 0.22;
    let alpha = 0;
    let videoFinished = false;

    if (hasMedia) {
      if (activeClip.type === 'video' && activeClip.mediaDurSec > 0 && clipLocalSec > activeClip.mediaDurSec) {
        videoFinished = true;
      } else {
        const fadeIn = Math.min(1, clipLocalSec / fadeSec);
        const effEnd = (activeClip.type === 'video' && activeClip.mediaDurSec > 0)
          ? Math.min(clipSlotSec, activeClip.mediaDurSec)
          : clipSlotSec;
        const fadeOut = Math.min(1, Math.max(0, (effEnd - clipLocalSec) / fadeSec));
        alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
      }
    }

    const isPipSwap = Boolean(hasMedia && !videoFinished && alpha > 0.02 && activeClip.position === 'pip_full');

    if (!isPipSwap) {
      drawLandmarks(c, w, h, vehLat, vehLng);

      // End Finale Santa/Object Scale Boost!
      const endEase = isEndHold ? (1 - Math.pow(1 - Math.min(1, endHoldFrac * 2.2), 3)) : 0;
      const vehScale = 1.0 + endEase * (state.endSantaScale - 1.0);

      // Draw Happy Kids 3D Crowd at Destination!
      drawHappyKids(c, w, h, curKm, totalKm, isEndHold, endHoldFrac, curSec);

      drawVehicleSprite(c, carX, carY, ang, vehScale, braking, curSec, hookFx);

      const sPt = map.project([state.start.lng, state.start.lat]);
      const ePt = map.project([state.end.lng, state.end.lat]);
      lastStartPinRect = drawPhotoPin(c, w, h, sPt.x, sPt.y, state.start, '#22c55e');
      lastEndPinRect = drawPhotoPin(c, w, h, ePt.x, ePt.y, state.end, '#ef4444');

      state.stops.forEach((st) => {
        if (!st.name) return;
        let pt;
        if (Number.isFinite(st.lat) && Number.isFinite(st.lng)) {
          pt = map.project([st.lng, st.lat]);
        } else {
          const sp = sampleAt(state.routeTable, st.km);
          pt = map.project([sp.lng, sp.lat]);
        }
        const passed = curKm >= st.km;
        drawStopBoardFixed(c, w, h, pt.x, pt.y, st.name, st.color, Math.abs(st.km - curKm), passed);

        if (st.confetti && passed) {
          if (stopPassTimes[st.id] === undefined) stopPassTimes[st.id] = curSec;
          const age = curSec - stopPassTimes[st.id];
          if (age >= 0 && age <= 1.35) drawConfettiBurst(c, pt.x, pt.y - 26, age, false, w, h);
        }
      });

      if (state.showEndConfetti && driveSec >= state.durationSec - 0.1) {
        drawConfettiBurst(c, ePt.x, ePt.y - 30, driveSec - (state.durationSec - 0.1), true, w, h);
      }
    }

    if (hasMedia && !videoFinished && alpha > 0.01) {
      const el = activeClip.videoEl || activeClip.imgEl;
      const iw = el.videoWidth || el.naturalWidth || el.width;
      const ih = el.videoHeight || el.naturalHeight || el.height;
      if (iw && ih) {
        if (isPipSwap) {
          c.save();
          c.fillStyle = '#070b14';
          c.fillRect(-4, -4, w + 8, h + 8);
          c.globalAlpha = 1;
          const zoomPush = activeClip.type === 'image' ? (1.0 + Math.min(1, clipLocalSec / Math.max(1, clipSlotSec)) * 0.07) : 1.0;
          const sc = Math.max((w + 8) / iw, (h + 8) / ih) * zoomPush;
          const dw = iw * sc, dh = ih * sc;
          c.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);

          const pw = Math.round(w * 0.30);
          const ph = Math.round(h * 0.24);
          const pad = 16;
          let px = w - pw - pad, py = h - ph - pad - 22;
          if (activeClip.pipCorner === 'bl') { px = pad; py = h - ph - pad - 22; }
          else if (activeClip.pipCorner === 'tr') { px = w - pw - pad; py = state.showTopBar ? 62 : pad + 14; }
          else if (activeClip.pipCorner === 'tl') { px = pad; py = state.showTopBar ? 62 : pad + 14; }

          c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = 16;
          c.beginPath(); c.roundRect(px, py, pw, ph, 10); c.fillStyle = '#090d16'; c.fill();
          c.shadowBlur = 0;

          c.save();
          c.beginPath(); c.roundRect(px, py, pw, ph, 10); c.clip();
          c.drawImage(mapCanvas, px, py, pw, ph);

          state.stops.forEach((st) => {
            const sp = sampleAt(state.routeTable, st.km);
            const spt = map.project([sp.lng, sp.lat]);
            const mx = px + pw * (spt.x / w);
            const my = py + ph * (spt.y / h);
            if (mx >= px && mx <= px + pw && my >= py && my <= py + ph) {
              c.fillStyle = getBoardPalette(st.color).dot;
              c.strokeStyle = '#fff';
              c.lineWidth = 1;
              c.beginPath(); c.arc(mx, my, 3.8, 0, Math.PI * 2); c.fill(); c.stroke();
            }
          });

          drawVehicleSprite(c, px + pw * (carX / w), py + ph * (carY / h), ang, 0.45, braking, curSec, null);
          c.restore();

          c.strokeStyle = '#00e5ff'; c.lineWidth = 2;
          c.beginPath(); c.roundRect(px, py, pw, ph, 10); c.stroke();
          c.restore();
        } else {
          const { cx, cy, cw, ch } = getClipRect(w, h, activeClip, iw, ih);
          lastClipRect = { clip: activeClip, cx, cy, cw, ch };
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
    drawTopDistanceBar(c, w, curKm, totalKm, driveFrac);
    drawEndSummaryCard(c, w, h, endHoldFrac, totalKm);

    if (!exporting && (lastClipRect || lastSummaryRect || lastKidsRect)) {
      $('drag-pill').classList.remove('hidden');
    } else {
      $('drag-pill').classList.add('hidden');
    }

    if (includeAttribution) {
      c.save();
      c.font = '400 7.5px Inter, sans-serif';
      c.fillStyle = 'rgba(255,255,255,0.44)';
      c.shadowColor = 'rgba(0,0,0,0.85)';
      c.shadowBlur = 2;
      c.textAlign = 'right';
      c.textBaseline = 'bottom';
      c.fillText('Imagery © Esri', w - 10, h - 8);
      c.restore();
    }

    drawFlowingWaveBorder(c, w, h, curSec);
  }

  function findActiveClip(km) {
    for (const cl of state.clips) {
      if (cl.url && km >= cl.startKm && km <= cl.endKm) {
        const rangeKm = Math.max(0.05, cl.endKm - cl.startKm);
        const totalKm = state.routeTable ? state.routeTable.totalKm : 27;
        const clipSlotSec = (rangeKm / totalKm) * state.durationSec;
        const clipLocalSec = ((km - cl.startKm) / totalKm) * state.durationSec;
        return { clip: cl, clipLocalSec, clipSlotSec };
      }
    }
    return { clip: null, clipLocalSec: 0, clipSlotSec: 0 };
  }

  function renderAtSec(sec, instant = false, dtHint = 0.033) {
    const tbl = state.routeTable;
    if (!tbl) return { activeClip: null, clipLocalSec: 0 };

    const hookDur = getHookDurationSec();
    const isHook = hookDur > 0 && sec < hookDur;
    const hookFrac = isHook ? Math.min(1, Math.max(0, sec / hookDur)) : 1;
    const hookFx = computeHookFx(isHook, hookFrac);

    const driveSec = Math.max(0, sec - hookDur);
    const isEndHold = driveSec > state.durationSec;
    const endHoldFrac = isEndHold && state.endHoldSec > 0
      ? Math.min(1, (driveSec - state.durationSec) / state.endHoldSec)
      : 0;
    const timeFrac = Math.min(1, Math.max(0, driveSec / state.durationSec));
    const { distFrac: driveFrac, speedFactor } = isHook
      ? { distFrac: 0, speedFactor: 0 }
      : mapTimeToDistAndSpeed(timeFrac);
    curSpeedFactor = (isEndHold || isHook) ? 0 : speedFactor;
    animPhase += dtHint * (isHook ? 2.5 : (1.2 + curSpeedFactor * 4.5));

    const km = driveFrac * tbl.totalKm;

    state.stops.forEach((st) => {
      if (km < st.km && stopPassTimes[st.id] !== undefined) delete stopPassTimes[st.id];
    });

    const s = sampleAt(tbl, km);
    const ahead = sampleAt(tbl, Math.min(tbl.totalKm, km + 0.05));
    const { clip: activeClip, clipLocalSec, clipSlotSec } = (isEndHold || isHook)
      ? { clip: null, clipLocalSec: 0, clipSlotSec: 0 }
      : findActiveClip(km);

    const kZoom = 1 - Math.exp(-3.4 * dtHint);
    const kBear = 1 - Math.exp(-2.2 * dtHint);

    const targetZoom = getDynamicZoom(km, activeClip, isEndHold, endHoldFrac, hookFx);
    smoothZoom = (instant || isHook || isEndHold) ? targetZoom : smoothZoom + (targetZoom - smoothZoom) * kZoom;

    const targetTilt = Math.min(70, state.tilt + (hookFx.active ? hookFx.tiltAdd : 0));
    smoothTilt = (instant || isHook) ? targetTilt : smoothTilt + (targetTilt - smoothTilt) * kZoom;

    const targetBearing = state.cameraMode === 'north' ? 0 : getLookAheadBearing(tbl, km);
    smoothBearing = instant ? targetBearing : lerpAngle(smoothBearing, targetBearing, kBear);

    const vh = $('map').clientHeight || 640;
    const shiftDownPx = Math.round(vh * ((state.carOffsetPct - 50) / 100));

    map.jumpTo({
      center: [s.lng, s.lat],
      zoom: smoothZoom,
      pitch: smoothTilt,
      bearing: smoothBearing,
      padding: { top: shiftDownPx * 2, bottom: 0, left: 0, right: 0 }
    });

    if (map.getSource('route-done')) {
      map.getSource('route-done').setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: sliceCoords(tbl, km) },
        properties: {}
      });
    }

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
      wheelSteer = 0;
    } else {
      let diff = rawAng - smoothAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      wheelSteer = wheelSteer * 0.7 + diff * 0.3;
      smoothAngle += diff * (1 - Math.exp(-8.0 * dtHint));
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
      driveFrac,
      curSpeedFactor,
      sec,
      driveSec,
      isEndHold,
      endHoldFrac,
      activeClip,
      clipLocalSec,
      clipSlotSec,
      exporting,
      s.lat,
      s.lng,
      hookFx
    );

    const totalSec = getTotalTimelineSec();
    $('scrubber').value = Math.round((sec / totalSec) * 1000);
    $('prog-text').textContent = `${sec.toFixed(1)}s / ${totalSec.toFixed(1)}s`;
    return { activeClip, clipLocalSec };
  }

  function loop(ts) {
    if (!playing || exporting) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0.004, (ts - lastTs) / 1000));
    lastTs = ts;
    const totalSec = getTotalTimelineSec();
    elapsedSec = Math.min(totalSec, elapsedSec + dt);
    renderAtSec(elapsedSec, false, dt);
    if (elapsedSec >= totalSec) {
      playing = false;
      $('btn-play').textContent = '▶ Play';
      syncInteractiveMarkers();
      return;
    }
    rafId = requestAnimationFrame(loop);
  }

  // ---- Non-blocking Preview Dragging (Summary, Clip, Happy Kids, Start/End Photo Pins) ----
  function hitTest(r, mx, my) {
    return r && mx >= r.cx && mx <= r.cx + r.cw && my >= r.cy && my <= r.cy + r.ch;
  }

  frame.addEventListener('mousedown', (e) => {
    if (exporting) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (hitTest(lastSummaryRect, mx, my)) {
      dragTarget = 'summary';
      dragOffsetX = mx - (lastSummaryRect.cx + lastSummaryRect.cw / 2);
      dragOffsetY = my - (lastSummaryRect.cy + lastSummaryRect.ch / 2);
      e.stopPropagation(); e.preventDefault();
      return;
    }
    if (hitTest(lastClipRect, mx, my)) {
      dragTarget = 'clip';
      dragOffsetX = mx - (lastClipRect.cx + lastClipRect.cw / 2);
      dragOffsetY = my - (lastClipRect.cy + lastClipRect.ch / 2);
      lastClipRect.clip.position = 'custom';
      e.stopPropagation(); e.preventDefault();
      return;
    }
    if (hitTest(lastKidsRect, mx, my)) {
      dragTarget = 'kids';
      dragOffsetX = mx - state.kids.offX;
      dragOffsetY = my - state.kids.offY;
      e.stopPropagation(); e.preventDefault();
      return;
    }
    if (hitTest(lastEndPinRect, mx, my)) {
      dragTarget = 'endPin';
      dragOffsetX = mx - state.end.offX;
      dragOffsetY = my - state.end.offY;
      e.stopPropagation(); e.preventDefault();
      return;
    }
    if (hitTest(lastStartPinRect, mx, my)) {
      dragTarget = 'startPin';
      dragOffsetX = mx - state.start.offX;
      dragOffsetY = my - state.start.offY;
      e.stopPropagation(); e.preventDefault();
    }
  }, true);

  window.addEventListener('mousemove', (e) => {
    if (!dragTarget) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (dragTarget === 'summary') {
      state.summaryXPct = Math.max(15, Math.min(85, ((mx - dragOffsetX) / rect.width) * 100));
      state.summaryYPct = Math.max(15, Math.min(88, ((my - dragOffsetY) / rect.height) * 100));
    } else if (dragTarget === 'clip' && lastClipRect) {
      lastClipRect.clip.xPct = Math.max(10, Math.min(90, ((mx - dragOffsetX) / rect.width) * 100));
      lastClipRect.clip.yPct = Math.max(12, Math.min(88, ((my - dragOffsetY) / rect.height) * 100));
    } else if (dragTarget === 'kids') {
      state.kids.offX = Math.max(-220, Math.min(220, mx - dragOffsetX));
      state.kids.offY = Math.max(-220, Math.min(220, my - dragOffsetY));
    } else if (dragTarget === 'endPin') {
      state.end.offX = Math.max(-140, Math.min(140, mx - dragOffsetX));
      state.end.offY = Math.max(-140, Math.min(140, my - dragOffsetY));
    } else if (dragTarget === 'startPin') {
      state.start.offX = Math.max(-140, Math.min(140, mx - dragOffsetX));
      state.start.offY = Math.max(-140, Math.min(140, my - dragOffsetY));
    }
    renderAtSec(elapsedSec, true, 0.016);
  });
  window.addEventListener('mouseup', () => { dragTarget = null; });

  function refreshSpeedProfile() {
    if (state.routeTable) state.routeTable.speedProfile = buildSpeedCurve(state.routeTable);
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
      const tbl = buildTable(data.routes[0].geometry.coordinates);

      // Re-snap any stops that have explicit lat/lng onto the new route
      state.stops.forEach((st) => {
        if (Number.isFinite(st.lat) && Number.isFinite(st.lng)) {
          st.km = findNearestKmOnRoute(tbl, st.lat, st.lng);
        } else {
          const sp = sampleAt(tbl, Math.min(tbl.totalKm - 0.1, st.km));
          st.lat = sp.lat; st.lng = sp.lng;
        }
      });

      tbl.speedProfile = buildSpeedCurve(tbl);
      state.routeTable = tbl;
      stopPassTimes = {};
      $('dist-text').textContent = `दूरी: ${Math.ceil(state.routeTable.totalKm)} km`;
      addRouteLayers();
      renderStopsList();
      renderClipsList();

      const total = getTotalTimelineSec();
      $('exp-length').value = Math.ceil(total);
      updateExportButtonLabel();

      elapsedSec = 0;
      smoothZoom = state.zoom;
      smoothTilt = state.tilt;
      smoothBearing = state.cameraMode === 'north' ? 0 : getLookAheadBearing(state.routeTable, 0);
      lastTs = null;
      playing = true;
      syncInteractiveMarkers();
      $('btn-play').disabled = false;
      $('btn-replay').disabled = false;
      $('scrubber').disabled = false;
      $('btn-export').disabled = false;
      $('btn-play').textContent = '❚❚ Pause';
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(loop);
      toast('✓ Route तैयार! High-Zoom Hook + Happy Kids 3D Finale चालू!');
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

  async function exportPartialMp4() {
    if (!state.routeTable || exporting) return;
    if (typeof VideoEncoder === 'undefined' || typeof Mp4Muxer === 'undefined') {
      toast('कृपया Google Chrome या Edge इस्तेमाल करें ताकि सीधे MP4 डाउनलोड हो सके।', 4000);
      return;
    }

    updateExportButtonLabel();
    const startSec = state.expStartSec;
    const lenSec = state.expLengthSec;
    const fps = state.exportFps;
    const bitrate = fps === 60 ? 10_000_000 : 6_500_000;
    const totalFrames = Math.ceil(lenSec * fps);
    const isHoriz = state.orientation === 'horizontal';
    const dpr = 2;
    const outW = isHoriz ? 1280 : 720;
    const outH = isHoriz ? 720 : 1280;
    const cssW = outW / dpr;
    const cssH = outH / dpr;

    exporting = true;
    abortExport = false;
    playing = false;
    syncInteractiveMarkers();
    stopPassTimes = {};
    glbClockPrev = startSec;
    kidsClockPrev = startSec;
    cancelAnimationFrame(rafId);
    $('btn-export').disabled = true;
    $('btn-stop-export').classList.remove('hidden');
    $('rec-badge').classList.remove('hidden');
    $('rec-text').textContent = `Exporting ${fps}fps 0%`;
    $('exp-status').textContent = `${startSec}s से ${startSec + lenSec}s तक ${fps}fps MP4 बन रहा है...`;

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
    const fileBase = `mapstudio-step12-${state.vehicle}-${fps}fps-${startSec}s-to-${startSec + lenSec}s.mp4`;

    try {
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

      const codecs = ['avc1.64002a', 'avc1.640028', 'avc1.4d0028', 'avc1.420028'];
      let picked = null;
      for (const cd of codecs) {
        try {
          const s = await VideoEncoder.isConfigSupported({ codec: cd, width: outW, height: outH, bitrate, framerate: fps });
          if (s.supported) { picked = cd; break; }
        } catch {}
      }
      if (!picked) throw new Error('No H.264 codec supported');
      encoder.configure({ codec: picked, width: outW, height: outH, bitrate, framerate: fps });

      const frameUs = Math.round(1_000_000 / fps);
      const dtStep = 1 / fps;
      const hookDur = getHookDurationSec();

      for (let i = 0; i <= totalFrames && !failed && !abortExport; i++) {
        const curSec = startSec + i / fps;
        const driveSec = Math.max(0, curSec - hookDur);
        const timeFrac = Math.min(1, driveSec / state.durationSec);
        const { distFrac } = curSec < hookDur ? { distFrac: 0 } : mapTimeToDistAndSpeed(timeFrac);
        const preKm = distFrac * state.routeTable.totalKm;
        const preInfo = (curSec >= hookDur && driveSec <= state.durationSec) ? findActiveClip(preKm) : { clip: null, clipLocalSec: 0 };
        if (preInfo?.clip?.videoEl && preInfo.clipLocalSec <= (preInfo.clip.mediaDurSec || 999)) {
          await seekVideoExact(preInfo.clip.videoEl, preInfo.clipLocalSec);
        }

        renderAtSec(curSec, i === 0, dtStep);
        await waitTiles(140);

        compCtx.fillStyle = '#070b14';
        compCtx.fillRect(0, 0, outW, outH);
        compCtx.drawImage(mapCanvas, 0, 0, outW, outH);
        compCtx.drawImage(canvas, 0, 0, outW, outH);

        while (encoder.encodeQueueSize > 6 && !failed && !abortExport) {
          await new Promise((r) => setTimeout(r, 8));
        }

        const vf = new VideoFrame(comp, { timestamp: i * frameUs, duration: frameUs });
        encoder.encode(vf, { keyFrame: i % fps === 0 });
        vf.close();
        $('rec-text').textContent = `Exporting ${fps}fps ${Math.round((i / totalFrames) * 100)}%`;
      }

      if (abortExport) {
        try { encoder.close(); } catch {}
        $('exp-status').textContent = '⛔ Export बीच में रोक दिया गया।';
        toast('Export रद्द कर दिया गया');
      } else if (!failed) {
        await encoder.flush();
        encoder.close();
        muxer.finalize();
        downloadBlob(new Blob([muxer.target.buffer], { type: 'video/mp4' }), fileBase);
        $('exp-status').textContent = `✓ ${fps}fps MP4 डाउनलोड हो गया (${startSec}s → ${startSec + lenSec}s)!`;
        toast(`✓ ${fps}fps MP4 डाउनलोड हो गया!`);
      } else {
        throw new Error('Encode failed');
      }
    } catch {
      $('exp-status').textContent = 'MP4 Export में दिक्कत आई — Chrome में दोबारा कोशिश करें।';
    } finally {
      exporting = false;
      abortExport = false;
      frame.setAttribute('style', origFrameStyle);
      map.setPixelRatio(window.devicePixelRatio || 1);
      map.resize();
      resizeOverlay();
      syncInteractiveMarkers();
      $('btn-export').disabled = false;
      $('btn-stop-export').classList.add('hidden');
      $('rec-badge').classList.add('hidden');
      renderAtSec(elapsedSec, true, 0.033);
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

  // ---- Event Listeners ----
  $('start-pin-img').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const im = new Image();
    im.onload = () => { state.start.pinImg = im; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); toast('✓ Start Photo Pin जुड़ गया!'); };
    im.src = URL.createObjectURL(f);
  });
  $('end-pin-img').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const im = new Image();
    im.onload = () => { state.end.pinImg = im; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); toast('✓ End Photo Pin जुड़ गया!'); };
    im.src = URL.createObjectURL(f);
  });
  $('opt-pin-size').addEventListener('input', (e) => {
    state.pinSize = Number(e.target.value);
    $('val-pin-size').textContent = `${state.pinSize.toFixed(1)}x`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  // Initial Hook Controls
  $('opt-hook-mode').addEventListener('change', (e) => {
    state.hookMode = e.target.value;
    const isOff = state.hookMode === 'none';
    $('hook-sec-row').classList.toggle('disabled-row', isOff);
    $('hook-zoom-row').classList.toggle('disabled-row', isOff);
    updateExportButtonLabel();
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-hook-zoom').addEventListener('input', (e) => {
    state.startHookZoom = Number(e.target.value);
    $('val-hook-zoom').textContent = state.startHookZoom.toFixed(1);
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-hook-sec').addEventListener('input', (e) => {
    state.hookSec = Number(e.target.value);
    $('val-hook-sec').textContent = `${state.hookSec.toFixed(1)}s`;
    updateExportButtonLabel();
  });

  // Happy Kids 3D Finale Controls
  $('kids-file').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) loadKidsFile(f);
  });
  $('opt-show-kids').addEventListener('change', (e) => {
    state.kids.enabled = e.target.checked;
    syncInteractiveMarkers();
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('btn-kids-rot').addEventListener('click', () => {
    state.kids.rotOffset = (state.kids.rotOffset + Math.PI / 2) % (Math.PI * 2);
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('btn-kids-anim').addEventListener('click', () => {
    state.kids.animOn = !state.kids.animOn;
    $('btn-kids-anim').textContent = state.kids.animOn ? '▶ Anim ON' : '❚❚ Anim OFF';
    $('btn-kids-anim').classList.toggle('active', state.kids.animOn);
  });
  $('opt-kids-size').addEventListener('input', (e) => {
    state.kids.size = Number(e.target.value);
    $('val-kids-size').textContent = `${state.kids.size.toFixed(1)}x`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-kids-speed').addEventListener('input', (e) => {
    state.kids.animSpeed = Number(e.target.value);
    $('val-kids-speed').textContent = `${state.kids.animSpeed.toFixed(1)}x`;
  });
  $('opt-kids-vis').addEventListener('change', (e) => {
    state.kids.vis = e.target.value;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('kids-coords').addEventListener('change', (e) => {
    const val = e.target.value.trim();
    if (!val) {
      state.kids.lat = null; state.kids.lng = null;
      syncInteractiveMarkers();
      if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      return;
    }
    const parsed = parseCoords(val);
    if (parsed) {
      state.kids.lat = parsed.lat; state.kids.lng = parsed.lng;
      state.kids.offX = 0; state.kids.offY = 0;
      syncInteractiveMarkers();
      map.flyTo({ center: [parsed.lng, parsed.lat], zoom: Math.max(15.0, map.getZoom()), duration: 500 });
      if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      toast('✓ Happy Kids Exact Coordinates सेट हो गए!');
    } else {
      toast('सही फॉर्मेट डालें: 25.74944, 82.68494');
    }
  });
  $('btn-pick-kids').addEventListener('click', () => {
    if (playing) { playing = false; $('btn-play').textContent = '▶ Play'; cancelAnimationFrame(rafId); syncInteractiveMarkers(); }
    setPickTarget('kids');
    toast('🧒 मैप पर क्लिक करके Happy Kids की Exact जगह चुनें!');
  });
  $('btn-reset-kids-pos').addEventListener('click', () => {
    state.kids.lat = null; state.kids.lng = null;
    state.kids.offX = 52; state.kids.offY = -12;
    $('kids-coords').value = '';
    syncInteractiveMarkers();
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
    toast('Happy Kids पोज़ीशन रीसेट हो गई');
  });

  // End Finale Zoom & Santa Scale
  $('opt-endhold').addEventListener('input', (e) => {
    state.endHoldSec = Number(e.target.value);
    $('val-endhold').textContent = `${state.endHoldSec.toFixed(1)}s`;
    updateExportButtonLabel();
  });
  $('opt-end-zoom').addEventListener('input', (e) => {
    state.endZoom = Number(e.target.value);
    $('val-end-zoom').textContent = state.endZoom.toFixed(1);
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-end-santa').addEventListener('input', (e) => {
    state.endSantaScale = Number(e.target.value);
    $('val-end-santa').textContent = `${state.endSantaScale.toFixed(1)}x`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  // Border Controls
  $('opt-border-style').addEventListener('change', (e) => {
    state.borderStyle = e.target.value;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-border-width').addEventListener('input', (e) => {
    state.borderWidth = Number(e.target.value);
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  // Nearby Landmarks Controls
  $('opt-show-landmarks').addEventListener('change', (e) => {
    state.showLandmarks = e.target.checked;
    syncInteractiveMarkers();
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-dblclick-pin').addEventListener('change', (e) => {
    state.dblClickPin = e.target.checked;
    if (map) {
      if (state.dblClickPin) map.doubleClickZoom.disable();
      else map.doubleClickZoom.enable();
    }
  });
  $('btn-add-landmark').addEventListener('click', () => {
    const c = map.getCenter();
    addLandmarkAt(c.lat, c.lng, null);
  });
  $('btn-auto-landmarks').addEventListener('click', autoFetchLandmarksAlongRoute);

  $('opt-lm-font').addEventListener('change', (e) => {
    state.lmFont = e.target.value;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-lm-style').addEventListener('change', (e) => {
    state.lmStyle = e.target.value;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-lm-size').addEventListener('input', (e) => {
    state.lmSize = Number(e.target.value);
    $('val-lm-size').textContent = `${state.lmSize}px`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-lm-color').addEventListener('input', (e) => {
    state.lmColor = e.target.value;
    $('val-lm-color').textContent = state.lmColor;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-lm-vis').addEventListener('change', (e) => {
    state.lmVis = e.target.value;
    $('lm-radius-row').classList.toggle('disabled-row', state.lmVis !== 'proximity');
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-lm-radius').addEventListener('input', (e) => {
    state.lmRadiusKm = Number(e.target.value);
    $('val-lm-radius').textContent = `${state.lmRadiusKm.toFixed(1)} km`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  // Confetti Theme
  $('opt-confetti-theme').addEventListener('change', (e) => {
    state.confettiTheme = e.target.value;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  // Vehicle Buttons + GLB / 2D Custom Upload
  document.querySelectorAll('.veh-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.veh-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.vehicle = btn.dataset.veh;
      $('custom-veh-box').classList.toggle('hidden', state.vehicle !== 'custom');
      if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
    });
  });

  $('custom-veh-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      loadGlbFile(file);
    } else {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        state.customType = 'image';
        state.customVehImg = im;
        $('glb-controls').classList.add('hidden');
        $('custom-veh-name').textContent = `✓ अपलोड हो गया: ${file.name.slice(0, 24)}`;
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      };
      im.src = url;
    }
  });

  $('btn-glb-rot').addEventListener('click', () => {
    state.glbRotOffset = (state.glbRotOffset + Math.PI / 2) % (Math.PI * 2);
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('btn-glb-anim').addEventListener('click', () => {
    state.glbAnimOn = !state.glbAnimOn;
    $('btn-glb-anim').textContent = state.glbAnimOn ? '▶ Anim ON' : '❚❚ Anim OFF';
    $('btn-glb-anim').classList.toggle('active', state.glbAnimOn);
  });
  $('opt-glb-speed').addEventListener('input', (e) => {
    state.glbAnimSpeed = Number(e.target.value);
    $('val-glb-speed').textContent = `${state.glbAnimSpeed.toFixed(1)}x`;
  });

  $('opt-santa-on-car').addEventListener('change', (e) => {
    state.santaOnCar = e.target.checked;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  $('fps-30').addEventListener('click', () => {
    state.exportFps = 30;
    $('fps-30').classList.add('active');
    $('fps-60').classList.remove('active');
    updateExportButtonLabel();
  });
  $('fps-60').addEventListener('click', () => {
    state.exportFps = 60;
    $('fps-60').classList.add('active');
    $('fps-30').classList.remove('active');
    updateExportButtonLabel();
  });

  $('btn-pick-start').addEventListener('click', () => {
    setPickTarget('start');
    toast('मैप पर सिंगल क्लिक करके Start चुनें');
  });
  $('btn-pick-end').addEventListener('click', () => {
    setPickTarget('end');
    toast('मैप पर सिंगल क्लिक करके End चुनें');
  });

  $('ori-vertical').addEventListener('click', () => {
    state.orientation = 'vertical';
    $('ori-vertical').classList.add('active');
    $('ori-horizontal').classList.remove('active');
    frame.className = 'video-frame vertical';
    setTimeout(() => { map.resize(); resizeOverlay(); if (state.routeTable) renderAtSec(elapsedSec, true, 0.033); }, 60);
  });
  $('ori-horizontal').addEventListener('click', () => {
    state.orientation = 'horizontal';
    $('ori-horizontal').classList.add('active');
    $('ori-vertical').classList.remove('active');
    frame.className = 'video-frame horizontal';
    setTimeout(() => { map.resize(); resizeOverlay(); if (state.routeTable) renderAtSec(elapsedSec, true, 0.033); }, 60);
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
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-compass').addEventListener('change', (e) => {
    state.showCompass = e.target.checked;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  $('opt-top-bar').addEventListener('change', (e) => {
    state.showTopBar = e.target.checked;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-dyn-zoom').addEventListener('change', (e) => { state.dynamicZoom = e.target.checked; });
  $('opt-zoom').addEventListener('input', (e) => {
    state.zoom = Number(e.target.value);
    $('val-zoom').textContent = state.zoom.toFixed(1);
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-tilt').addEventListener('input', (e) => {
    state.tilt = Number(e.target.value);
    $('val-tilt').textContent = `${state.tilt}°`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-car-size').addEventListener('input', (e) => {
    state.carSize = Number(e.target.value);
    $('val-car-size').textContent = `${state.carSize.toFixed(1)}x`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-car-offset').addEventListener('input', (e) => {
    state.carOffsetPct = Number(e.target.value);
    $('val-car-offset').textContent = `${state.carOffsetPct}%`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-duration').addEventListener('input', (e) => {
    state.durationSec = Number(e.target.value);
    $('val-duration').textContent = `${state.durationSec}s`;
    refreshSpeedProfile();
    updateExportButtonLabel();
    renderClipsList();
  });
  $('opt-slow-start').addEventListener('change', (e) => {
    state.slowStart = e.target.checked;
    $('pickup-row').classList.toggle('disabled-row', !state.slowStart);
    refreshSpeedProfile();
  });
  $('opt-pickup').addEventListener('input', (e) => {
    state.pickupSec = Number(e.target.value);
    $('val-pickup').textContent = `${state.pickupSec.toFixed(1)}s`;
    refreshSpeedProfile();
  });
  $('opt-turn-slow').addEventListener('change', (e) => {
    state.turnSlow = e.target.checked;
    refreshSpeedProfile();
  });

  $('opt-summary').addEventListener('change', (e) => {
    state.showSummary = e.target.checked;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-end-confetti').addEventListener('change', (e) => {
    state.showEndConfetti = e.target.checked;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });
  $('summary-title').addEventListener('input', (e) => { state.summaryTitle = e.target.value; });
  $('summary-text').addEventListener('input', (e) => { state.summaryText = e.target.value; });

  $('btn-add-stop').addEventListener('click', () => {
    const total = state.routeTable ? state.routeTable.totalKm : 27;
    const km = Number(Math.min(total - 0.5, Math.max(1, (state.stops.length + 1) * (total / 4))).toFixed(1));
    let lat = null, lng = null;
    if (state.routeTable) {
      const sp = sampleAt(state.routeTable, km);
      lat = sp.lat; lng = sp.lng;
    }
    state.stops.push({ id: `s_${Date.now()}`, name: `स्टॉप ${state.stops.length + 1}`, km, lat, lng, color: 'yellow', confetti: true, action: 'pass' });
    refreshSpeedProfile();
    renderStopsList();
    syncInteractiveMarkers();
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
      xPct: 50,
      yPct: 50,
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
    if (elapsedSec >= getTotalTimelineSec()) { elapsedSec = 0; stopPassTimes = {}; }
    playing = !playing;
    lastTs = null;
    $('btn-play').textContent = playing ? '❚❚ Pause' : '▶ Play';
    syncInteractiveMarkers();
    if (playing) rafId = requestAnimationFrame(loop);
  });
  $('btn-replay').addEventListener('click', () => {
    if (!state.routeTable) return;
    elapsedSec = 0; stopPassTimes = {}; lastTs = null; playing = true;
    $('btn-play').textContent = '❚❚ Pause';
    syncInteractiveMarkers();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  });
  $('scrubber').addEventListener('input', (e) => {
    if (!state.routeTable) return;
    elapsedSec = (Number(e.target.value) / 1000) * getTotalTimelineSec();
    renderAtSec(elapsedSec, true, 0.033);
  });

  syncCompassControl();
  updateExportButtonLabel();
  initMap();
})();
