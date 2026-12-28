import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCameraDirector } from './cameraDirector.js';
import { createSoundEngine } from './soundEngine.js';
import { attachSmartSearch } from './smartSearch.js';
import {
  serializeTrip,
  listSavedTrips,
  saveTripLocal,
  deleteTripLocal,
  exportTripJsonFile,
  parseImportedTripJson
} from './projectStore.js';

(function () {
  const $ = (id) => document.getElementById(id);
  const KM_TO_MI = 0.621371;

  const REGION_PRESETS = {
    india_hi:  { lang: 'hi', unit: 'km', flag: 'IN', sumTitle: 'सफर पूरा हुआ!', totalLabel: 'कुल दूरी' },
    india_en:  { lang: 'en', unit: 'km', flag: 'IN', sumTitle: 'Journey Complete!', totalLabel: 'Total Distance' },
    us_en:     { lang: 'en', unit: 'mi', flag: 'US', sumTitle: 'Journey Complete!', totalLabel: 'Total Distance' },
    uk_en:     { lang: 'en', unit: 'mi', flag: 'GB', sumTitle: 'Journey Complete!', totalLabel: 'Total Distance' },
    global_mi: { lang: 'en', unit: 'mi', flag: 'US', sumTitle: 'Journey Complete!', totalLabel: 'Total Distance' },
    global_km: { lang: 'en', unit: 'km', flag: 'IN', sumTitle: 'Journey Complete!', totalLabel: 'Total Distance' }
  };

  const state = {
    activeStep: 1,
    activeTab: 'route',
    region: 'india_hi',
    unit: 'km',                // 'km' | 'mi'
    lang: 'hi',                // 'hi' | 'en'

    // Country Flag (Top-Left below Header)
    showFlag: true,
    flagCountry: 'IN',         // 'IN'|'US'|'GB'|'CA'|'AU'|'FR'|'DE'|'JP'|'custom'
    flagSize: 1.0,
    flagPos: 'tl',             // 'tl'|'tr'|'bl'|'custom'
    flagXPct: 12,
    flagYPct: 20,
    flagCustom: null,          // { type:'glb'|'image', scene, root, mixer, img, clockPrev }
    routeMode: 'road',         // 'road'|'train'|'flight'
    trainCoaches: 6,
    soundProfile: 'auto',      // 'auto'|'car'|'bike'|'horse'|'train'|'flight'|'off'
    soundVol: 0.72,
    eventSfx: true,
    envMode: 'day',            // 'day'|'night'|'snow'|'morph'
    speedRamp: false,
    showStopFacts: false,

    // Gemini AI Local Config
    geminiKey: localStorage.getItem('mapstudio_gemini_key') || '',
    geminiModel: localStorage.getItem('mapstudio_gemini_model') || 'gemini-2.5-flash',

    // Header Title & Position Controls
    headerTitle: '',           // Empty => Auto "Start ➔ End"
    headerGrad: 'royal_gold',  // 'royal_gold'|'cyan_gold'|'sunset_fire'|'emerald_gold'|'pure_white'|'custom'
    headerColor: '#facc15',
    headerSize: 15,
    headerGap: 18,             // Vertical gap (px) between Title and Car Track
    headerXPct: 50,
    headerYPx: 10,
    headerUnlocked: false,

    start: { lat: 25.74944, lng: 82.68494, name: 'जौनपुर शाही पुल', pinImg: null, offX: 0, offY: 0 },
    end: { lat: 25.96654, lng: 82.65333, name: 'गुजर ताल, जौनपुर', pinImg: null, offX: 0, offY: 0 },
    pinSize: 1.0,
    pickTarget: 'start',
    vehicle: 'car',
    santaOnCar: false,
    customVehImg: null,
    customType: null,
    glbRotOffset: 0,
    glbAnimOn: true,
    glbAnimSpeed: 1.0,

    hookMode: 'sky_drop',
    startHookZoom: 16.6,
    hookSec: 1.8,

    kids: {
      enabled: true,
      type: null,
      img: null,
      size: 2.0,
      rotOffset: 0,
      animOn: true,
      animSpeed: 1.2,
      vis: 'near',
      lat: null,
      lng: null,
      offX: 52,
      offY: -12
    },
    endHoldSec: 5,
    endZoom: 16.8,
    endSantaScale: 1.5,

    orientation: 'vertical',
    cameraMode: 'follow',
    showCompass: true,
    showTopBar: true,
    borderStyle: 'dark_obsidian',
    borderWidth: 3,

    showLandmarks: true,
    dblClickPin: true,
    lmFont: 'Noto Sans Devanagari',
    lmStyle: 'halo',
    lmSize: 12,
    lmColor: '#ffffff',
    lmVis: 'always',
    lmRadiusKm: 2.5,

    dynamicZoom: false,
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
    summaryDetailSize: 12.5,
    summaryXPct: 50,
    summaryYPct: 80,
    exportFps: 30,
    expStartSec: 0,
    expLengthSec: 31,
    landmarks: [],
    stops: [],
    clips: [],
    routeTable: null
  };

  let map = null;
  let mapInitialized = false;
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

  let lastClipRect = null;
  let lastSummaryRect = null;
  let lastStartPinRect = null;
  let lastEndPinRect = null;
  let lastKidsRect = null;
  let lastFlagRect = null;
  let lastHeaderRect = null;
  let lastTimelineMediaRects = [];
  let lastTimelineTextRects = [];
  let dragItemRef = null;
  const soundEngine = createSoundEngine();
  let lastCamBlockId = null;
  let lastTurboStopId = null;
  let dragTarget = null;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  const canvas = $('car-canvas');
  const ctx = canvas.getContext('2d');
  const frame = $('video-frame');

  // ---- Unit Helpers (KM vs Miles) ----
  function resolveSoundProfile() {
    if (state.soundProfile === 'off') return 'off';
    if (state.soundProfile !== 'auto') return state.soundProfile;
    if (state.routeMode === 'train' || state.vehicle === 'train') return 'train';
    if (state.routeMode === 'flight' || state.vehicle === 'flight') return 'flight';
    if (state.vehicle === 'cycle') return 'bike';
    if (state.vehicle === 'santa') return 'horse';
    return 'car';
  }

  function kmToDisp(km) { return state.unit === 'mi' ? km * KM_TO_MI : km; }
  function dispToKm(val) { return state.unit === 'mi' ? val / KM_TO_MI : val; }
  function unitLabel() { return state.unit === 'mi' ? 'mi' : 'km'; }
  function fmtDist(km, decimals = 0) {
    const v = kmToDisp(km);
    const num = decimals === 0 ? Math.ceil(v) : Number(v.toFixed(decimals));
    return `${num} ${unitLabel()}`;
  }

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

  // ---- Offscreen Renderer #3 (Shared): All Stop Props, Place Props & 3D GLB Flag ----
  const propRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  propRenderer.setSize(220, 220);
  propRenderer.outputColorSpace = THREE.SRGBColorSpace;
  const propCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);

  function loadPropAsset(file, onReady) {
    const lower = file.name.toLowerCase();
    const url = URL.createObjectURL(file);
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      const loader = new GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          const scene = new THREE.Scene();
          scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.55));
          const dl = new THREE.DirectionalLight(0xffffff, 2.1);
          dl.position.set(3, 6, 4);
          scene.add(dl);

          const wrapper = new THREE.Group();
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z, 0.001);
          const normScale = 2.1 / maxDim;
          model.scale.setScalar(normScale);
          model.position.sub(center.multiplyScalar(normScale));
          wrapper.add(model);
          scene.add(wrapper);

          let mixer = null;
          if (gltf.animations && gltf.animations.length > 0) {
            mixer = new THREE.AnimationMixer(model);
            gltf.animations.forEach((clip) => { try { mixer.clipAction(clip).play(); } catch {} });
          }

          onReady({ type: 'glb', name: file.name, scene, root: wrapper, mixer, img: null, clockPrev: 0 });
          URL.revokeObjectURL(url);
        },
        undefined,
        () => {
          toast('3D .GLB लोड नहीं हो सका।');
          URL.revokeObjectURL(url);
        }
      );
    } else {
      const im = new Image();
      im.onload = () => {
        onReady({ type: 'image', name: file.name, scene: null, root: null, mixer: null, img: im, clockPrev: 0 });
      };
      im.src = url;
    }
  }

  function renderSharedPropGlb(prop, sec, tiltDeg = 42, spinY = 0, straightFront = false) {
    if (!prop || prop.type !== 'glb' || !prop.scene) return null;
    if (prop.root) prop.root.rotation.set(0, spinY, 0);
    if (straightFront) {
      // Exact front-facing camera with ZERO tilt so uploaded .GLB flags stay upright exactly as created!
      propCamera.position.set(0, 0, 3.15);
      propCamera.lookAt(0, 0, 0);
    } else {
      const tiltRad = THREE.MathUtils.degToRad(Math.max(18, Math.min(72, tiltDeg)));
      const dist = 3.5;
      propCamera.position.set(0, Math.cos(tiltRad) * dist * 0.85, Math.sin(tiltRad) * dist);
      propCamera.lookAt(0, 0, 0);
    }
    if (prop.mixer) {
      const dt = Math.min(0.1, Math.max(0, sec - (prop.clockPrev || 0)));
      prop.mixer.update(dt);
    }
    prop.clockPrev = sec;
    propRenderer.render(prop.scene, propCamera);
    return propRenderer.domElement;
  }

  // ---- 2-Step Wizard & 4-Tab Navigation ----
  function goToStep(stepNum) {
    if (exporting) return;
    state.activeStep = stepNum;
    const isStep1 = stepNum === 1;

    $('view-step-1').classList.toggle('hidden', !isStep1);
    $('view-step-2').classList.toggle('hidden', isStep1);
    $('nav-step-1').classList.toggle('active', isStep1);
    $('nav-step-2').classList.toggle('active', !isStep1);
    $('btn-go-step2-top').classList.toggle('hidden', !isStep1);
    $('btn-go-step1-top').classList.toggle('hidden', isStep1);

    if (isStep1) {
      if (playing) {
        playing = false;
        $('btn-play').textContent = '▶ Play';
        cancelAnimationFrame(rafId);
        soundEngine.stopEngine();
      }
    } else {
      if (!mapInitialized) {
        initMap();
      } else {
        setTimeout(() => {
          map.resize();
          resizeOverlay();
          syncInteractiveMarkers();
          if (state.routeTable) renderAtSec(elapsedSec, true, 0.033);
        }, 50);
      }
    }
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });
    ['route', 'stops', 'places', 'export'].forEach((t) => {
      const el = $(`tab-${t}`);
      if (el) el.classList.toggle('hidden', t !== tabName);
    });
  }

  function applyRegionPreset(regionKey) {
    const preset = REGION_PRESETS[regionKey] || REGION_PRESETS.india_hi;
    state.region = regionKey;
    state.unit = preset.unit;
    state.lang = preset.lang;
    if (state.flagCountry !== 'custom') {
      state.flagCountry = preset.flag;
      $('opt-flag-country').value = preset.flag;
    }
    state.summaryTitle = preset.sumTitle;
    $('summary-title').value = preset.sumTitle;
    $('val-lm-radius').textContent = `${kmToDisp(state.lmRadiusKm).toFixed(1)} ${unitLabel()}`;
    if (state.routeTable) {
      $('dist-text').textContent = `${preset.totalLabel}: ${fmtDist(state.routeTable.totalKm, state.unit === 'mi' ? 1 : 0)}`;
    } else {
      $('dist-text').textContent = `${preset.totalLabel}: -- ${unitLabel()}`;
    }
    renderStopsList();
    renderLandmarksList();
    renderClipsList();
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  }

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
          gltf.animations.forEach((clip) => { try { glbMixer.clipAction(clip).play(); } catch {} });
        }

        state.customType = 'glb';
        state.customVehImg = null;
        $('glb-controls').classList.remove('hidden');
        $('custom-veh-name').textContent = `✓ 3D GLB लोड हो गया: ${file.name.slice(0, 24)}${glbMixer ? ' (Animated!)' : ''}`;
        toast('✓ 3D .GLB मॉडल तैयार है!');
        if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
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
            gltf.animations.forEach((clip) => { try { kidsMixer.clipAction(clip).play(); } catch {} });
          }

          state.kids.type = 'glb';
          state.kids.img = null;
          state.kids.enabled = true;
          $('opt-show-kids').checked = true;
          $('kids-controls').classList.remove('hidden');
          $('kids-file-name').textContent = `✓ Happy Kids 3D लोड हो गया: ${file.name.slice(0, 26)}${kidsMixer ? ' (Animated!)' : ''}`;
          syncInteractiveMarkers();
          toast('✓ Happy Kids 3D क्राउड जुड़ गया!');
          if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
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
        $('kids-file-name').textContent = `✓ अपलोड हो गया: ${file.name.slice(0, 26)}`;
        syncInteractiveMarkers();
        if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
        toast('✓ Happy Kids इमेज जुड़ गई!');
      };
      im.src = url;
    }
  }

  // ---- SPEED-SYNCED 3D GLB SNAPSHOT (Stops smoothly & stands straight at 0 speed!) ----
  function renderGlbSnapshot(angRad, sec, tiltOverride, spdFactor, isStopped) {
    if (!glbRoot) return null;
    glbRoot.rotation.set(0, -angRad + state.glbRotOffset, 0);

    const effTilt = tiltOverride !== null ? tiltOverride : state.tilt;
    const tiltRad = THREE.MathUtils.degToRad(Math.max(15, Math.min(75, effTilt)));
    const dist = 3.7;
    glbCamera.position.set(0, Math.cos(tiltRad) * dist, Math.sin(tiltRad) * dist);
    glbCamera.lookAt(0, 0, 0);

    if (glbMixer && state.glbAnimOn) {
      const dt = Math.min(0.1, Math.max(0, sec - glbClockPrev));
      if (isStopped || spdFactor < 0.04) {
        // Stand straight in neutral rest pose when stopped!
        glbMixer.setTime(0);
      } else {
        const speedMul = Math.max(0.18, spdFactor);
        glbMixer.update(dt * state.glbAnimSpeed * speedMul);
      }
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

  function getHookDurationSec() { return state.hookMode === 'none' ? 0 : state.hookSec; }
  function getTotalTimelineSec() { return getHookDurationSec() + state.durationSec + state.endHoldSec; }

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

  // ---- UPGRADED: Ultra-Smooth Road Curve Smoother (Eliminates Sharp Cuts Even When Zoomed Out!) ----
  function smoothRouteCorners(rawCoords) {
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
    const coords = smoothRouteCorners(rawCoords);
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
    const N = 320;
    const weights = new Float64Array(N + 1);
    const pickupFrac = state.slowStart ? Math.min(0.24, state.pickupSec / Math.max(1, state.durationSec)) : 0;

    for (let i = 0; i <= N; i++) {
      const u = i / N;
      let spd = 1.0;

      if (pickupFrac > 0.01 && u < pickupFrac) {
        const p = u / pickupFrac;
        spd *= 0.22 + 0.78 * (0.5 - 0.5 * Math.cos(p * Math.PI));
      }

      if (state.turnSlow && u > 0.92) {
        const p = (1 - u) / 0.08;
        spd *= 0.14 + 0.86 * Math.sin(p * (Math.PI / 2));
      }

      if (state.turnSlow && table && table.turns.length) {
        const approxKm = u * table.totalKm;
        for (const t of table.turns) {
          const d = approxKm - t.km;
          if (d >= -0.65 && d <= 0) {
            const p = 1 - Math.abs(d) / 0.65;
            spd *= Math.max(0.42, 1 - Math.sin(p * Math.PI * 0.5) * (0.24 + 0.28 * t.sev));
            break;
          } else if (d > 0 && d <= 0.22) {
            const p = d / 0.22;
            spd *= Math.max(0.42, 1 - (1 - p) * (0.24 + 0.28 * t.sev));
            break;
          }
        }
      }

      if (table && state.stops.length) {
        const approxKm = u * table.totalKm;
        const preSlow = Math.min(0.45, Math.max(0.18, table.totalKm * 0.025));
        const postSlow = Math.min(0.28, Math.max(0.12, table.totalKm * 0.015));

        for (const st of state.stops) {
          const d = approxKm - st.km;
          if (st.action === 'slow') {
            // Gradual slow-down right into exact stop position, then smooth recovery
            if (d >= -preSlow && d <= 0) {
              const p = 1 - Math.abs(d) / preSlow;
              spd *= 1 - 0.72 * (0.5 - 0.5 * Math.cos(p * Math.PI));
            } else if (d > 0 && d <= postSlow) {
              const p = d / postSlow;
              spd *= 0.28 + 0.72 * (0.5 - 0.5 * Math.cos(p * Math.PI));
            }
          } else if (st.action === 'halt') {
            // Smooth brake right into the EXACT stop position (dwell plateau added below)
            const preHalt = Math.min(0.38, Math.max(0.15, table.totalKm * 0.02));
            if (d >= -preHalt && d <= 0) {
              const p = 1 - Math.abs(d) / preHalt;
              spd *= 1 - 0.88 * (0.5 - 0.5 * Math.cos(p * Math.PI));
            } else if (d > 0 && d <= postSlow) {
              const p = d / postSlow;
              spd *= 0.14 + 0.86 * (0.5 - 0.5 * Math.cos(p * Math.PI));
            }
          } else if (state.speedRamp) {
            const zoneScale = Math.max(0.6, Math.min(3.0, table.totalKm * 0.03));
            const preZone = 0.55 * zoneScale;
            const boostZone = 0.85 * zoneScale;
            if (d >= -preZone && d <= 0) {
              const p = 1 - Math.abs(d) / preZone;
              spd *= 1 - 0.52 * (0.5 - 0.5 * Math.cos(p * Math.PI));
            } else if (d > 0 && d <= boostZone) {
              const p = d / boostZone;
              spd *= 1 + 0.55 * Math.sin(p * Math.PI);
            }
          }
        }
      }
      if (typeof camDirector !== 'undefined' && camDirector.state.enabled) {
        const approxSec = getHookDurationSec() + u * state.durationSec;
        spd *= camDirector.getSpeedMultiplierAt(approxSec);
      }
      weights[i] = Math.max(0.06, spd);
    }

    // Build base normalized distance curve
    const baseCum = new Float64Array(N + 1);
    baseCum[0] = 0;
    for (let i = 1; i <= N; i++) baseCum[i] = baseCum[i - 1] + (weights[i - 1] + weights[i]) * 0.5;
    const sum = baseCum[N] || 1;
    for (let i = 0; i <= N; i++) baseCum[i] /= sum;

    // Insert exact-location HALT dwell plateaus right AT st.km so vehicle stops AT the stop, never before it!
    const haltStops = (table && state.stops.length)
      ? state.stops.filter((s) => s.action === 'halt').slice().sort((a, b) => a.km - b.km)
      : [];
    if (!haltStops.length) {
      return { cum: baseCum, weights };
    }

    const dwellSec = Math.min(1.4, Math.max(0.8, state.durationSec * 0.045));
    const dwellSlots = Math.max(6, Math.round((dwellSec / Math.max(1, state.durationSec)) * N));
    const haltFracs = haltStops.map((s) => Math.max(0.02, Math.min(0.98, s.km / Math.max(0.05, table.totalKm))));

    const extCum = [];
    const extW = [];
    let hIdx = 0;
    for (let i = 0; i <= N; i++) {
      const f = baseCum[i];
      while (hIdx < haltFracs.length && f >= haltFracs[hIdx]) {
        const hf = haltFracs[hIdx];
        for (let d = 0; d < dwellSlots; d++) {
          extCum.push(hf);
          extW.push(0); // Exact 0 speed right at st.km!
        }
        hIdx++;
      }
      extCum.push(f);
      extW.push(weights[i]);
    }

    return { cum: Float64Array.from(extCum), weights: Float64Array.from(extW) };
  }

  function estimateStopTimeSec(km) {
    if (!state.routeTable) return getHookDurationSec();
    const targetFrac = Math.max(0, Math.min(1, km / Math.max(0.05, state.routeTable.totalKm)));
    const cum = state.routeTable.speedProfile?.cum;
    let uFound = targetFrac;
    if (cum && cum.length > 1) {
      for (let i = 0; i < cum.length; i++) {
        if (cum[i] >= targetFrac) { uFound = i / (cum.length - 1); break; }
      }
    }
    return Number((getHookDurationSec() + uFound * state.durationSec).toFixed(1));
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
    const lookKm = Math.min(0.65, Math.max(0.24, table.totalKm * 0.035));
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
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14&accept-language=${state.lang === 'hi' ? 'hi,en' : 'en'}`;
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

  // ---- UPGRADED: Real-Path Verified OSM Overpass Corridor Scan + Gemini Smart Selector ----
  async function fetchRealPlacesAlongRoute(table) {
    const totalKm = table.totalKm;
    const sampleCount = Math.min(24, Math.max(10, Math.round(totalKm / 1.5)));
    const polyPairs = [];
    for (let i = 1; i < sampleCount; i++) {
      const frac = 0.04 + (i / sampleCount) * 0.92;
      const pt = sampleAt(table, frac * totalKm);
      polyPairs.push(`${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}`);
    }
    const radiusM = totalKm > 60 ? 1200 : 750;
    const aroundPoly = polyPairs.join(',');
    const query = state.routeMode === 'train'
      ? `[out:json][timeout:16];(
          node["railway"~"^(station|halt)$"]["name"](around:${Math.max(2500, radiusM * 2.5)},${aroundPoly});
          node["place"~"^(city|town)$"]["name"](around:${Math.max(2000, radiusM * 2)},${aroundPoly});
        );out body 120;`
      : `[out:json][timeout:16];(
          node["place"~"^(city|town|suburb|village)$"]["name"](around:${radiusM},${aroundPoly});
          node["amenity"~"^(marketplace|bus_station)$"]["name"](around:${Math.min(550, radiusM)},${aroundPoly});
          node["railway"~"^(station)$"]["name"](around:${Math.min(650, radiusM)},${aroundPoly});
          node["tourism"~"^(attraction|monument)$"]["name"](around:${Math.min(550, radiusM)},${aroundPoly});
        );out body 120;`;

    const endpoints = [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter'
    ];

    let rawElements = [];
    for (const ep of endpoints) {
      try {
        const ctrl = new AbortController();
        const tm = setTimeout(() => ctrl.abort(), 14000);
        const r = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: 'data=' + encodeURIComponent(query),
          signal: ctrl.signal
        });
        clearTimeout(tm);
        if (r.ok) {
          const data = await r.json();
          if (Array.isArray(data.elements) && data.elements.length) {
            rawElements = data.elements;
            break;
          }
        }
      } catch {}
    }

    const byName = new Map();
    const minKm = totalKm * 0.05;
    const maxKm = totalKm * 0.95;

    for (const el of rawElements) {
      const lat = Number(el.lat);
      const lng = Number(el.lon);
      const tags = el.tags || {};
      const nameEn = (tags['name:en'] || tags.name || '').trim();
      const nameHi = (tags['name:hi'] || '').trim();
      const baseName = (nameEn || nameHi).trim();
      if (!baseName || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const km = findNearestKmOnRoute(table, lat, lng);
      if (km < minKm || km > maxKm) continue;

      const snapped = sampleAt(table, km);
      const perpKm = haversineKm(lat, lng, snapped.lat, snapped.lng);
      if (perpKm > (totalKm > 60 ? 2.0 : 1.15)) continue;

      const pType = tags.railway || tags.place || tags.amenity || tags.tourism || 'landmark';
      let rank = 30;
      if (tags.railway === 'station') rank = 95;
      else if (tags.railway === 'halt') rank = 72;
      else if (tags.place === 'city') rank = 100;
      else if (tags.place === 'town') rank = 88;
      else if (tags.amenity === 'marketplace' || tags.amenity === 'bus_station') rank = 82;
      else if (tags.place === 'suburb') rank = 68;
      else if (tags.place === 'village') rank = 48;
      if (tags.wikidata || tags.wikipedia) rank += 22;
      if (tags.population) rank += 16;

      const key = baseName.toLowerCase();
      const existing = byName.get(key);
      if (!existing || rank > existing.rank || (rank === existing.rank && perpKm < existing.perpKm)) {
        byName.set(key, {
          name: baseName,
          name_hi: nameHi || null,
          type: pType,
          rank,
          km: Number(km.toFixed(2)),
          lat: snapped.lat,
          lng: snapped.lng,
          perpKm
        });
      }
    }

    let verified = Array.from(byName.values()).sort((a, b) => a.km - b.km);

    // Resilient Fallback: if Overpass returned < 3 places, reverse-geocode 8 points directly on the route!
    if (verified.length < 3) {
      const seen = new Set(verified.map((v) => v.name.toLowerCase()));
      for (let i = 1; i <= 8; i++) {
        const km = Number(((i / 9) * totalKm).toFixed(2));
        const pt = sampleAt(table, km);
        const nm = await reverseGeocodeName(pt.lat, pt.lng);
        if (nm && !seen.has(nm.toLowerCase())) {
          seen.add(nm.toLowerCase());
          verified.push({
            name: nm,
            name_hi: state.lang === 'hi' ? nm : null,
            type: 'locality',
            km,
            lat: pt.lat,
            lng: pt.lng,
            perpKm: 0
          });
        }
        await new Promise((r) => setTimeout(r, 280));
      }
      verified.sort((a, b) => a.km - b.km);
    }

    return verified.slice(0, 45).map((item, idx) => ({ source_id: idx + 1, ...item }));
  }

  async function geocodePlaceNearRoute(queryName, table) {
    // Compute route bounding box with small padding
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (let i = 0; i < table.coords.length; i += Math.max(1, Math.floor(table.coords.length / 80))) {
      const [lng, lat] = table.coords[i];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
    const pad = Math.max(0.08, Math.min(0.45, table.totalKm * 0.004));
    const vbox = `${(minLng - pad).toFixed(4)},${(maxLat + pad).toFixed(4)},${(maxLng + pad).toFixed(4)},${(minLat - pad).toFixed(4)}`;
    const midLat = (minLat + maxLat) / 2;
    const midLng = (minLng + maxLng) / 2;
    const cc = (state.region === 'india_hi' || state.region === 'india_en') ? 'in'
      : (state.region === 'us_en' ? 'us' : (state.region === 'uk_en' ? 'gb' : ''));
    const ccParam = cc ? `&countrycodes=${cc}` : '';

    // Try 1: Nominatim strictly bounded to the route corridor viewbox
    const tries = [
      `https://nominatim.openstreetmap.org/search?format=json&limit=5&bounded=1&viewbox=${vbox}${ccParam}&q=${encodeURIComponent(queryName)}`,
      `https://nominatim.openstreetmap.org/search?format=json&limit=5&viewbox=${vbox}${ccParam}&q=${encodeURIComponent(queryName)}`
    ];
    for (const url of tries) {
      try {
        const r = await fetch(url);
        if (r.ok) {
          const arr = await r.json();
          if (Array.isArray(arr) && arr.length) {
            // Pick candidate closest to the actual route!
            let best = null, bestPerp = Infinity;
            for (const item of arr) {
              const lat = Number(item.lat), lng = Number(item.lon);
              if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
              const km = findNearestKmOnRoute(table, lat, lng);
              const sn = sampleAt(table, km);
              const perp = haversineKm(lat, lng, sn.lat, sn.lng);
              if (perp < bestPerp) { bestPerp = perp; best = { lat: sn.lat, lng: sn.lng, km, perp }; }
            }
            if (best && best.perp <= Math.max(8, table.totalKm * 0.25)) return best;
          }
        }
      } catch {}
    }

    // Try 2: Photon biased to route midpoint
    try {
      const pUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(queryName)}&lat=${midLat.toFixed(4)}&lon=${midLng.toFixed(4)}&limit=5`;
      const r = await fetch(pUrl);
      if (r.ok) {
        const d = await r.json();
        let best = null, bestPerp = Infinity;
        for (const f of (d.features || [])) {
          const c = f.geometry?.coordinates || [];
          const lat = Number(c[1]), lng = Number(c[0]);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          const km = findNearestKmOnRoute(table, lat, lng);
          const sn = sampleAt(table, km);
          const perp = haversineKm(lat, lng, sn.lat, sn.lng);
          if (perp < bestPerp) { bestPerp = perp; best = { lat: sn.lat, lng: sn.lng, km, perp }; }
        }
        if (best && best.perp <= Math.max(10, table.totalKm * 0.30)) return best;
      }
    } catch {}

    return null;
  }

  async function generateStopsWithGemini() {
    const apiKey = (state.geminiKey || '').trim();
    if (!apiKey) {
      toast('पहले Step 1 में अपनी Gemini API Key सेव करें!', 3500);
      goToStep(1);
      $('gemini-api-key').focus();
      return;
    }
    if (!state.routeTable) {
      toast('पहले नीचे "Route बनाएँ & Play करें" दबाएँ ताकि AI को रास्ता मिल सके!', 3500);
      return;
    }

    const userPrompt = $('ai-stop-prompt').value.trim() ||
      (state.lang === 'hi'
        ? 'इस रास्ते के बीच 4 सबसे प्रमुख बाज़ार या खास स्टॉप्स चुनें।'
        : 'Select 4 most recognizable towns, bazaars, or landmarks evenly spaced along this route.');
    const defColor = $('ai-stop-color').value || 'yellow';
    const model = (state.geminiModel || 'gemini-2.5-flash').trim();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const btn = $('btn-ai-gen-stops');
    btn.disabled = true;
    btn.textContent = '⏳ AI पढ़ रहा...';
    $('ai-stop-status').textContent = '🤖 Step 1/2: आपके प्रॉम्प्ट को समझा जा रहा है...';

    const langInstruction = state.lang === 'hi'
      ? 'Write display_name in clean Hindi (Devanagari) unless user asks for English.'
      : 'Write display_name in crisp English.';

    try {
      // Phase A: Ask Gemini if user explicitly named specific stops/places!
      const parsePrompt = `You are a route-stop parser for MapStudio.
Route Start: "${state.start.name}" (${state.start.lat.toFixed(4)}, ${state.start.lng.toFixed(4)})
Route End: "${state.end.name}" (${state.end.lat.toFixed(4)}, ${state.end.lng.toFixed(4)})
Region: ${state.region}
Language rule: ${langInstruction}
User Input: "${userPrompt}"

Did the user name specific places/landmarks/chaurahas/bazaars/stations to mark on the route?
Return ONLY valid JSON:
{
  "mode": "explicit" or "auto",
  "places": [
    {
      "search_query": "Clean English searchable place name + nearby city/district for OpenStreetMap",
      "display_name": "Clean short signboard name in requested language",
      "action": "pass"
    }
  ]
}
Rules:
- If user listed specific place names (even with spelling mistakes like 'laalabazar', 'sikrara charaha', 'balaji madir', 'fatehganj'), set mode="explicit" and include EVERY named place in order with corrected search_query (include city/district like Jaunpur if obvious from Start/End) and clean display_name.
- action MUST be "pass" unless user explicitly said "halt/rukna" ("halt") or "slow" ("slow").
- If user only gave a generic request like "add 4 famous stops", set mode="auto" and places=[].`;

      const pRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: parsePrompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
        })
      });
      if (!pRes.ok) {
        const errData = await pRes.json().catch(() => ({}));
        throw new Error(errData?.error?.message || `HTTP ${pRes.status}`);
      }
      const pData = await pRes.json();
      const pRaw = (pData?.candidates?.[0]?.content?.parts?.[0]?.text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
      const intent = JSON.parse(pRaw);

      const allowedActions = new Set(['pass', 'slow', 'halt']);
      const newStops = [];

      if (intent?.mode === 'explicit' && Array.isArray(intent.places) && intent.places.length > 0) {
        // ---- EXPLICIT USER-NAMED PLACES MODE: Geocode every single requested stop on the route! ----
        btn.textContent = '⏳ लोकेशन खोज...';
        let foundCount = 0;
        const totalReq = intent.places.length;

        for (let i = 0; i < totalReq; i++) {
          const pl = intent.places[i];
          $('ai-stop-status').textContent = `📍 (${i + 1}/${totalReq}) "${pl.display_name || pl.search_query}" की सटीक लोकेशन खोजी जा रही है...`;
          const geo = await geocodePlaceNearRoute(pl.search_query || pl.display_name, state.routeTable);
          if (geo) {
            foundCount++;
            newStops.push({
              id: `s_${Date.now()}_${i}`,
              name: String(pl.display_name || pl.search_query).trim(),
              fact: '',
              km: geo.km,
              lat: geo.lat,
              lng: geo.lng,
              color: defColor,
              confetti: true,
              action: allowedActions.has(pl.action) ? pl.action : 'pass',
              prop: null,
              propSize: 1.5,
              propTriggerKm: 1.0
            });
          } else {
            // Even if OSM misses a tiny local chauraha, place it proportionally along the user's sequence so user can 1-click Pick/Drag it!
            const estKm = Number((((i + 1) / (totalReq + 1)) * state.routeTable.totalKm).toFixed(2));
            const sn = sampleAt(state.routeTable, estKm);
            newStops.push({
              id: `s_${Date.now()}_${i}`,
              name: String(pl.display_name || pl.search_query).trim(),
              fact: '',
              km: estKm,
              lat: sn.lat,
              lng: sn.lng,
              color: defColor,
              confetti: true,
              action: allowedActions.has(pl.action) ? pl.action : 'pass',
              prop: null,
              propSize: 1.5,
              propTriggerKm: 1.0
            });
          }
          await new Promise((r) => setTimeout(r, 260));
        }

        newStops.sort((a, b) => a.km - b.km);
        state.stops = newStops;
        refreshSpeedProfile();
        renderStopsList();
        syncInteractiveMarkers();
        if (!playing) renderAtSec(elapsedSec, true, 0.033);
        $('ai-stop-status').textContent = `✓ आपके बताए ${newStops.length} स्टॉप्स (${foundCount} सटीक मैप-लोकेटेड) क्रम से लग गए!`;
        toast(`✨ ${newStops.length} स्टॉप्स सही क्रम में सेट हो गए!`);
        return;
      }

      // ---- AUTO-DISCOVERY MODE (User didn't list exact names) ----
      btn.textContent = '⏳ रास्ता स्कैन...';
      $('ai-stop-status').textContent = '🔍 Step 1/2: असली रोड पाथ पर मौजूद बाज़ार व जगहें खोजी जा रही हैं...';
      const verifiedPlaces = await fetchRealPlacesAlongRoute(state.routeTable);
      if (!verifiedPlaces.length) {
        throw new Error('इस रास्ते पर कोई verified जगह नहीं मिली — कृपया नाम लिखकर AI से लगवाएँ या मैनुअल जोड़ें।');
      }

      btn.textContent = '⏳ AI चुन रहा...';
      $('ai-stop-status').textContent = `🤖 Step 2/2: ${verifiedPlaces.length} असली जगहें मिलीं! बेस्ट स्टॉप्स चुने जा रहे हैं...`;

      const compactList = verifiedPlaces.map((p) => ({
        source_id: p.source_id,
        name: p.name,
        ...(p.name_hi ? { name_hi: p.name_hi } : {}),
        type: p.type,
        popularity: p.rank || 50,
        km: p.km
      }));

      const sysPrompt = `You are a strict route-stop selector for MapStudio.
Route Start: "${state.start.name}"
Route End: "${state.end.name}"
Default board color: "${defColor}"
Language rule: ${langInstruction}

VERIFIED_ON_ROUTE_PLACES:
${JSON.stringify(compactList)}

User Request: "${userPrompt}"

Return ONLY a valid JSON array selecting stops ONLY from VERIFIED_ON_ROUTE_PLACES:
[
  { "source_id": 3, "display_name": "Short Clean Name", "color": "${defColor}", "confetti": true, "action": "pass" }
]
Rules:
1. Pick high-popularity towns, bazaars, stations evenly spaced from Start to End.
2. Default action MUST be "pass" unless user explicitly requested halt or slow.`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: sysPrompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.15 }
        })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error?.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      const rawText = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed) || !parsed.length) throw new Error('Empty AI selection');

      const byId = new Map(verifiedPlaces.map((p) => [p.source_id, p]));
      const allowedColors = new Set(['green', 'yellow', 'blue', 'red', 'pill']);
      const usedIds = new Set();

      parsed.forEach((item, idx) => {
        const src = byId.get(Number(item.source_id));
        if (!src || usedIds.has(src.source_id)) return;
        usedIds.add(src.source_id);
        newStops.push({
          id: `s_${Date.now()}_${idx}`,
          name: String(item.display_name || (state.lang === 'hi' && src.name_hi ? src.name_hi : src.name)).trim(),
          fact: '',
          km: src.km,
          lat: src.lat,
          lng: src.lng,
          color: allowedColors.has(item.color) ? item.color : defColor,
          confetti: item.confetti !== false,
          action: allowedActions.has(item.action) ? item.action : 'pass',
          prop: null,
          propSize: 1.5,
          propTriggerKm: 1.0
        });
      });

      if (!newStops.length) throw new Error('AI ने कोई valid stop नहीं चुना — दोबारा कोशिश करें।');
      newStops.sort((a, b) => a.km - b.km);

      state.stops = newStops;
      refreshSpeedProfile();
      renderStopsList();
      syncInteractiveMarkers();
      if (!playing) renderAtSec(elapsedSec, true, 0.033);

      $('ai-stop-status').textContent = `✓ ${verifiedPlaces.length} असली जगहों में से ${newStops.length} सटीक स्टॉप्स क्रम से सेट हो गए!`;
      toast(`✨ ${newStops.length} सटीक ऑन-रूट स्टॉप्स सेट हो गए!`);
    } catch (err) {
      $('ai-stop-status').textContent = `❌ AI Error: ${err.message}`;
      toast(`AI Error: ${err.message}`, 4200);
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI से Stops बनाएँ';
    }
  }

  function updateExportButtonLabel() {
    const total = getTotalTimelineSec();
    const s = Math.max(0, Math.min(Math.max(0, total - 1), Number($('exp-start').value) || 0));
    const len = Math.max(1, Math.min(Math.max(1, total - s), Number($('exp-length').value) || Math.ceil(total)));
    state.expStartSec = s;
    state.expLengthSec = len;
    const warnEl = $('exp-ram-warn');
    if (warnEl) warnEl.classList.toggle('hidden', len <= 60);
    $('btn-export').textContent = `⬇ Export MP4 (${s}s → ${Math.round((s + len) * 10) / 10}s • ${state.exportFps}fps)`;
    if (!playing && !state.routeTable) {
      $('prog-text').textContent = `0.0s / ${total.toFixed(1)}s`;
    }
    if (typeof camDirector !== 'undefined') camDirector.renderUI();
  }

  function resizeOverlay() {
    if (exporting || state.activeStep !== 2) return;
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

  function syncInteractiveMarkers() {
    if (!map) return;
    const showEditPins = !playing && !exporting;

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
          toast(`📍 "${lm.name || '3D Prop'}" पिन अपडेट हो गई!`);
        });
        landmarkMarkers[lm.id] = mk;
      } else {
        mk.setLngLat([lm.lng, lm.lat]);
      }
      mk.getElement().style.display = (showEditPins && state.showLandmarks && lm.visible) ? '' : 'none';
      mk.getElement().title = `${lm.name || '3D Prop'} (ड्रैग करके Exact पोज़ीशन सेट करें)`;
    });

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
          toast(`🚩 "${st.name}" पिन अपडेट (${fmtDist(st.km, 1)})!`);
        });
        stopMarkers[st.id] = mk;
      } else {
        mk.setLngLat([sLng, sLat]);
      }
      mk.getElement().style.display = showEditPins ? '' : 'none';
      mk.getElement().title = `Stop: ${st.name} (ड्रैग करके Exact पोज़ीशन सेट करें)`;
    });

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
      name: customName !== null ? customName : 'जगह लोड हो रही है...',
      lat,
      lng,
      visible: true,
      scale: 1.0,
      prop: null,
      propSize: 1.5,
      propTriggerKm: 1.5
    };
    state.landmarks.push(lm);
    renderLandmarksList();
    syncInteractiveMarkers();
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);

    if (customName === null) {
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
    const existingNames = new Set(state.landmarks.map((l) => (l.name || '').toLowerCase()));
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
          scale: 1.0,
          prop: null,
          propSize: 1.5,
          propTriggerKm: 1.5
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
    if (mapInitialized) return;
    mapInitialized = true;

    map = new maplibregl.Map({
      container: 'map',
      maxPitch: 75,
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
          toast(`🚩 "${st.name}" की Exact लोकेशन सेट हो गई (${fmtDist(st.km, 1)})!`);
        }
        setPickTarget('start');
      }
    });

    map.on('dblclick', (e) => {
      if (exporting || !state.dblClickPin) return;
      e.preventDefault();
      if (playing) {
        playing = false;
        $('btn-play').textContent = '▶ Play';
        cancelAnimationFrame(rafId);
        soundEngine.stopEngine();
      }
      addLandmarkAt(e.lngLat.lat, e.lngLat.lng, null);
    });

    map.on('load', () => {
      resizeOverlay();
      syncInteractiveMarkers();
    });
    window.addEventListener('resize', () => {
      if (!exporting && state.activeStep === 2 && map) {
        map.resize();
        resizeOverlay();
      }
    });
    renderLandmarksList();
  }

  function buildFlightArcCoords(start, end) {
    const N = 120;
    const coords = [];
    const dLat = end.lat - start.lat;
    const dLng = end.lng - start.lng;
    const dist = Math.hypot(dLat, dLng) || 0.01;
    // Gentle perpendicular curve for aesthetic flight arc
    const perpLng = -dLat / dist;
    const perpLat = dLng / dist;
    const arcAmp = Math.min(dist * 0.14, 4.5);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const arch = Math.sin(t * Math.PI) * arcAmp;
      coords.push([
        start.lng + dLng * t + perpLng * arch,
        start.lat + dLat * t + perpLat * arch
      ]);
    }
    return coords;
  }

  function applyRouteLayerStyle() {
    if (!map || !map.getLayer('route-shoulder')) return;
    if (state.routeMode === 'train') {
      // Hide redundant MapLibre road layers so crisp Canvas railway patri renders cleanly & fast!
      map.setPaintProperty('route-shoulder', 'line-opacity', 0);
      map.setPaintProperty('route-asphalt', 'line-opacity', 0);
      map.setPaintProperty('route-dash', 'line-opacity', 0);
      map.setPaintProperty('route-done-line', 'line-opacity', 0);
    } else if (state.routeMode === 'flight') {
      // Sky Flight Path: soft shadow + glowing dashed cyan airway
      map.setPaintProperty('route-shoulder', 'line-color', '#0ea5e9');
      map.setPaintProperty('route-shoulder', 'line-width', 8);
      map.setPaintProperty('route-shoulder', 'line-opacity', 0.22);
      map.setPaintProperty('route-asphalt', 'line-color', '#38bdf8');
      map.setPaintProperty('route-asphalt', 'line-opacity', 0.95);
      map.setPaintProperty('route-asphalt', 'line-width', 3.2);
      map.setPaintProperty('route-dash', 'line-opacity', 0.85);
      map.setPaintProperty('route-done-line', 'line-opacity', 0.85);
      map.setPaintProperty('route-asphalt', 'line-dasharray', [3, 3]);
      map.setPaintProperty('route-dash', 'line-color', '#ffffff');
      map.setPaintProperty('route-dash', 'line-width', 1.2);
      map.setPaintProperty('route-dash', 'line-dasharray', [2, 4]);
      map.setPaintProperty('route-done-line', 'line-color', '#00e5ff');
      map.setPaintProperty('route-done-line', 'line-width', 4.2);
    } else {
      // Classic Highway Asphalt
      map.setPaintProperty('route-shoulder', 'line-color', '#f8fafc');
      map.setPaintProperty('route-shoulder', 'line-width', 13);
      map.setPaintProperty('route-shoulder', 'line-opacity', 0.9);
      map.setPaintProperty('route-asphalt', 'line-color', '#1e293b');
      map.setPaintProperty('route-asphalt', 'line-opacity', 1);
      map.setPaintProperty('route-asphalt', 'line-width', 9.5);
      map.setPaintProperty('route-dash', 'line-opacity', 0.85);
      map.setPaintProperty('route-done-line', 'line-opacity', 0.72);
      map.setPaintProperty('route-asphalt', 'line-dasharray', [1, 0]);
      map.setPaintProperty('route-dash', 'line-color', '#f8fafc');
      map.setPaintProperty('route-dash', 'line-width', 1.8);
      map.setPaintProperty('route-dash', 'line-dasharray', [2.5, 2.5]);
      map.setPaintProperty('route-done-line', 'line-color', '#22c55e');
      map.setPaintProperty('route-done-line', 'line-width', 6);
    }
  }

  function addRouteLayers() {
    if (!state.routeTable || !map) return;
    if (map.getSource('route-full')) {
      map.getSource('route-full').setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: state.routeTable.coords },
        properties: {}
      });
      applyRouteLayerStyle();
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
    applyRouteLayerStyle();
  }

  // ---- UPGRADED: Nearby Places List with Optional Name + Per-Place .GLB Prop & Trigger ----
  function renderLandmarksList() {
    const list = $('landmarks-list');
    list.innerHTML = '';
    const uLbl = unitLabel();

    state.landmarks.forEach((lm, idx) => {
      const trigDisp = kmToDisp(lm.propTriggerKm || 1.5).toFixed(1);
      const div = document.createElement('div');
      div.className = `lm-item${lm.visible ? '' : ' hidden-lm'}`;
      div.innerHTML = `
        <div class="row" style="gap:4px;">
          <button class="btn-icon lm-eye ${lm.visible ? '' : 'off'}" title="दिखाएँ / छुपाएँ">${lm.visible ? '👁️' : '🙈'}</button>
          <input type="text" class="lm-name" value="${lm.name || ''}" placeholder="नाम (खाली = सिर्फ़ 3D Prop)" />
          <button class="btn-icon lm-focus" title="मैप पर इस पिन पर जाएँ">🎯</button>
          <button class="btn-x" title="हटाएँ">✕</button>
        </div>
        <div class="row" style="gap:5px;">
          <input type="text" class="lm-coords" value="${lm.lat.toFixed(5)}, ${lm.lng.toFixed(5)}" placeholder="lat, lng पेस्ट करें..." />
          <select class="lm-scale" style="width:72px; flex-shrink:0;" title="नाम का साइज़">
            <option value="0.8" ${lm.scale === 0.8 ? 'selected' : ''}>0.8x</option>
            <option value="1" ${lm.scale === 1 ? 'selected' : ''}>1.0x</option>
            <option value="1.25" ${lm.scale === 1.25 ? 'selected' : ''}>1.25x</option>
            <option value="1.5" ${lm.scale === 1.5 ? 'selected' : ''}>1.5x</option>
          </select>
        </div>
        <div class="prop-row">
          <div class="row-between">
            <label class="btn-chip" style="cursor:pointer; border-color:var(--accent); color:var(--accent);">
              🧊 ${lm.prop ? lm.prop.name.slice(0, 14) : '+ .GLB / PNG Prop'}
              <input type="file" class="lm-prop-file hidden" accept=".glb,.gltf,model/gltf-binary,model/gltf+json,image/png,image/webp,image/gif" />
            </label>
            ${lm.prop ? '<button class="btn-x lm-prop-clear" title="Prop हटाएँ">✕ Prop</button>' : '<span class="hint">पटाखे / 3D ऑब्जेक्ट</span>'}
          </div>
          ${lm.prop ? `
          <div class="grid-2" style="align-items:center;">
            <label class="mini-label">Prop Size (${lm.propSize.toFixed(1)}x)
              <input type="range" class="lm-prop-size" min="0.5" max="3.5" step="0.1" value="${lm.propSize}" />
            </label>
            <label class="mini-label">Trigger (${uLbl})
              <input type="number" class="lm-prop-trig" step="0.2" min="0.1" max="20" value="${trigDisp}" />
            </label>
          </div>` : ''}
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
        if (map) map.flyTo({ center: [lm.lng, lm.lat], zoom: Math.max(14.5, map.getZoom()), duration: 650 });
        toast(`🎯 "${lm.name || '3D Prop'}" पर फोकस!`);
      });
      div.querySelector('.lm-coords').addEventListener('change', (e) => {
        const parsed = parseCoords(e.target.value);
        if (parsed) {
          lm.lat = parsed.lat; lm.lng = parsed.lng;
          syncInteractiveMarkers();
          if (map) map.flyTo({ center: [lm.lng, lm.lat], zoom: Math.max(14.2, map.getZoom()), duration: 500 });
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
        } else {
          toast('सही फॉर्मेट डालें: 25.75280, 82.68810');
          e.target.value = `${lm.lat.toFixed(5)}, ${lm.lng.toFixed(5)}`;
        }
      });
      div.querySelector('.lm-scale').addEventListener('change', (e) => {
        lm.scale = Number(e.target.value) || 1.0;
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });
      div.querySelector('.lm-prop-file').addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        loadPropAsset(f, (asset) => {
          lm.prop = asset;
          renderLandmarksList();
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
          toast(`✓ 3D Prop जुड़ गया: ${f.name.slice(0, 18)}`);
        });
      });
      const clrBtn = div.querySelector('.lm-prop-clear');
      if (clrBtn) {
        clrBtn.addEventListener('click', () => {
          lm.prop = null;
          renderLandmarksList();
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
        });
      }
      const pSize = div.querySelector('.lm-prop-size');
      if (pSize) {
        pSize.addEventListener('input', (e) => {
          lm.propSize = Number(e.target.value);
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
        });
      }
      const pTrig = div.querySelector('.lm-prop-trig');
      if (pTrig) {
        pTrig.addEventListener('input', (e) => {
          lm.propTriggerKm = Math.max(0.1, dispToKm(Number(e.target.value) || 1.0));
        });
      }
      div.querySelector('.btn-x').addEventListener('click', () => {
        state.landmarks.splice(idx, 1);
        renderLandmarksList();
        syncInteractiveMarkers();
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });
      list.appendChild(div);
    });
  }

  // ---- UPGRADED: Stops List with Per-Stop .GLB Prop + Trigger + Coords + Pick ----
  function renderStopsList() {
    // Always keep stops ordered from Start to End so the first stop on the route is ALWAYS #1 at the top!
    state.stops.sort((a, b) => (a.km || 0) - (b.km || 0));
    const list = $('stops-list');
    list.innerHTML = '';
    const maxKm = state.routeTable ? state.routeTable.totalKm : 35;
    const uLbl = unitLabel();

    state.stops.forEach((st, idx) => {
      const linkedMed = (typeof camDirector !== 'undefined')
        ? camDirector.state.mediaBlocks.find((m) => m.stopId === st.id)
        : null;
      const coordVal = (Number.isFinite(st.lat) && Number.isFinite(st.lng))
        ? `${st.lat.toFixed(5)}, ${st.lng.toFixed(5)}`
        : '';
      const isPicking = state.pickTarget === `stop:${st.id}`;
      const dispVal = kmToDisp(st.km).toFixed(1);
      const trigDisp = kmToDisp(st.propTriggerKm || 1.0).toFixed(1);

      const div = document.createElement('div');
      div.className = 'stop-item';
      div.innerHTML = `
        <div class="stop-head">
          <span>🚩 Stop #${idx + 1} (${dispVal} ${uLbl})</span>
          <div class="row" style="gap:4px;">
            <button class="btn-chip st-pick-btn ${isPicking ? 'active' : ''}" data-sid="${st.id}">📍 Pick</button>
            <button class="btn-x">✕</button>
          </div>
        </div>
        <div class="grid-3">
          <input type="text" class="st-name" value="${st.name}" placeholder="स्टॉप का नाम..." />
          <input type="number" class="st-km" step="0.2" min="0.1" max="${kmToDisp(maxKm).toFixed(1)}" value="${dispVal}" title="${uLbl}" />
          <select class="st-color" title="बोर्ड कलर">
            <option value="green" ${st.color === 'green' ? 'selected' : ''}>Green</option>
            <option value="yellow" ${st.color === 'yellow' ? 'selected' : ''}>Yellow</option>
            <option value="blue" ${st.color === 'blue' ? 'selected' : ''}>Blue</option>
            <option value="red" ${st.color === 'red' ? 'selected' : ''}>Red</option>
            <option value="pill" ${st.color === 'pill' ? 'selected' : ''}>Pill</option>
          </select>
        </div>
        <input type="text" class="lm-coords st-coords" value="${coordVal}" placeholder="Exact Coords: lat, lng" />
        <input type="text" class="st-fact" value="${st.fact || ''}" placeholder="💡 Floating Fact Card text (e.g. NYC Traffic Cost: $1,800/yr)" />
        <div class="grid-2" style="align-items:center;">
          <label class="check-row" style="font-size:10.5px;">
            <input type="checkbox" class="st-confetti" ${st.confetti ? 'checked' : ''} />
            <span>🎉 Confetti</span>
          </label>
          <select class="st-action" title="स्टॉप पर स्पीड">
            <option value="pass" ${st.action === 'pass' ? 'selected' : ''}>Normal Pass (Default)</option>
            <option value="slow" ${st.action === 'slow' ? 'selected' : ''}>Slow Down (धीरे होकर जाए)</option>
            <option value="halt" ${st.action === 'halt' ? 'selected' : ''}>Halt at Stop (ठीक स्टॉप पर रुके)</option>
          </select>
        </div>
        <div class="prop-row" style="border-color:rgba(249,115,22,0.42); background:rgba(249,115,22,0.06);">
          <div class="row-between">
            <label class="btn-chip" style="cursor:pointer; border-color:var(--orange); color:#fdba74;">
              🖼️ ${linkedMed ? '✓ ' + linkedMed.label.slice(0, 14) : '+ Stop Image / Video'}
              <input type="file" class="st-media-file hidden" accept="image/*,video/*" />
            </label>
            ${linkedMed ? '<button class="btn-x st-media-clear" title="Stop Image हटाएँ">✕ Img</button>' : '<span class="hint">Timeline Media Layer में जुड़ेगी</span>'}
          </div>
        </div>
        <div class="prop-row">
          <div class="row-between">
            <label class="btn-chip" style="cursor:pointer; border-color:var(--accent); color:var(--accent);">
              🧊 ${st.prop ? st.prop.name.slice(0, 14) : '+ Stop .GLB Prop'}
              <input type="file" class="st-prop-file hidden" accept=".glb,.gltf,model/gltf-binary,model/gltf+json,image/png,image/webp,image/gif" />
            </label>
            ${st.prop ? '<button class="btn-x st-prop-clear">✕ Prop</button>' : '<span class="hint">3D Prop (Optional)</span>'}
          </div>
          ${st.prop ? `
          <div class="grid-2" style="align-items:center;">
            <label class="mini-label">Size (${(st.propSize || 1.5).toFixed(1)}x)
              <input type="range" class="st-prop-size" min="0.5" max="3.5" step="0.1" value="${st.propSize || 1.5}" />
            </label>
            <label class="mini-label">Trigger (${uLbl})
              <input type="number" class="st-prop-trig" step="0.2" min="0.1" max="20" value="${trigDisp}" />
            </label>
          </div>` : ''}
        </div>
      `;

      div.querySelector('.st-pick-btn').addEventListener('click', () => {
        if (playing) { playing = false; $('btn-play').textContent = '▶ Play'; cancelAnimationFrame(rafId); syncInteractiveMarkers(); }
        setPickTarget(`stop:${st.id}`);
        toast(`📍 मैप पर क्लिक करके "${st.name}" की Exact जगह चुनें!`);
      });

      div.querySelector('.btn-x').addEventListener('click', () => {
        if (typeof camDirector !== 'undefined') camDirector.removeStopMedia(st.id);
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
      div.querySelector('.st-fact').addEventListener('input', (e) => {
        st.fact = e.target.value;
        if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
      });

      div.querySelector('.st-km').addEventListener('input', (e) => {
        const kmVal = dispToKm(parseFloat(e.target.value) || 0.5);
        st.km = Math.max(0.1, Math.min(maxKm, kmVal));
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
            div.querySelector('.st-km').value = kmToDisp(st.km).toFixed(1);
            div.querySelector('.stop-head span').textContent = `🚩 Stop #${idx + 1} (${kmToDisp(st.km).toFixed(1)} ${uLbl})`;
          }
          refreshSpeedProfile();
          syncInteractiveMarkers();
          if (map) map.flyTo({ center: [st.lng, st.lat], zoom: Math.max(14.2, map.getZoom()), duration: 500 });
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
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

      div.querySelector('.st-media-file').addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const stopSec = estimateStopTimeSec(st.km);
        const startAt = Math.max(0, stopSec - 0.8);
        camDirector.addOrUpdateStopMedia({
          stopId: st.id,
          label: st.name || f.name.slice(0, 16),
          startSec: startAt,
          durationSec: 3.2,
          file: f
        });
        renderStopsList();
        toast(`✓ "${st.name}" की Image Timeline में जुड़ गई — Preview में Drag करके सेट करें!`);
      });
      const stMedClr = div.querySelector('.st-media-clear');
      if (stMedClr) {
        stMedClr.addEventListener('click', () => {
          camDirector.removeStopMedia(st.id);
          renderStopsList();
        });
      }

      div.querySelector('.st-prop-file').addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        loadPropAsset(f, (asset) => {
          st.prop = asset;
          st.propSize = st.propSize || 1.5;
          st.propTriggerKm = st.propTriggerKm || 1.0;
          renderStopsList();
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
          toast(`✓ Stop 3D Prop जुड़ गया: ${f.name.slice(0, 18)}`);
        });
      });
      const stClr = div.querySelector('.st-prop-clear');
      if (stClr) {
        stClr.addEventListener('click', () => {
          st.prop = null;
          renderStopsList();
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
        });
      }
      const stSz = div.querySelector('.st-prop-size');
      if (stSz) {
        stSz.addEventListener('input', (e) => {
          st.propSize = Number(e.target.value);
          if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
        });
      }
      const stTr = div.querySelector('.st-prop-trig');
      if (stTr) {
        stTr.addEventListener('input', (e) => {
          st.propTriggerKm = Math.max(0.1, dispToKm(Number(e.target.value) || 1.0));
        });
      }

      list.appendChild(div);
    });
  }

  function getClipTimingSuggestion(clip) {
    const totalKm = state.routeTable ? state.routeTable.totalKm : 27;
    const rangeKm = Math.max(0.1, clip.endKm - clip.startKm);
    const slotSec = (rangeKm / totalKm) * state.durationSec;
    if (clip.type === 'video' && clip.mediaDurSec > 0) {
      if (clip.mediaDurSec > slotSec) return `1.0x पर ${slotSec.toFixed(1)}s चलेगा (${(clip.mediaDurSec - slotSec).toFixed(1)}s कट)`;
      return `1.0x पर पूरा ${clip.mediaDurSec.toFixed(1)}s चलेगा`;
    }
    return `स्लॉट: ~${slotSec.toFixed(1)}s (${kmToDisp(clip.startKm).toFixed(1)}–${kmToDisp(clip.endKm).toFixed(1)} ${unitLabel()})`;
  }

  function renderClipsList() {
    const list = $('clips-list');
    list.innerHTML = '';
    const maxKm = state.routeTable ? state.routeTable.totalKm : 30;
    const uLbl = unitLabel();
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
          <input type="number" class="c-start" step="0.5" min="0" max="${kmToDisp(maxKm).toFixed(1)}" value="${kmToDisp(clip.startKm).toFixed(1)}" />
          <input type="number" class="c-end" step="0.5" min="0.5" max="${kmToDisp(maxKm).toFixed(1)}" value="${kmToDisp(clip.endKm).toFixed(1)}" />
          <span class="hint">${uLbl}</span>
        </div>
        <div class="timeline-bar"><div class="timeline-fill" style="left:${leftPct}%; width:${widthPct}%;"></div></div>
        <div class="clip-suggestion">${getClipTimingSuggestion(clip)}</div>
        <div class="grid-2">
          <select class="c-pos">
            <option value="custom" ${clip.position === 'custom' ? 'selected' : ''}>Custom (Drag करें)</option>
            <option value="center" ${clip.position === 'center' ? 'selected' : ''}>Card: Center</option>
            <option value="top" ${clip.position === 'top' ? 'selected' : ''}>Card: Top</option>
            <option value="bottom" ${clip.position === 'bottom' ? 'selected' : ''}>Card: Bottom</option>
            <option value="pip_full" ${clip.position === 'pip_full' ? 'selected' : ''}>PiP Swap (Clip Full)</option>
          </select>
          <select class="c-pip">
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
        clip.startKm = Math.max(0, Math.min(clip.endKm - 0.2, dispToKm(parseFloat(e.target.value) || 0)));
        renderClipsList();
      });
      div.querySelector('.c-end').addEventListener('input', (e) => {
        clip.endKm = Math.min(maxKm, Math.max(clip.startKm + 0.2, dispToKm(parseFloat(e.target.value) || 0.5)));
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
          v.src = clip.url; v.muted = true; v.playsInline = true; v.preload = 'auto';
          v.addEventListener('loadedmetadata', () => {
            clip.mediaDurSec = Number.isFinite(v.duration) ? v.duration : 0;
            renderClipsList();
          });
          clip.videoEl = v; clip.imgEl = null;
        } else {
          clip.type = 'image';
          const im = new Image(); im.src = clip.url;
          clip.imgEl = im; clip.videoEl = null;
        }
        renderClipsList();
      });
      list.appendChild(div);
    });
  }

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

    const zStart = Math.max(state.zoom, state.startHookZoom);
    const zoomOutFrac = t < 0.35 ? 0 : Math.min(1, (t - 0.35) / 0.65);
    const zEase = zoomOutFrac < 0.5 ? 2 * zoomOutFrac * zoomOutFrac : 1 - Math.pow(-2 * zoomOutFrac + 2, 2) / 2;
    base.targetZoom = zStart + (state.zoom - zStart) * zEase;

    if (state.hookMode === 'sky_drop') {
      base.tiltAdd = (1 - zEase) * 14;
      if (t < 0.36) {
        const p = t / 0.36, p2 = p * p;
        base.offY = -260 * (1 - p2);
        base.scaleX = 1.95 - 0.95 * p2;
        base.scaleY = 2.10 - 1.10 * p2;
        base.alpha = Math.min(1, p * 4.5);
        base.shadowScale = 0.25 + 0.75 * p2;
      } else {
        const q = (t - 0.36) / 0.64;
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
      base.scaleX = pop; base.scaleY = pop;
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
    } else if (state.hookMode === 'double_circle') {
      // 2 full 360° circular orbit loops around start spot before launching onto the route!
      base.tiltAdd = (1 - zEase) * 10;
      const theta = t * Math.PI * 4; // 2 complete rounds
      const radiusFade = t < 0.82 ? 1.0 : Math.max(0, (1 - t) / 0.18);
      const rPx = 36 * radiusFade;
      base.offX = Math.cos(theta) * rPx;
      base.offY = Math.sin(theta) * rPx * 0.68;
      base.extraRot = theta + Math.PI / 2;
      base.ringProg = (t * 2) % 1;
      base.sparksProg = t;
    }
    return base;
  }

  function drawHookUnderFx(c, x, y, hookFx) {
    if (!hookFx || !hookFx.active) return;
    if (hookFx.shadowScale > 0) {
      c.save();
      c.fillStyle = `rgba(0, 0, 0, ${0.42 * hookFx.shadowScale})`;
      c.beginPath(); c.ellipse(x, y + 6, 26 * hookFx.shadowScale, 12 * hookFx.shadowScale, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    }
    if (hookFx.ringProg >= 0 && hookFx.ringProg <= 1) {
      const p = hookFx.ringProg;
      c.save();
      c.globalAlpha = Math.max(0, 1 - p) * 0.85;
      c.strokeStyle = '#00e5ff'; c.lineWidth = Math.max(1.2, 4.5 * (1 - p));
      c.beginPath(); c.arc(x, y, 14 + p * 76, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = '#facc15'; c.lineWidth = Math.max(1, 3.2 * (1 - p));
      c.beginPath(); c.arc(x, y, 8 + p * 48, 0, Math.PI * 2); c.stroke();
      c.restore();
    }
    if (hookFx.sparksProg >= 0 && hookFx.sparksProg <= 1) {
      const p = hookFx.sparksProg;
      c.save();
      c.globalAlpha = Math.max(0, 1 - p * 1.1);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + 0.3;
        const dist = 12 + p * (42 + (i % 3) * 18);
        c.fillStyle = i % 2 === 0 ? '#facc15' : '#ffffff';
        c.beginPath(); c.arc(x + Math.cos(a) * dist, y + Math.sin(a) * dist * 0.65, Math.max(1.2, 3.8 * (1 - p)), 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }
  }

  function getDynamicZoom(km, activeClip, isEndHold, endHoldFrac, hookFx) {
    if (hookFx && hookFx.active) return Math.min(18.0, hookFx.targetZoom);
    if (isEndHold && state.endHoldSec > 0) {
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

  // ---- UPGRADED: Darker Focus-Preserving Subtle Moving Border ----
  function drawFlowingWaveBorder(c, w, h, sec) {
    if (state.borderStyle === 'none') return;
    const bw = Math.max(1, state.borderWidth);
    const angle = (sec * 1.15) % (Math.PI * 2);

    c.save();
    let strokeStyle;
    if (typeof c.createConicGradient === 'function') {
      const grad = c.createConicGradient(angle, w / 2, h / 2);
      if (state.borderStyle === 'dark_obsidian') {
        grad.addColorStop(0.00, '#090e1a');
        grad.addColorStop(0.25, '#6b4f12');
        grad.addColorStop(0.50, '#111827');
        grad.addColorStop(0.75, '#47360d');
        grad.addColorStop(1.00, '#090e1a');
      } else if (state.borderStyle === 'dark_slate') {
        grad.addColorStop(0.00, '#070b14');
        grad.addColorStop(0.30, '#1e293b');
        grad.addColorStop(0.60, '#0f172a');
        grad.addColorStop(0.85, '#334155');
        grad.addColorStop(1.00, '#070b14');
      } else if (state.borderStyle === 'dark_emerald') {
        grad.addColorStop(0.00, '#061510');
        grad.addColorStop(0.30, '#14532d');
        grad.addColorStop(0.60, '#0a1914');
        grad.addColorStop(0.85, '#166534');
        grad.addColorStop(1.00, '#061510');
      } else if (state.borderStyle === 'cyan_gold') {
        grad.addColorStop(0.00, '#0e4f5c');
        grad.addColorStop(0.28, '#85640f');
        grad.addColorStop(0.55, '#114d29');
        grad.addColorStop(0.80, '#85640f');
        grad.addColorStop(1.00, '#0e4f5c');
      } else {
        grad.addColorStop(0.00, '#7c3f0b');
        grad.addColorStop(0.33, '#64748b');
        grad.addColorStop(0.66, '#0f4c14');
        grad.addColorStop(1.00, '#7c3f0b');
      }
      strokeStyle = grad;
    } else {
      strokeStyle = '#1e293b';
    }

    c.strokeStyle = strokeStyle;
    c.lineWidth = bw * 2;
    c.strokeRect(0, 0, w, h);
    c.restore();
  }

  // ---- UPGRADED: Top Header with Big Bold Golden Title + 0 under Start & Total KM/Mi under End ----
  function makeTitleGradient(c, x1, x2) {
    if (state.headerGrad === 'custom') return state.headerColor || '#facc15';
    const g = c.createLinearGradient(x1, 0, x2, 0);
    if (state.headerGrad === 'cyan_gold') {
      g.addColorStop(0, '#00e5ff'); g.addColorStop(0.5, '#facc15'); g.addColorStop(1, '#4ade80');
    } else if (state.headerGrad === 'sunset_fire') {
      g.addColorStop(0, '#fde047'); g.addColorStop(0.5, '#fb923c'); g.addColorStop(1, '#f472b6');
    } else if (state.headerGrad === 'emerald_gold') {
      g.addColorStop(0, '#4ade80'); g.addColorStop(0.5, '#fde047'); g.addColorStop(1, '#22c55e');
    } else if (state.headerGrad === 'pure_white') {
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#e2e8f0');
    } else {
      g.addColorStop(0, '#fef08a'); g.addColorStop(0.45, '#facc15'); g.addColorStop(0.75, '#f59e0b'); g.addColorStop(1, '#fef08a');
    }
    return g;
  }

  function drawTopDistanceBar(c, w, hCanvas, curKm, totalKm, driveFrac) {
    lastHeaderRect = null;
    if (!state.showTopBar) return 10;
    const padX = 12;
    const barW = Math.min(w - padX * 2, 376);
    const fs = Math.max(11, Math.min(24, state.headerSize));
    const gap = Math.max(8, Math.min(36, state.headerGap || 18));
    const h = Math.round(fs + gap + 28);

    const centerX = w * ((state.headerXPct ?? 50) / 100);
    const x = Math.max(6, Math.min(w - barW - 6, Math.round(centerX - barW / 2)));
    const y = Math.max(6, Math.min(hCanvas - h - 10, Math.round(state.headerYPx ?? 10)));
    lastHeaderRect = { cx: x, cy: y, cw: barW, ch: h };

    c.save();
    c.fillStyle = 'rgba(7, 11, 20, 0.88)';
    c.strokeStyle = (!exporting && state.headerUnlocked) ? '#00e5ff' : 'rgba(250, 204, 21, 0.34)';
    c.lineWidth = (!exporting && state.headerUnlocked) ? 2.2 : 1.25;
    if (!exporting && state.headerUnlocked) c.setLineDash([5, 3]);
    c.beginPath(); c.roundRect(x, y, barW, h, 13); c.fill(); c.stroke();
    c.setLineDash([]);

    // 1. Big Bold Header Title (Start ➔ End)
    const titleStr = (state.headerTitle && state.headerTitle.trim())
      ? state.headerTitle.trim()
      : `${state.start.name} ➔ ${state.end.name}`;
    const titleY = y + Math.round(fs * 0.72) + 5;
    c.font = `800 ${fs}px "Noto Sans Devanagari", "Poppins", "Inter", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.shadowColor = 'rgba(0,0,0,0.85)';
    c.shadowBlur = 5;
    c.fillStyle = makeTitleGradient(c, x + 16, x + barW - 16);
    c.fillText(titleStr, x + barW / 2, titleY, barW - 20);
    c.shadowBlur = 0;

    // 2. Road Track Progress Bar positioned cleanly by state.headerGap below Title!
    const lineX1 = x + 22;
    const lineX2 = x + barW - 22;
    const lineY = titleY + Math.round(fs * 0.45) + gap;

    c.strokeStyle = '#334155';
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(lineX1, lineY); c.lineTo(lineX2, lineY); c.stroke();

    c.strokeStyle = 'rgba(248,250,252,0.75)';
    c.lineWidth = 1.1;
    c.setLineDash([4, 4]);
    c.beginPath(); c.moveTo(lineX1, lineY); c.lineTo(lineX2, lineY); c.stroke();
    c.setLineDash([]);

    const carX = lineX1 + (lineX2 - lineX1) * Math.min(1, Math.max(0, driveFrac));
    c.strokeStyle = '#22c55e';
    c.lineWidth = 4.5;
    c.beginPath(); c.moveTo(lineX1, lineY); c.lineTo(carX, lineY); c.stroke();

    drawMapPin(c, lineX1, lineY + 1, '#22c55e');
    drawMapPin(c, lineX2, lineY + 1, '#ef4444');

    // 3. "0" under Start Pin & Total KM/Miles under End Pin + Live counter centered below
    const labelY = lineY + 13;
    c.font = '800 9.5px Inter, sans-serif';
    c.fillStyle = '#86efac';
    c.textAlign = 'left';
    c.fillText('0', lineX1 - 3, labelY);

    c.fillStyle = '#fde047';
    c.textAlign = 'right';
    c.fillText(fmtDist(totalKm, state.unit === 'mi' ? 1 : 0), lineX2 + 6, labelY);

    const curStr = state.unit === 'mi'
      ? `${kmToDisp(curKm).toFixed(1)} mi`
      : `${Math.round(curKm)} km`;
    c.fillStyle = '#7dd3fc';
    c.textAlign = 'center';
    c.fillText(curStr, x + barW / 2, labelY);

    // 4. Mini Vehicle Icon on Progress Bar
    c.save();
    c.translate(carX, lineY - 2);
    if (state.routeMode === 'train' || state.vehicle === 'train') {
      c.font = '13px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('🚆', 0, -2);
    } else if (state.routeMode === 'flight' || state.vehicle === 'flight') {
      c.font = '13px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('✈️', 0, -2);
    } else if (state.vehicle === 'runner' || state.vehicle === 'santa') {
      c.font = '12.5px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(state.vehicle === 'santa' ? '🎅' : '🏃', 0, -2);
    } else if (state.vehicle === 'cycle') {
      c.font = '12.5px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('🚴', 0, -2);
    } else {
      c.fillStyle = state.vehicle === 'bus' ? '#f59e0b' : '#ffffff';
      c.beginPath();
      c.moveTo(-9, 1); c.lineTo(-8, -3.5); c.lineTo(-4, -7); c.lineTo(4, -7);
      c.lineTo(7.5, -3); c.lineTo(9, -2); c.lineTo(9, 1); c.closePath();
      c.fill();
      c.fillStyle = '#0ea5e9';
      c.beginPath();
      c.moveTo(-3.2, -6); c.lineTo(3.2, -6); c.lineTo(5.5, -3); c.lineTo(-4.8, -3); c.closePath();
      c.fill();
      c.fillStyle = '#0f172a';
      c.beginPath(); c.arc(-4.8, 1.5, 2.2, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(4.8, 1.5, 2.2, 0, Math.PI * 2); c.fill();
    }
    c.restore();

    c.restore();
    return y + h;
  }

  // ---- NEW: Top-Left Country Flag Overlay (Built-in Waving Flag OR Custom 3D .GLB Flag) ----
  function drawCountryFlagOverlay(c, w, h, topBarBottomY, sec) {
    lastFlagRect = null;
    if (!state.showFlag) return;
    const sc = state.flagSize || 1.0;
    const boxW = Math.round(54 * sc);
    const boxH = Math.round(46 * sc);

    let x = 14;
    let y = (topBarBottomY || 12) + 10;
    if (state.flagPos === 'tr') {
      x = Math.max(14, w - boxW - 14);
      y = (topBarBottomY || 12) + 10;
    } else if (state.flagPos === 'bl') {
      x = 14;
      y = Math.max(70, h - boxH - 22);
    } else if (state.flagPos === 'custom') {
      x = Math.max(8, Math.min(w - boxW - 8, Math.round(w * (state.flagXPct / 100) - boxW / 2)));
      y = Math.max(10, Math.min(h - boxH - 10, Math.round(h * (state.flagYPct / 100) - boxH / 2)));
    }

    lastFlagRect = { cx: x - 4, cy: y - 4, cw: boxW + 8, ch: boxH + 8 };

    if (state.flagCountry === 'custom' && state.flagCustom) {
      const sz = Math.round(62 * sc);
      if (state.flagCustom.type === 'glb') {
        const snap = renderSharedPropGlb(state.flagCustom, sec, 0, 0, true);
        if (snap) c.drawImage(snap, x - 4, y - 4, sz, sz);
      } else if (state.flagCustom.img) {
        const im = state.flagCustom.img;
        const r = sz / Math.max(im.naturalWidth || 1, im.naturalHeight || 1);
        c.drawImage(im, x, y, (im.naturalWidth || sz) * r, (im.naturalHeight || sz) * r);
      }
      return;
    }

    // Crisp Built-in Waving Flag with Glass Badge
    const fw = Math.round(44 * sc);
    const fh = Math.round(28 * sc);
    const code = state.flagCountry || 'IN';

    c.save();
    c.translate(x, y);
    c.shadowColor = 'rgba(0,0,0,0.65)';
    c.shadowBlur = 8;

    // Flagpole
    c.strokeStyle = '#e2e8f0';
    c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, fh + 14 * sc); c.stroke();
    c.fillStyle = '#facc15';
    c.beginPath(); c.arc(0, 0, 2.8, 0, Math.PI * 2); c.fill();

    // Gentle wave transform
    const wave = Math.sin(sec * 4.2) * 1.6;
    c.translate(2, 2);
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(fw * 0.5, wave, fw, 0);
    c.lineTo(fw, fh);
    c.quadraticCurveTo(fw * 0.5, fh + wave, 0, fh);
    c.closePath();
    c.save();
    c.clip();

    if (code === 'IN') {
      c.fillStyle = '#FF9933'; c.fillRect(0, -4, fw, fh / 3 + 4);
      c.fillStyle = '#FFFFFF'; c.fillRect(0, fh / 3, fw, fh / 3);
      c.fillStyle = '#138808'; c.fillRect(0, (fh * 2) / 3, fw, fh / 3 + 4);
      c.strokeStyle = '#000080'; c.lineWidth = 1.2;
      c.beginPath(); c.arc(fw / 2, fh / 2 + wave * 0.35, fh * 0.14, 0, Math.PI * 2); c.stroke();
    } else if (code === 'US') {
      const sh = fh / 7;
      for (let i = 0; i < 7; i++) {
        c.fillStyle = i % 2 === 0 ? '#B22234' : '#FFFFFF';
        c.fillRect(0, i * sh - 2, fw, sh + 3);
      }
      c.fillStyle = '#3C3B6E';
      c.fillRect(0, -2, fw * 0.44, fh * 0.56);
    } else if (code === 'GB') {
      c.fillStyle = '#012169'; c.fillRect(0, -4, fw, fh + 8);
      c.strokeStyle = '#FFFFFF'; c.lineWidth = fh * 0.24;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(fw, fh); c.moveTo(fw, 0); c.lineTo(0, fh); c.stroke();
      c.strokeStyle = '#C8102E'; c.lineWidth = fh * 0.10;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(fw, fh); c.moveTo(fw, 0); c.lineTo(0, fh); c.stroke();
      c.fillStyle = '#FFFFFF'; c.fillRect(fw * 0.41, -4, fw * 0.18, fh + 8); c.fillRect(0, fh * 0.36, fw, fh * 0.28);
      c.fillStyle = '#C8102E'; c.fillRect(fw * 0.45, -4, fw * 0.10, fh + 8); c.fillRect(0, fh * 0.42, fw, fh * 0.16);
    } else if (code === 'CA') {
      c.fillStyle = '#FF0000'; c.fillRect(0, -4, fw * 0.25, fh + 8); c.fillRect(fw * 0.75, -4, fw * 0.25, fh + 8);
      c.fillStyle = '#FFFFFF'; c.fillRect(fw * 0.25, -4, fw * 0.5, fh + 8);
      c.fillStyle = '#FF0000'; c.beginPath(); c.arc(fw / 2, fh / 2, fh * 0.2, 0, Math.PI * 2); c.fill();
    } else if (code === 'FR') {
      c.fillStyle = '#0055A4'; c.fillRect(0, -4, fw / 3, fh + 8);
      c.fillStyle = '#FFFFFF'; c.fillRect(fw / 3, -4, fw / 3, fh + 8);
      c.fillStyle = '#EF4135'; c.fillRect((fw * 2) / 3, -4, fw / 3 + 2, fh + 8);
    } else if (code === 'DE') {
      c.fillStyle = '#000000'; c.fillRect(0, -4, fw, fh / 3 + 4);
      c.fillStyle = '#DD0000'; c.fillRect(0, fh / 3, fw, fh / 3);
      c.fillStyle = '#FFCE00'; c.fillRect(0, (fh * 2) / 3, fw, fh / 3 + 4);
    } else if (code === 'JP') {
      c.fillStyle = '#FFFFFF'; c.fillRect(0, -4, fw, fh + 8);
      c.fillStyle = '#BC002D'; c.beginPath(); c.arc(fw / 2, fh / 2, fh * 0.28, 0, Math.PI * 2); c.fill();
    } else {
      c.fillStyle = '#00008B'; c.fillRect(0, -4, fw, fh + 8);
      c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(fw * 0.72, fh * 0.5, 2.5, 0, Math.PI * 2); c.fill();
    }
    c.restore();

    c.strokeStyle = 'rgba(255,255,255,0.65)';
    c.lineWidth = 1;
    c.stroke();
    c.restore();
  }

  // ---- UPGRADED: Multi-Line Premium End Summary Card with Custom Detail Size ----
  function drawEndSummaryCard(c, w, h, endHoldFrac, totalKm) {
    lastSummaryRect = null;
    if (!state.showSummary || endHoldFrac <= 0) return;
    const alpha = Math.min(1, endHoldFrac * 2.5);
    const preset = REGION_PRESETS[state.region] || REGION_PRESETS.india_hi;

    const rawDetail = (state.summaryText || `${state.start.name} ➔ ${state.end.name}`).trim();
    const lines = rawDetail.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) lines.push(`${state.start.name} ➔ ${state.end.name}`);

    const detailFs = Math.max(9.5, Math.min(20, state.summaryDetailSize || 12.5));
    const lineH = Math.round(detailFs * 1.42);
    const cardW = Math.min(w - 28, 344);
    const cardH = Math.round(78 + lines.length * lineH);

    let cx = Math.round((w * (state.summaryXPct / 100)) - cardW / 2);
    let cy = Math.round((h * (state.summaryYPct / 100)) - cardH / 2);
    cx = Math.max(10, Math.min(w - cardW - 10, cx));
    cy = Math.max(66, Math.min(h - cardH - 18, cy));
    lastSummaryRect = { cx, cy, cw: cardW, ch: cardH };

    c.save();
    c.globalAlpha = alpha;
    c.shadowColor = 'rgba(0,0,0,0.78)';
    c.shadowBlur = 26;

    const bgGrad = c.createLinearGradient(cx, cy, cx + cardW, cy + cardH);
    bgGrad.addColorStop(0, 'rgba(13, 19, 36, 0.94)');
    bgGrad.addColorStop(1, 'rgba(7, 10, 20, 0.96)');
    c.fillStyle = bgGrad;
    c.beginPath(); c.roundRect(cx, cy, cardW, cardH, 16); c.fill();
    c.shadowBlur = 0;

    const brdGrad = c.createLinearGradient(cx, cy, cx + cardW, cy + cardH);
    brdGrad.addColorStop(0, '#facc15');
    brdGrad.addColorStop(0.5, '#00e5ff');
    brdGrad.addColorStop(1, '#f59e0b');
    c.strokeStyle = brdGrad;
    c.lineWidth = 2.2;
    c.beginPath(); c.roundRect(cx, cy, cardW, cardH, 16); c.stroke();

    c.fillStyle = 'rgba(250, 204, 21, 0.08)';
    c.beginPath(); c.roundRect(cx + 2, cy + 2, cardW - 4, 30, [14, 14, 0, 0]); c.fill();

    // Bold Golden Title
    const tGrad = c.createLinearGradient(cx + 30, cy, cx + cardW - 30, cy);
    tGrad.addColorStop(0, '#fef08a');
    tGrad.addColorStop(0.5, '#facc15');
    tGrad.addColorStop(1, '#fb923c');
    c.font = '800 17px "Noto Sans Devanagari", "Poppins", "Inter", sans-serif';
    c.fillStyle = tGrad;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(state.summaryTitle || preset.sumTitle, cx + cardW / 2, cy + 22, cardW - 24);

    // Multi-line Crisp White Detail Text
    c.font = `700 ${detailFs}px "Noto Sans Devanagari", "Inter", sans-serif`;
    c.fillStyle = '#f8fafc';
    const firstLineY = cy + 44 + detailFs * 0.25;
    lines.forEach((ln, idx) => {
      c.fillText(ln, cx + cardW / 2, firstLineY + idx * lineH, cardW - 24);
    });

    // Distance Pill Badge at bottom
    const distBadge = `${preset.totalLabel}: ${fmtDist(totalKm, state.unit === 'mi' ? 1 : 0)}`;
    c.font = '800 12px Inter, sans-serif';
    const bw = Math.min(cardW - 30, c.measureText(distBadge).width + 24);
    const pillY = cy + cardH - 31;
    c.fillStyle = 'rgba(0, 229, 255, 0.14)';
    c.strokeStyle = 'rgba(0, 229, 255, 0.55)';
    c.lineWidth = 1.2;
    c.beginPath(); c.roundRect(cx + (cardW - bw) / 2, pillY, bw, 23, 99); c.fill(); c.stroke();
    c.fillStyle = '#7dd3fc';
    c.fillText(distBadge, cx + cardW / 2, pillY + 12);
    c.restore();
  }

  function drawPhotoPin(c, w, h, baseX, baseY, obj, color, zoomScale = 1.0) {
    if (!obj.name || baseX < -80 || baseX > w + 80 || baseY < -80 || baseY > h + 80) return;
    const x = baseX + (obj.offX || 0);
    const y = baseY + (obj.offY || 0);
    const s = state.pinSize * zoomScale;
    const r = Math.round(18 * s);
    const stemH = Math.round(14 * s);
    const cy = y - stemH - r;

    if (Math.hypot(obj.offX || 0, obj.offY || 0) > 4) {
      c.save();
      c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.2; c.setLineDash([3, 3]);
      c.beginPath(); c.moveTo(baseX, baseY); c.lineTo(x, y); c.stroke(); c.setLineDash([]);
      c.fillStyle = color; c.beginPath(); c.arc(baseX, baseY, 3.5, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    let rect = { cx: x - r, cy: cy - r, cw: r * 2, ch: r * 2 + stemH };
    c.save();
    if (obj.pinImg) {
      c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 10;
      c.fillStyle = color;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x - r * 0.48, cy + r * 0.72); c.lineTo(x + r * 0.48, cy + r * 0.72); c.closePath(); c.fill();
      c.beginPath(); c.arc(x, cy, r + 2.5, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;

      c.save();
      c.beginPath(); c.arc(x, cy, r, 0, Math.PI * 2); c.clip();
      const iw = obj.pinImg.naturalWidth || 1, ih = obj.pinImg.naturalHeight || 1;
      const sc = Math.max((r * 2) / iw, (r * 2) / ih);
      c.drawImage(obj.pinImg, x - (iw * sc) / 2, cy - (ih * sc) / 2, iw * sc, ih * sc);
      c.restore();

      c.strokeStyle = '#ffffff'; c.lineWidth = 2;
      c.beginPath(); c.arc(x, cy, r, 0, Math.PI * 2); c.stroke();
      drawTagFixed(c, w, h, x, cy - r - Math.round(15 * zoomScale), obj.name, color, zoomScale);
    } else {
      drawMapPin(c, x, y, color);
      drawTagFixed(c, w, h, x, y - Math.round(28 * zoomScale), obj.name, color, zoomScale);
      rect = { cx: x - 48, cy: y - 44, cw: 96, ch: 46 };
    }
    c.restore();
    return rect;
  }

  // ---- Draw Triggered 3D .GLB / PNG Prop at a Stop or Nearby Place ----
  function drawDynamicProp(c, w, h, px, py, prop, sizeMul, distKm, triggerKm, sec) {
    if (!prop) return;
    const trig = Math.max(0.1, triggerKm || 1.2);
    if (distKm > trig) return;
    if (px < -120 || px > w + 120 || py < -120 || py > h + 120) return;

    const prox = Math.max(0, 1 - distKm / trig);
    const pop = Math.min(1, prox * 2.5);
    const sz = Math.round(64 * (sizeMul || 1.5) * (0.65 + 0.35 * pop));

    c.save();
    c.globalAlpha = pop;
    if (prop.type === 'glb') {
      const snap = renderSharedPropGlb(prop, sec, smoothTilt, 0);
      if (snap) c.drawImage(snap, px - sz / 2, py - sz * 0.72, sz, sz);
    } else if (prop.img) {
      const im = prop.img;
      const r = sz / Math.max(im.naturalWidth || 1, im.naturalHeight || 1);
      const dw = (im.naturalWidth || sz) * r;
      const dh = (im.naturalHeight || sz) * r;
      c.drawImage(im, px - dw / 2, py - dh * 0.75, dw, dh);
    }
    c.restore();
  }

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
        popScale = 1 + Math.min(1, endHoldFrac * 2.5) * 0.16;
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
    if (isEndHold) {
      const glow = c.createRadialGradient(kx, ky + baseSize * 0.18, 4, kx, ky + baseSize * 0.18, baseSize * 0.48);
      glow.addColorStop(0, 'rgba(250, 204, 21, 0.42)');
      glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
      c.fillStyle = glow;
      c.beginPath(); c.arc(kx, ky + baseSize * 0.18, baseSize * 0.48, 0, Math.PI * 2); c.fill();
    }

    if (state.kids.type === 'glb' && kidsRoot) {
      const snap = renderKidsSnapshot(sec, smoothTilt);
      if (snap) c.drawImage(snap, kx - baseSize / 2, ky - baseSize / 2, baseSize, baseSize);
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

  function drawLandmarks(c, w, h, vehLat, vehLng, sec) {
    if (!state.showLandmarks) return;
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';

    state.landmarks.forEach((lm) => {
      if (!lm.visible) return;
      const pt = map.project([lm.lng, lm.lat]);
      const dKm = (Number.isFinite(vehLat) && Number.isFinite(vehLng))
        ? haversineKm(vehLat, vehLng, lm.lat, lm.lng)
        : 0;

      // Render attached 3D Prop (e.g., Firecrackers) when vehicle is within Trigger range!
      if (lm.prop) {
        drawDynamicProp(c, w, h, pt.x, pt.y, lm.prop, lm.propSize, dKm, lm.propTriggerKm, sec);
      }

      if (!lm.name || !lm.name.trim()) return;
      if (pt.x < 10 || pt.x > w - 10 || pt.y < 68 || pt.y > h - 22) return;

      let alpha = 0.92;
      let proxScale = 1.0;

      if (state.lmVis === 'proximity' && Number.isFinite(vehLat) && Number.isFinite(vehLng)) {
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
      const labelTxt = lm.name.trim();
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
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.shadowColor = 'rgba(0,0,0,0.85)'; c.shadowBlur = 6;
    c.fillStyle = 'rgba(248, 250, 252, 0.46)';
    c.fillText('N', w / 2, state.showTopBar ? 80 : pad + 6);
    c.fillText('S', w / 2, h - pad - 12);
    c.fillText('W', pad + 6, h / 2);
    c.fillText('E', w - pad - 6, h / 2);
    c.restore();
  }

  function drawMiniGift(c, size, pal) {
    const s = size;
    c.fillStyle = pal.box;
    c.beginPath(); c.roundRect(-s / 2, -s / 2, s, s, 2.2); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.28)'; c.lineWidth = 0.8; c.stroke();
    c.fillStyle = pal.rib;
    c.fillRect(-s * 0.14, -s / 2, s * 0.28, s);
    c.fillRect(-s / 2, -s * 0.14, s, s * 0.28);
    c.strokeStyle = pal.rib; c.lineWidth = 1.6;
    c.beginPath();
    c.arc(-s * 0.22, -s * 0.56, s * 0.19, 0, Math.PI * 2);
    c.arc(s * 0.22, -s * 0.56, s * 0.19, 0, Math.PI * 2);
    c.stroke();
  }

  function drawFlower(c, r, petalColor) {
    c.fillStyle = petalColor;
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI * 2) / 5;
      c.beginPath(); c.ellipse(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * 0.44, r * 0.28, a, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#fef08a'; c.beginPath(); c.arc(0, 0, r * 0.27, 0, Math.PI * 2); c.fill();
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
    c.closePath(); c.fill();
  }

  function drawPetal(c, r, color) {
    c.fillStyle = color;
    c.beginPath(); c.ellipse(0, 0, r * 0.74, r * 0.38, 0, 0, Math.PI * 2); c.fill();
  }

  function renderConfettiParticle(c, px, py, rot, flip, size, kind, idx) {
    c.save();
    c.translate(px, py);
    c.rotate(rot);
    if (kind === 'gift') drawMiniGift(c, size * 1.28, GIFT_PALETTES[idx % GIFT_PALETTES.length]);
    else if (kind === 'flower') drawFlower(c, size * 0.78, FLOWER_COLORS[idx % FLOWER_COLORS.length]);
    else if (kind === 'petal') { c.scale(1, Math.max(0.28, Math.abs(Math.cos(flip)))); drawPetal(c, size * 0.78, FLOWER_COLORS[idx % FLOWER_COLORS.length]); }
    else if (kind === 'star') drawSparkleStar(c, size * 0.70, idx % 2 === 0 ? '#fef08a' : '#ffffff');
    else {
      c.scale(1, Math.max(0.22, Math.abs(Math.cos(flip))));
      const colA = CONFETTI_COLORS[idx % CONFETTI_COLORS.length];
      const colB = CONFETTI_COLORS[(idx + 2) % CONFETTI_COLORS.length];
      const grad = c.createLinearGradient(-size / 2, 0, size / 2, 0);
      grad.addColorStop(0, colA); grad.addColorStop(0.5, '#ffffff'); grad.addColorStop(1, colB);
      c.fillStyle = grad; c.fillRect(-size / 2, -size * 0.3, size, size * 0.6);
    }
    c.restore();
  }

  function pickParticleKind(i) {
    if (state.confettiTheme === 'flowers_gold') {
      const m = i % 10; return m < 4 ? 'flower' : m < 7 ? 'petal' : m < 9 ? 'foil' : 'star';
    }
    if (state.confettiTheme === 'neon_party') {
      const m = i % 10; return m < 6 ? 'foil' : m < 9 ? 'star' : 'gift';
    }
    const m = i % 10;
    return m < 2 ? 'gift' : m < 4 ? 'flower' : m < 6 ? 'petal' : m < 8 ? 'foil' : 'star';
  }

  function drawSingleConfettiWave(c, cx, cy, waveAge, isBig, w, h, waveIdx) {
    const dur = isBig ? 2.15 : 1.25;
    if (waveAge < 0 || waveAge > dur) return;
    const t = waveAge / dur;
    const alpha = Math.max(0, 1 - Math.pow(t, 2.4));
    const seedBase = waveIdx * 517;

    c.save();
    if (isBig && waveAge < 0.65) {
      const rp = waveAge / 0.65;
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

    c.globalAlpha = alpha;
    const centerCount = isBig ? 60 : 32;
    for (let i = 0; i < centerCount; i++) {
      const idx = seedBase + i;
      const seed = (idx + 1) * 137.508;
      const angle = (seed % 360) * (Math.PI / 180);
      const speed = (isBig ? 120 : 58) + ((idx * 41) % (isBig ? 240 : 88));
      const drag = 1 - Math.exp(-2.1 * waveAge);
      const sway = Math.sin(waveAge * (3.5 + (i % 4)) + seed) * (isBig ? 16 : 6) * t;
      const px = cx + Math.cos(angle) * speed * drag * 0.9 + sway;
      const py = cy + Math.sin(angle) * speed * drag * 0.9 - (isBig ? 130 : 48) * drag + (isBig ? 250 : 105) * t * t;
      const rot = seed + waveAge * (i % 2 === 0 ? 5.2 : -5.2);
      const flip = seed + waveAge * (6.2 + (i % 5));
      const size = isBig ? (11 + (i % 5) * 1.5) : 8.5;
      renderConfettiParticle(c, px, py, rot, flip, size, isBig ? pickParticleKind(idx) : (i % 4 === 0 ? 'star' : 'foil'), idx);
    }

    if (isBig) {
      const cannons = [{ ox: -4, oy: h * 0.88, dirX: 1 }, { ox: w + 4, oy: h * 0.88, dirX: -1 }];
      cannons.forEach((cn, cIdx) => {
        for (let i = 0; i < 44; i++) {
          const idx = seedBase + cIdx * 100 + i;
          const seed = (idx + 7) * 97.31;
          const rad = toRad(28 + ((i * 31) % 54));
          const v0 = (Math.max(w, h) * 0.56) + ((i * 59) % Math.round(Math.max(w, h) * 0.52));
          const drag = (1 - Math.exp(-1.6 * waveAge)) / 1.6;
          const px = cn.ox + Math.cos(rad) * v0 * cn.dirX * drag + Math.sin(waveAge * 3.2 + seed) * 18 * t;
          const py = cn.oy - Math.sin(rad) * v0 * 1.15 * drag + 270 * t * t;
          if (px < -35 || px > w + 35 || py < -35 || py > h + 35) continue;
          renderConfettiParticle(c, px, py, seed + waveAge * 4.5, seed + waveAge * 5.8, 11 + (i % 5) * 1.5, pickParticleKind(idx), idx);
        }
      });

      for (let i = 0; i < 40; i++) {
        const idx = seedBase + 300 + i;
        const seed = (idx + 13) * 73.19;
        const px = ((seed * 17) % 100) / 100 * w + Math.sin(waveAge * 2.8 + seed) * 20;
        const py = -16 + ((h * 0.36) + ((i * 47) % Math.round(h * 0.38))) * waveAge;
        if (py > h + 30) continue;
        renderConfettiParticle(c, px, py, seed + waveAge * 3.2, seed + waveAge * 4.5, 10.5 + (i % 5) * 1.5, pickParticleKind(idx), idx);
      }
    }
    c.restore();
  }

  // Confetti bursts cleanly (2 waves over ~2.8s) and then STOPS so the finale settles cleanly!
  function drawConfettiBurst(c, cx, cy, ageSec, isBig = false, w = 400, h = 700) {
    if (ageSec < 0) return;
    if (!isBig) {
      drawSingleConfettiWave(c, cx, cy, ageSec, false, w, h, 0);
      return;
    }
    if (ageSec > 2.95) return; // Clean stop!
    drawSingleConfettiWave(c, cx, cy, ageSec, true, w, h, 0);
    if (ageSec >= 0.75) {
      drawSingleConfettiWave(c, cx, cy, ageSec - 0.75, true, w, h, 1);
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
      c.moveTo(bx + bw * 0.24, by + bh); c.lineTo(bx + bw * 0.24, y);
      c.moveTo(bx + bw * 0.76, by + bh); c.lineTo(bx + bw * 0.76, y);
      c.stroke();
    }

    c.fillStyle = pal.bg;
    c.strokeStyle = pal.border;
    c.lineWidth = Math.max(1.2, 1.8 * scale);
    c.beginPath(); c.roundRect(bx, by, bw, bh, 5 * scale); c.fill(); c.stroke();

    c.fillStyle = pal.text;
    c.textAlign = 'center'; c.textBaseline = 'middle';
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

  // ---- Speed-Synced 2D Characters (Stand Straight When Stopped!) ----
  function drawSantaIcon(c, phase, isMoving) {
    const legSwing = isMoving ? Math.sin(phase * 2.2) * 5 : 0;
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

  function drawRunnerIcon(c, phase, isMoving) {
    const leg = isMoving ? Math.sin(phase * 2.6) * 6.5 : 0;
    const arm = isMoving ? -Math.sin(phase * 2.6) * 5 : 0;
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

  function drawTrainCoach(c, isEngine, braking) {
    // Sleek Express / Vande Bharat style carriage
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.beginPath(); c.roundRect(-9.5, -18, 19, 36, 4); c.fill();
    c.fillStyle = isEngine ? '#e2e8f0' : '#f8fafc';
    c.strokeStyle = '#1e293b';
    c.lineWidth = 1.2;
    c.beginPath(); c.roundRect(-8.5, -19, 17, 38, isEngine ? 7 : 3); c.fill(); c.stroke();
    // Blue & Saffron Express Stripes
    c.fillStyle = '#0284c7';
    c.fillRect(-7.5, -15, 2.4, 30);
    c.fillRect(5.1, -15, 2.4, 30);
    c.fillStyle = '#f97316';
    c.fillRect(-4.5, -15, 9, 30);
    // Roof AC vents
    c.fillStyle = '#cbd5e1';
    c.beginPath(); c.roundRect(-3.5, -10, 7, 20, 2); c.fill();
    if (isEngine) {
      // Aerodynamic front windshield + bright headlight
      c.fillStyle = '#0f172a';
      c.beginPath(); c.roundRect(-6.5, -18, 13, 6.5, 3); c.fill();
      c.fillStyle = '#fef08a';
      c.beginPath(); c.arc(0, -18.5, 2.6, 0, Math.PI * 2); c.fill();
    } else if (braking) {
      c.fillStyle = '#ef4444';
      c.fillRect(-5, 18, 10, 2);
    }
  }

  function drawFlightIcon(c, banking, altFrac) {
    const shOff = 10 + altFrac * 26;
    // Soft ground shadow offset by altitude
    c.save();
    c.translate(shOff, shOff * 0.85);
    c.fillStyle = `rgba(0,0,0,${0.32 - altFrac * 0.14})`;
    c.beginPath();
    c.moveTo(0, -24); c.lineTo(4, -6); c.lineTo(25, 4); c.lineTo(25, 9);
    c.lineTo(4, 5); c.lineTo(3, 18); c.lineTo(11, 23); c.lineTo(11, 26);
    c.lineTo(0, 23); c.lineTo(-11, 26); c.lineTo(-11, 23); c.lineTo(-3, 18);
    c.lineTo(-4, 5); c.lineTo(-25, 9); c.lineTo(-25, 4); c.lineTo(-4, -6);
    c.closePath(); c.fill();
    c.restore();

    // Subtle banking scale on turns
    const bankScaleX = 1 - Math.min(0.22, Math.abs(banking) * 0.35);
    c.scale(bankScaleX, 1);

    // Swept Wings & Tail
    c.fillStyle = '#e2e8f0';
    c.strokeStyle = '#334155';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(0, -25); c.lineTo(4.2, -7); c.lineTo(26, 4); c.lineTo(26, 9.5);
    c.lineTo(4.2, 5.5); c.lineTo(3.2, 18); c.lineTo(11.5, 23); c.lineTo(11.5, 26.5);
    c.lineTo(0, 23.5); c.lineTo(-11.5, 26.5); c.lineTo(-11.5, 23); c.lineTo(-3.2, 18);
    c.lineTo(-4.2, 5.5); c.lineTo(-26, 9.5); c.lineTo(-26, 4); c.lineTo(-4.2, -7);
    c.closePath(); c.fill(); c.stroke();

    // Fuselage highlight + cockpit glass
    c.fillStyle = '#ffffff';
    c.beginPath(); c.ellipse(0, -1, 3.6, 23, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0ea5e9';
    c.beginPath(); c.arc(0, -15, 2.3, Math.PI, 0); c.fill();
    // Wingtip nav lights (red left, green right)
    c.fillStyle = '#ef4444'; c.beginPath(); c.arc(-25.5, 6.5, 1.8, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#22c55e'; c.beginPath(); c.arc(25.5, 6.5, 1.8, 0, Math.PI * 2); c.fill();
  }

  // Ultra-Fast, Glitch-Free Realistic Railway Track (Clipped to Visible Window + Frustum Guard)
  function drawRealisticRailwayTrack(c, w, h, curKm) {
    const tbl = state.routeTable;
    if (!tbl || state.routeMode !== 'train') return;
    const { coords, cumKm, totalKm } = tbl;
    if (coords.length < 2) return;

    // Only project points within a zoom-scaled distance around curKm so behind-camera perspective NEVER glitches!
    const viewSpanKm = Math.max(4, Math.min(totalKm, 22000 / Math.pow(2, smoothZoom)));
    const minKm = Math.max(0, curKm - viewSpanKm * 0.42);
    const maxKm = Math.min(totalKm, curKm + viewSpanKm * 1.35);

    const startIdx = sampleAt(tbl, minKm).idx;
    const endIdx = Math.min(coords.length - 1, sampleAt(tbl, maxKm).idx + 2);
    const span = Math.max(1, endIdx - startIdx);
    const stride = Math.max(1, Math.floor(span / 160));

    const maxBound = Math.max(w, h) * 1.65;
    const maxJump = Math.max(w, h) * 0.95;

    // Split into clean, frustum-safe polylines (breaks on any behind-camera projection jump)
    const chains = [];
    let curChain = [];
    for (let i = startIdx; i <= endIdx; i += stride) {
      const p = map.project(coords[i]);
      const valid = Number.isFinite(p.x) && Number.isFinite(p.y) &&
        p.x > -maxBound && p.x < w + maxBound && p.y > -maxBound && p.y < h + maxBound;
      if (!valid) {
        if (curChain.length >= 2) chains.push(curChain);
        curChain = [];
        continue;
      }
      if (curChain.length > 0) {
        const prev = curChain[curChain.length - 1];
        if (Math.hypot(p.x - prev.x, p.y - prev.y) > maxJump) {
          if (curChain.length >= 2) chains.push(curChain);
          curChain = [p];
          continue;
        }
      }
      curChain.push(p);
    }
    if (curChain.length >= 2) chains.push(curChain);
    if (!chains.length) return;

    c.save();
    c.lineCap = 'butt';
    c.lineJoin = 'round';

    // 1. Crushed stone ballast bed
    c.strokeStyle = 'rgba(51, 65, 85, 0.78)';
    c.lineWidth = 14;
    c.beginPath();
    chains.forEach((pts) => {
      pts.forEach((p, idx) => idx === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y));
    });
    c.stroke();

    // 2. Wooden/concrete cross-sleepers spaced every 7px
    c.strokeStyle = '#78350f';
    c.lineWidth = 2.2;
    c.beginPath();
    chains.forEach((pts) => {
      let carry = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if ((a.x < -30 && b.x < -30) || (a.x > w + 30 && b.x > w + 30) || (a.y < -30 && b.y < -30) || (a.y > h + 30 && b.y > h + 30)) continue;
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 0.6) continue;
        const ux = (b.x - a.x) / segLen, uy = (b.y - a.y) / segLen;
        const nx = -uy * 5.6, ny = ux * 5.6;
        let d = carry;
        while (d <= segLen) {
          const sx = a.x + ux * d, sy = a.y + uy * d;
          c.moveTo(sx - nx, sy - ny);
          c.lineTo(sx + nx, sy + ny);
          d += 7;
        }
        carry = d - segLen;
      }
    });
    c.stroke();

    // 3. Twin parallel metallic steel rails (±3.2px)
    [-3.2, 3.2].forEach((off) => {
      c.strokeStyle = '#e2e8f0';
      c.lineWidth = 1.6;
      c.beginPath();
      chains.forEach((pts) => {
        for (let i = 0; i < pts.length; i++) {
          const prev = pts[Math.max(0, i - 1)];
          const next = pts[Math.min(pts.length - 1, i + 1)];
          const dl = Math.hypot(next.x - prev.x, next.y - prev.y) || 1;
          const nx = -(next.y - prev.y) / dl;
          const ny = (next.x - prev.x) / dl;
          const rx = pts[i].x + nx * off;
          const ry = pts[i].y + ny * off;
          if (i === 0) c.moveTo(rx, ry); else c.lineTo(rx, ry);
        }
      });
      c.stroke();
    });
    c.restore();
  }

  // Tightly Coupled Train Coaches (Exact Screen-Space Walking -> Zero Gaps at ANY Zoom!)
  function drawTrainArticulated(c, curKm, scale, braking) {
    const tbl = state.routeTable;
    if (!tbl) return;
    const count = Math.max(1, Math.min(12, state.trainCoaches || 6));
    const s = scale * state.carSize;
    const desiredPxGap = 35.5 * s; // Exact coach length (38*0.92 = 34.96px) + 0.5px coupler!

    // Walk backward from curKm along actual route until each coach is exactly desiredPxGap apart on screen
    const coachPositions = [];
    let scanKm = curKm;
    let prevPt = map.project([sampleAt(tbl, curKm).lng, sampleAt(tbl, curKm).lat]);
    const stepKm = Math.max(0.005, tbl.totalKm / 1800);

    for (let i = 1; i <= count; i++) {
      let accPx = 0;
      let lastPt = prevPt;
      while (scanKm > 0 && accPx < desiredPxGap) {
        scanKm = Math.max(0, scanKm - stepKm);
        const sp = sampleAt(tbl, scanKm);
        const pt = map.project([sp.lng, sp.lat]);
        accPx += Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y);
        lastPt = pt;
      }
      const pAhead = sampleAt(tbl, Math.min(tbl.totalKm, scanKm + Math.max(0.02, stepKm * 2)));
      const ptAhead = map.project([pAhead.lng, pAhead.lat]);
      const ang = Math.hypot(ptAhead.x - lastPt.x, ptAhead.y - lastPt.y) > 0.001
        ? Math.atan2(ptAhead.y - lastPt.y, ptAhead.x - lastPt.x) + Math.PI / 2
        : smoothAngle;
      coachPositions.push({ x: lastPt.x, y: lastPt.y, ang, prevX: prevPt.x, prevY: prevPt.y });
      prevPt = lastPt;
    }

    // Draw dark steel couplers first, then coaches from tail to front
    for (let i = coachPositions.length - 1; i >= 0; i--) {
      const cp = coachPositions[i];
      c.save();
      c.strokeStyle = '#0f172a';
      c.lineWidth = Math.max(3, 5.5 * s);
      c.beginPath();
      c.moveTo(cp.x, cp.y);
      c.lineTo(cp.prevX, cp.prevY);
      c.stroke();

      c.translate(cp.x, cp.y);
      c.rotate(cp.ang);
      c.scale(s * 0.92, s * 0.92);
      drawTrainCoach(c, false, braking && i === coachPositions.length - 1);
      c.restore();
    }
  }

  // ---- Environment Morphing (Day -> Night + Headlights -> Snowfall) ----
  function drawEnvironmentFx(c, w, h, driveFrac, carX, carY, ang, curSec) {
    let nightAlpha = 0;
    let snowAlpha = 0;
    if (state.envMode === 'night') nightAlpha = 1;
    else if (state.envMode === 'snow') snowAlpha = 1;
    else if (state.envMode === 'morph') {
      // Smooth auto-morph: 0–35% Day -> 35–65% Night -> 65–100% Night + Snow
      if (driveFrac > 0.30) nightAlpha = Math.min(1, (driveFrac - 0.30) / 0.22);
      if (driveFrac > 0.62) snowAlpha = Math.min(1, (driveFrac - 0.62) / 0.18);
    }

    if (nightAlpha > 0.01) {
      c.save();
      c.fillStyle = `rgba(6, 12, 32, ${0.46 * nightAlpha})`;
      c.fillRect(0, 0, w, h);

      // Glowing dual headlight beam cone ahead of vehicle
      c.translate(carX, carY);
      c.rotate(ang);
      const beamLen = 115 * state.carSize;
      const g = c.createRadialGradient(0, -14, 4, 0, -beamLen * 0.55, beamLen);
      g.addColorStop(0, `rgba(254, 249, 195, ${0.52 * nightAlpha})`);
      g.addColorStop(0.5, `rgba(250, 204, 21, ${0.20 * nightAlpha})`);
      g.addColorStop(1, 'rgba(250, 204, 21, 0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(-8, -14);
      c.lineTo(-42 * state.carSize, -beamLen);
      c.lineTo(42 * state.carSize, -beamLen);
      c.lineTo(8, -14);
      c.closePath();
      c.fill();
      c.restore();
    }

    if (snowAlpha > 0.01) {
      c.save();
      c.fillStyle = '#ffffff';
      const flakes = 68;
      for (let i = 0; i < flakes; i++) {
        const seed = (i + 1) * 73.13;
        const speed = 42 + (i % 5) * 22;
        const sx = ((seed * 19.7 + curSec * (14 + (i % 4) * 5) + Math.sin(curSec * 1.8 + seed) * 18) % (w + 40) + (w + 40)) % (w + 40) - 20;
        const sy = ((seed * 31.3 + curSec * speed) % (h + 20));
        const r = 1.4 + (i % 4) * 0.7;
        c.globalAlpha = snowAlpha * (0.45 + (i % 3) * 0.22);
        c.beginPath();
        c.arc(sx, sy, r, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
  }

  // ---- Floating Stop AI Fact Card + Bold Caption ----
  function drawStopFactCard(c, w, h, topBottomY, curSec) {
    if (!state.showStopFacts) return;
    // Find most recently crossed stop within the last 3.4 seconds that has a fact or name
    let activeSt = null;
    let age = 999;
    state.stops.forEach((st) => {
      const pt = stopPassTimes[st.id];
      if (pt !== undefined) {
        const a = curSec - pt;
        if (a >= 0 && a <= 3.4 && a < age) {
          age = a;
          activeSt = st;
        }
      }
    });
    if (!activeSt) return;
    const factTxt = (activeSt.fact && activeSt.fact.trim())
      ? activeSt.fact.trim()
      : `${activeSt.name} • ${fmtDist(activeSt.km, state.unit === 'mi' ? 1 : 0)}`;

    const alpha = Math.min(1, age / 0.22, Math.max(0, (3.4 - age) / 0.35));
    const cardW = Math.min(w - 36, 326);
    const cardH = 52;
    const cx = (w - cardW) / 2;
    const cy = (topBottomY || 64) + 12;

    c.save();
    c.globalAlpha = alpha;
    c.shadowColor = 'rgba(0,0,0,0.72)';
    c.shadowBlur = 18;
    c.fillStyle = 'rgba(11, 17, 32, 0.92)';
    c.strokeStyle = '#facc15';
    c.lineWidth = 1.8;
    c.beginPath(); c.roundRect(cx, cy, cardW, cardH, 12); c.fill(); c.stroke();
    c.shadowBlur = 0;

    c.font = '800 12.5px "Noto Sans Devanagari", "Poppins", "Inter", sans-serif';
    c.fillStyle = '#fde047';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(`📍 ${activeSt.name}`, w / 2, cy + 18, cardW - 20);

    c.font = '700 11.5px "Noto Sans Devanagari", "Inter", sans-serif';
    c.fillStyle = '#f8fafc';
    c.fillText(factTxt, w / 2, cy + 37, cardW - 20);
    c.restore();
  }

  function drawCycleIcon(c, phase, isMoving) {
    const pedal = isMoving ? Math.sin(phase * 3.0) * 3 : 0;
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

  function drawVehicleSprite(c, x, y, ang, scale = 1, braking = false, sec = 0, hookFx = null, spdFactor = 1, isStopped = false) {
    const s = scale * state.carSize;
    const hx = hookFx ? hookFx.offX : 0;
    const hy = hookFx ? hookFx.offY : 0;
    const hsx = hookFx ? hookFx.scaleX : 1;
    const hsy = hookFx ? hookFx.scaleY : 1;
    const hRot = hookFx ? hookFx.extraRot : 0;
    const hAlpha = hookFx ? hookFx.alpha : 1;
    const isMoving = !isStopped && spdFactor >= 0.04;

    if (hookFx && hookFx.active) drawHookUnderFx(c, x, y, hookFx);

    if (state.vehicle === 'custom' && state.customType === 'glb' && glbRoot) {
      const snap = renderGlbSnapshot(ang + hRot, sec, smoothTilt, spdFactor, isStopped);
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

    if (state.vehicle === 'train') { drawTrainCoach(c, true, braking); c.restore(); return; }
    if (state.vehicle === 'flight') {
      const altFrac = Math.sin(Math.min(1, Math.max(0, (elapsedSec - getHookDurationSec()) / Math.max(1, state.durationSec))) * Math.PI);
      const climbScale = 0.85 + altFrac * 0.42;
      c.scale(climbScale, climbScale);
      drawFlightIcon(c, wheelSteer * 2.2, altFrac);
      c.restore(); return;
    }
    if (state.vehicle === 'santa') { drawSantaIcon(c, animPhase, isMoving); c.restore(); return; }
    if (state.vehicle === 'runner') { drawRunnerIcon(c, animPhase, isMoving); c.restore(); return; }
    if (state.vehicle === 'bus') { drawBusIcon(c, braking); c.restore(); return; }
    if (state.vehicle === 'cycle') { drawCycleIcon(c, animPhase, isMoving); c.restore(); return; }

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
      drawSantaIcon(c, animPhase * 0.6, isMoving); c.restore();
    }
    c.restore();
  }

  function drawTagFixed(c, w, h, x, y, text, color, scale = 1.0) {
    if (!text || x < -60 || x > w + 60 || y < -30 || y > h + 30) return;
    const sc = Math.max(0.85, Math.min(2.1, scale || 1.0));
    const fs = Math.round(12 * sc);
    const bh = Math.round(24 * sc);
    c.save();
    c.font = `800 ${fs}px "Noto Sans Devanagari", "Inter", sans-serif`;
    const bw = c.measureText(text).width + Math.round(16 * sc);
    const bx = x - bw / 2;
    const by = y - bh / 2;
    c.fillStyle = 'rgba(9,13,22,0.90)';
    c.strokeStyle = color;
    c.lineWidth = Math.max(1.5, 1.5 * sc);
    c.beginPath(); c.roundRect(bx, by, bw, bh, Math.round(7 * sc)); c.fill(); c.stroke();
    c.fillStyle = '#fff';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
    c.restore();
  }

  function drawOverlayOn(c, w, h, mapCanvas, carX, carY, ang, curKm, totalKm, driveFrac, spdFactor, curSec, driveSec, isEndHold, endHoldFrac, activeClip, clipLocalSec, clipSlotSec, includeAttribution, vehLat, vehLng, hookFx) {
    c.clearRect(0, 0, w, h);
    lastClipRect = null;
    lastStartPinRect = null;
    lastEndPinRect = null;
    lastKidsRect = null;

    const isStopped = isEndHold || (spdFactor < 0.04 && !hookFx?.active);
    const braking = !hookFx?.active && !isEndHold && spdFactor < 0.70;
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
      if (state.routeMode === 'train') {
        drawRealisticRailwayTrack(c, w, h, curKm);
      }
      drawEnvironmentFx(c, w, h, driveFrac, carX, carY, ang, curSec);
      drawLandmarks(c, w, h, vehLat, vehLng, curSec);

      // Relative zoom-proportional scaling on End Hold so vehicle + destination text grow naturally with ground!
      const endEase = isEndHold ? (1 - Math.pow(1 - Math.min(1, endHoldFrac * 2.0), 3)) : 0;
      const zoomDelta = isEndHold ? Math.max(0, smoothZoom - state.zoom) : 0;
      const relZoomScale = isEndHold ? Math.min(2.1, Math.pow(1.18, zoomDelta)) : 1.0;
      const vehScale = Math.max(relZoomScale, 1.0 + endEase * (state.endSantaScale - 1.0));

      drawHappyKids(c, w, h, curKm, totalKm, isEndHold, endHoldFrac, curSec);
      if (state.routeMode === 'train' || state.vehicle === 'train') {
        drawTrainArticulated(c, curKm, vehScale, braking);
      }
      drawVehicleSprite(c, carX, carY, ang, vehScale, braking, curSec, hookFx, spdFactor, isStopped);

      const sPt = map.project([state.start.lng, state.start.lat]);
      const ePt = map.project([state.end.lng, state.end.lat]);
      lastStartPinRect = drawPhotoPin(c, w, h, sPt.x, sPt.y, state.start, '#22c55e', 1.0);
      lastEndPinRect = drawPhotoPin(c, w, h, ePt.x, ePt.y, state.end, '#ef4444', relZoomScale);

      state.stops.forEach((st) => {
        if (!st.name && !st.prop) return;
        let pt;
        if (Number.isFinite(st.lat) && Number.isFinite(st.lng)) {
          pt = map.project([st.lng, st.lat]);
        } else {
          const sp = sampleAt(state.routeTable, st.km);
          pt = map.project([sp.lng, sp.lat]);
        }
        const distKm = Math.abs(st.km - curKm);
        const passed = curKm >= st.km;

        // Per-Stop 3D .GLB / PNG Prop activation
        if (st.prop) {
          drawDynamicProp(c, w, h, pt.x, pt.y, st.prop, st.propSize || 1.5, distKm, st.propTriggerKm || 1.0, curSec);
        }

        if (st.name) {
          drawStopBoardFixed(c, w, h, pt.x, pt.y, st.name, st.color, distKm, passed);
        }

        if (passed) {
          if (stopPassTimes[st.id] === undefined) {
            stopPassTimes[st.id] = curSec;
            if (playing && !exporting && state.eventSfx) {
              soundEngine.playPop();
              if (state.speedRamp && st.action === 'pass' && lastTurboStopId !== st.id) {
                lastTurboStopId = st.id;
                setTimeout(() => { if (playing) soundEngine.playTurbo(); }, 220);
              }
            }
          }
          if (st.confetti) {
            const age = curSec - stopPassTimes[st.id];
            if (age >= 0 && age <= 1.25) drawConfettiBurst(c, pt.x, pt.y - 26, age, false, w, h);
          }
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
          c.fillStyle = '#070b14'; c.fillRect(-4, -4, w + 8, h + 8);
          c.globalAlpha = 1;
          const zoomPush = activeClip.type === 'image' ? (1.0 + Math.min(1, clipLocalSec / Math.max(1, clipSlotSec)) * 0.07) : 1.0;
          const sc = Math.max((w + 8) / iw, (h + 8) / ih) * zoomPush;
          c.drawImage(el, (w - iw * sc) / 2, (h - ih * sc) / 2, iw * sc, ih * sc);

          const pw = Math.round(w * 0.30), ph = Math.round(h * 0.24), pad = 16;
          let px = w - pw - pad, py = h - ph - pad - 22;
          if (activeClip.pipCorner === 'bl') { px = pad; py = h - ph - pad - 22; }
          else if (activeClip.pipCorner === 'tr') { px = w - pw - pad; py = state.showTopBar ? 74 : pad + 14; }
          else if (activeClip.pipCorner === 'tl') { px = pad; py = state.showTopBar ? 74 : pad + 14; }

          c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = 16;
          c.beginPath(); c.roundRect(px, py, pw, ph, 10); c.fillStyle = '#090d16'; c.fill();
          c.shadowBlur = 0;

          c.save();
          c.beginPath(); c.roundRect(px, py, pw, ph, 10); c.clip();
          c.drawImage(mapCanvas, px, py, pw, ph);
          drawVehicleSprite(c, px + pw * (carX / w), py + ph * (carY / h), ang, 0.45, braking, curSec, null, spdFactor, isStopped);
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
          c.translate(cx + cw / 2, cy + ch / 2); c.scale(pop, pop); c.translate(-(cx + cw / 2), -(cy + ch / 2));
          c.shadowColor = 'rgba(0,0,0,0.65)'; c.shadowBlur = 18;
          c.fillStyle = '#090d16'; c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.fill();
          c.shadowBlur = 0;
          c.save();
          c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.clip();
          const zoomPush = activeClip.type === 'image' ? (1.0 + Math.min(1, clipLocalSec / Math.max(1, clipSlotSec)) * 0.07) : 1.0;
          const sc = Math.max(cw / iw, ch / ih) * zoomPush;
          c.drawImage(el, cx + (cw - iw * sc) / 2, cy + (ch - ih * sc) / 2, iw * sc, ih * sc);
          c.restore();
          c.strokeStyle = '#f97316'; c.lineWidth = 2.2;
          c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.stroke();
          c.restore();
        }
      }
    }

    drawCompass(c, w, h);
    const topBottomY = drawTopDistanceBar(c, w, h, curKm, totalKm, driveFrac);
    drawCountryFlagOverlay(c, w, h, topBottomY, curSec);
    drawStopFactCard(c, w, h, topBottomY, curSec);

    // ---- Draw Multi-Layer Studio Timeline Overlays (Media Images/Videos + Custom Text) ----
    lastTimelineMediaRects = [];
    lastTimelineTextRects = [];
    if (typeof camDirector !== 'undefined') {
      const activeMed = camDirector.getActiveMediaAt(curSec);
      activeMed.forEach((m) => {
        const el = m.videoEl || m.imgEl;
        if (!el) return;
        const iw = el.videoWidth || el.naturalWidth || el.width;
        const ih = el.videoHeight || el.naturalHeight || el.height;
        if (!iw || !ih) return;
        const localSec = curSec - m.start;
        const fade = Math.min(1, localSec / 0.22, Math.max(0, (m.duration - localSec) / 0.22));
        const cw = Math.round(w * ((m.sizePct || 56) / 100));
        const ch = Math.min(Math.round(h * 0.58), Math.round(cw * Math.max(0.45, Math.min(1.4, ih / Math.max(1, iw)))));
        const cx = Math.max(6, Math.min(w - cw - 6, Math.round(w * ((m.xPct || 50) / 100) - cw / 2)));
        const cy = Math.max(8, Math.min(h - ch - 8, Math.round(h * ((m.yPct || 30) / 100) - ch / 2)));
        lastTimelineMediaRects.push({ item: m, cx, cy, cw, ch });

        c.save();
        c.globalAlpha = Math.max(0, Math.min(1, fade));
        c.shadowColor = 'rgba(0,0,0,0.68)'; c.shadowBlur = 16;
        c.fillStyle = '#090d16';
        c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.fill();
        c.shadowBlur = 0;
        c.save();
        c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.clip();
        const sc = Math.max(cw / iw, ch / ih);
        c.drawImage(el, cx + (cw - iw * sc) / 2, cy + (ch - ih * sc) / 2, iw * sc, ih * sc);
        c.restore();
        const isSel = !exporting && camDirector.state.selectedLayer === 'media' && camDirector.state.selectedId === m.id;
        c.strokeStyle = isSel ? '#ffffff' : '#f97316';
        c.lineWidth = isSel ? 2.8 : 2.0;
        c.beginPath(); c.roundRect(cx, cy, cw, ch, 12); c.stroke();
        c.restore();
      });

      const activeTxt = camDirector.getActiveTextsAt(curSec);
      activeTxt.forEach((t) => {
        const localSec = curSec - t.start;
        const fade = Math.min(1, localSec / 0.2, Math.max(0, (t.duration - localSec) / 0.2));
        const fs = Math.max(10, Math.min(30, t.fontSize || 15));
        c.save();
        c.globalAlpha = Math.max(0, Math.min(1, fade));
        c.font = `800 ${fs}px "Noto Sans Devanagari", "Poppins", "Inter", sans-serif`;
        const tw = Math.min(w - 36, c.measureText(t.text).width);
        const bw = tw + 24;
        const bh = fs + 16;
        const cx = Math.max(8, Math.min(w - bw - 8, Math.round(w * ((t.xPct || 50) / 100) - bw / 2)));
        const cy = Math.max(10, Math.min(h - bh - 10, Math.round(h * ((t.yPct || 75) / 100) - bh / 2)));
        lastTimelineTextRects.push({ item: t, cx, cy, cw: bw, ch: bh });

        if (t.bgStyle === 'pill' || t.bgStyle === 'gold') {
          c.fillStyle = t.bgStyle === 'gold' ? 'rgba(24, 16, 4, 0.90)' : 'rgba(9, 13, 22, 0.86)';
          c.strokeStyle = t.bgStyle === 'gold' ? '#facc15' : 'rgba(0, 229, 255, 0.55)';
          c.lineWidth = 1.6;
          c.beginPath(); c.roundRect(cx, cy, bw, bh, 10); c.fill(); c.stroke();
        } else {
          c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,0.88)'; c.lineJoin = 'round';
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.strokeText(t.text, cx + bw / 2, cy + bh / 2, w - 32);
        }
        c.fillStyle = t.color || '#fef08a';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(t.text, cx + bw / 2, cy + bh / 2, w - 32);
        c.restore();
      });
    }
    drawEndSummaryCard(c, w, h, endHoldFrac, totalKm);

    if (!exporting && (lastClipRect || lastSummaryRect || lastKidsRect || lastTimelineMediaRects.length || lastTimelineTextRects.length)) {
      $('drag-pill').classList.remove('hidden');
    } else {
      $('drag-pill').classList.add('hidden');
    }

    if (includeAttribution) {
      c.save();
      c.font = '400 7.5px Inter, sans-serif';
      c.fillStyle = 'rgba(255,255,255,0.44)';
      c.shadowColor = 'rgba(0,0,0,0.85)'; c.shadowBlur = 2;
      c.textAlign = 'right'; c.textBaseline = 'bottom';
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
        return {
          clip: cl,
          clipLocalSec: ((km - cl.startKm) / totalKm) * state.durationSec,
          clipSlotSec: (rangeKm / totalKm) * state.durationSec
        };
      }
    }
    return { clip: null, clipLocalSec: 0, clipSlotSec: 0 };
  }

  function renderAtSec(sec, instant = false, dtHint = 0.033) {
    const tbl = state.routeTable;
    if (!tbl || !map) return { activeClip: null, clipLocalSec: 0 };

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

    // Speed-synced phase progression (stops cleanly when speedFactor == 0!)
    if (curSpeedFactor >= 0.04) {
      animPhase += dtHint * (1.2 + curSpeedFactor * 5.4);
    }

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
    const kBear = 1 - Math.exp(-2.0 * dtHint);

    // Smooth gentle focus on upcoming Stop Banner when approaching a stop!
    let focusLng = s.lng;
    let focusLat = s.lat;
    let stopZoomBoost = 0;
    if (!isHook && !isEndHold && state.stops.length) {
      const approachKm = Math.min(0.65, Math.max(0.22, tbl.totalKm * 0.03));
      for (const st of state.stops) {
        const aheadKm = st.km - km;
        if (aheadKm >= -0.10 && aheadKm <= approachKm) {
          const prox = aheadKm >= 0 ? (1 - aheadKm / approachKm) : (1 - Math.abs(aheadKm) / 0.10);
          const bell = 0.5 - 0.5 * Math.cos(Math.max(0, Math.min(1, prox)) * Math.PI);
          const stLat = Number.isFinite(st.lat) ? st.lat : sampleAt(tbl, st.km).lat;
          const stLng = Number.isFinite(st.lng) ? st.lng : sampleAt(tbl, st.km).lng;
          focusLng = s.lng + (stLng - s.lng) * (0.22 * bell);
          focusLat = s.lat + (stLat - s.lat) * (0.22 * bell);
          stopZoomBoost = Math.max(stopZoomBoost, 0.45 * bell);
          break;
        }
      }
    }

    const targetZoom = Math.min(18.0, getDynamicZoom(km, activeClip, isEndHold, endHoldFrac, hookFx) + stopZoomBoost);
    smoothZoom = (instant || isHook || isEndHold) ? targetZoom : smoothZoom + (targetZoom - smoothZoom) * kZoom;

    const targetTilt = Math.min(75, state.tilt + (hookFx.active ? hookFx.tiltAdd : 0));
    smoothTilt = (instant || isHook) ? targetTilt : smoothTilt + (targetTilt - smoothTilt) * kZoom;

    const targetBearing = state.cameraMode === 'north' ? 0 : getLookAheadBearing(tbl, km);
    smoothBearing = instant ? targetBearing : lerpAngle(smoothBearing, targetBearing, kBear);

    // Non-destructive Cinematic Camera Director override (when OFF, returns null => 100% steady camera!)
    const dirCam = camDirector.evaluate(sec, state.zoom, state.tilt, targetBearing);
    if (dirCam) {
      smoothZoom = dirCam.zoom;
      smoothTilt = dirCam.pitch;
      smoothBearing = dirCam.bearing;
      if (playing && !exporting && state.eventSfx && dirCam.activeId && lastCamBlockId && dirCam.activeId !== lastCamBlockId) {
        soundEngine.playWhoosh();
      }
      if (dirCam.activeId) lastCamBlockId = dirCam.activeId;
    }

    const vh = $('map').clientHeight || 640;
    const shiftDownPx = Math.round(vh * ((state.carOffsetPct - 50) / 100));

    map.jumpTo({
      center: [focusLng, focusLat],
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
        if (Math.abs(activeClip.videoEl.currentTime - clipLocalSec) > 0.35) activeClip.videoEl.currentTime = clipLocalSec;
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
      smoothAngle += diff * (1 - Math.exp(-7.5 * dtHint));
    }

    drawOverlayOn(
      ctx,
      $('map').clientWidth,
      $('map').clientHeight,
      map.getCanvas(),
      pt1.x, pt1.y, smoothAngle, km, tbl.totalKm, driveFrac,
      curSpeedFactor, sec, driveSec, isEndHold, endHoldFrac,
      activeClip, clipLocalSec, clipSlotSec, exporting, s.lat, s.lng, hookFx
    );

    const totalSec = getTotalTimelineSec();
    $('scrubber').value = Math.round((sec / totalSec) * 1000);
    $('prog-text').textContent = `${sec.toFixed(1)}s / ${totalSec.toFixed(1)}s`;
    camDirector.updatePlayhead(sec);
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
    const isStoppedNow = curSpeedFactor < 0.04;
    soundEngine.updateLive(resolveSoundProfile(), curSpeedFactor, elapsedSec, dt, isStoppedNow);
    if (elapsedSec >= totalSec) {
      playing = false;
      $('btn-play').textContent = '▶ Play';
      soundEngine.stopEngine();
      syncInteractiveMarkers();
      return;
    }
    rafId = requestAnimationFrame(loop);
  }

  function hitTest(r, mx, my) {
    return r && mx >= r.cx && mx <= r.cx + r.cw && my >= r.cy && my <= r.cy + r.ch;
  }

  frame.addEventListener('mousedown', (e) => {
    if (exporting || state.activeStep !== 2) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    // Check Timeline Text & Media overlays first so user can drag them effortlessly to exact position!
    for (let i = lastTimelineTextRects.length - 1; i >= 0; i--) {
      const r = lastTimelineTextRects[i];
      if (hitTest(r, mx, my)) {
        dragTarget = 'tlText';
        dragItemRef = r.item;
        camDirector.state.selectedLayer = 'text';
        camDirector.state.selectedId = r.item.id;
        camDirector.renderUI();
        dragOffsetX = mx - (r.cx + r.cw / 2);
        dragOffsetY = my - (r.cy + r.ch / 2);
        e.stopPropagation(); e.preventDefault(); return;
      }
    }
    for (let i = lastTimelineMediaRects.length - 1; i >= 0; i--) {
      const r = lastTimelineMediaRects[i];
      if (hitTest(r, mx, my)) {
        dragTarget = 'tlMedia';
        dragItemRef = r.item;
        camDirector.state.selectedLayer = 'media';
        camDirector.state.selectedId = r.item.id;
        camDirector.renderUI();
        dragOffsetX = mx - (r.cx + r.cw / 2);
        dragOffsetY = my - (r.cy + r.ch / 2);
        e.stopPropagation(); e.preventDefault(); return;
      }
    }
    if (state.headerUnlocked && hitTest(lastHeaderRect, mx, my)) {
      dragTarget = 'header';
      dragOffsetX = mx - (lastHeaderRect.cx + lastHeaderRect.cw / 2);
      dragOffsetY = my - lastHeaderRect.cy;
      e.stopPropagation(); e.preventDefault(); return;
    }
    if (hitTest(lastSummaryRect, mx, my)) {
      dragTarget = 'summary';
      dragOffsetX = mx - (lastSummaryRect.cx + lastSummaryRect.cw / 2);
      dragOffsetY = my - (lastSummaryRect.cy + lastSummaryRect.ch / 2);
      e.stopPropagation(); e.preventDefault(); return;
    }
    if (hitTest(lastClipRect, mx, my)) {
      dragTarget = 'clip';
      dragOffsetX = mx - (lastClipRect.cx + lastClipRect.cw / 2);
      dragOffsetY = my - (lastClipRect.cy + lastClipRect.ch / 2);
      lastClipRect.clip.position = 'custom';
      e.stopPropagation(); e.preventDefault(); return;
    }
    if (hitTest(lastKidsRect, mx, my)) {
      dragTarget = 'kids';
      dragOffsetX = mx - state.kids.offX;
      dragOffsetY = my - state.kids.offY;
      e.stopPropagation(); e.preventDefault(); return;
    }
    if (hitTest(lastEndPinRect, mx, my)) {
      dragTarget = 'endPin';
      dragOffsetX = mx - state.end.offX;
      dragOffsetY = my - state.end.offY;
      e.stopPropagation(); e.preventDefault(); return;
    }
    if (hitTest(lastFlagRect, mx, my)) {
      dragTarget = 'flag';
      state.flagPos = 'custom';
      const fp = $('opt-flag-pos'); if (fp) fp.value = 'custom';
      dragOffsetX = mx - (lastFlagRect.cx + lastFlagRect.cw / 2);
      dragOffsetY = my - (lastFlagRect.cy + lastFlagRect.ch / 2);
      e.stopPropagation(); e.preventDefault(); return;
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
    if (dragTarget === 'tlMedia' && dragItemRef) {
      dragItemRef.xPct = Math.max(8, Math.min(92, ((mx - dragOffsetX) / rect.width) * 100));
      dragItemRef.yPct = Math.max(8, Math.min(92, ((my - dragOffsetY) / rect.height) * 100));
    } else if (dragTarget === 'tlText' && dragItemRef) {
      dragItemRef.xPct = Math.max(8, Math.min(92, ((mx - dragOffsetX) / rect.width) * 100));
      dragItemRef.yPct = Math.max(8, Math.min(92, ((my - dragOffsetY) / rect.height) * 100));
    } else if (dragTarget === 'header') {
      state.headerXPct = Math.max(15, Math.min(85, ((mx - dragOffsetX) / rect.width) * 100));
      state.headerYPx = Math.max(6, Math.min(rect.height - 90, my - dragOffsetY));
    } else if (dragTarget === 'summary') {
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
    } else if (dragTarget === 'flag') {
      state.flagXPct = Math.max(6, Math.min(94, ((mx - dragOffsetX) / rect.width) * 100));
      state.flagYPct = Math.max(8, Math.min(92, ((my - dragOffsetY) / rect.height) * 100));
    } else if (dragTarget === 'startPin') {
      state.start.offX = Math.max(-140, Math.min(140, mx - dragOffsetX));
      state.start.offY = Math.max(-140, Math.min(140, my - dragOffsetY));
    }
    renderAtSec(elapsedSec, true, 0.016);
  });
  window.addEventListener('mouseup', () => { dragTarget = null; dragItemRef = null; });

  function refreshSpeedProfile() {
    if (state.routeTable) state.routeTable.speedProfile = buildSpeedCurve(state.routeTable);
  }

  async function buildAndPlay() {
    if (!mapInitialized) initMap();
    $('btn-build').disabled = true;
    $('btn-build').textContent = '⏳ Route बन रहा है...';
    state.start.name = $('start-name').value.trim() || 'Start';
    state.end.name = $('end-name').value.trim() || 'End';

    const sGeo = await geocodeIfNeeded($('start-input').value);
    const eGeo = await geocodeIfNeeded($('end-input').value);
    if (sGeo) { state.start.lat = sGeo.lat; state.start.lng = sGeo.lng; startMarker.setLngLat([sGeo.lng, sGeo.lat]); }
    if (eGeo) { state.end.lat = eGeo.lat; state.end.lng = eGeo.lng; endMarker.setLngLat([eGeo.lng, eGeo.lat]); }

    try {
      let rawCoords;
      if (state.routeMode === 'flight') {
        rawCoords = buildFlightArcCoords(state.start, state.end);
      } else {
        const url = `https://router.project-osrm.org/route/v1/driving/${state.start.lng},${state.start.lat};${state.end.lng},${state.end.lat}?overview=full&geometries=geojson`;
        const res = await fetch(url);
        const data = await res.json();
        if (!data.routes?.length) throw new Error('No route');
        rawCoords = data.routes[0].geometry.coordinates;
      }
      const tbl = buildTable(rawCoords);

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
      const preset = REGION_PRESETS[state.region] || REGION_PRESETS.india_hi;
      $('dist-text').textContent = `${preset.totalLabel}: ${fmtDist(state.routeTable.totalKm, state.unit === 'mi' ? 1 : 0)}`;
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
      toast('✓ Smooth Route तैयार! अब Stops टैब में AI से भी स्टॉप्स बना सकते हैं।');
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
    camDirector.setVisibleForExport(true);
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
    const fileBase = `mapstudio-pro-${state.region}-${fps}fps-${startSec}s-to-${startSec + lenSec}s.mp4`;

    soundEngine.stopEngine();
    let audioBuffer = null;
    let canEncodeAudio = false;
    const activeSoundProfile = resolveSoundProfile();

    if (activeSoundProfile !== 'off' && typeof AudioEncoder !== 'undefined') {
      try {
        const aSup = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', numberOfChannels: 2, sampleRate: 48000, bitrate: 128000 });
        if (aSup?.supported) {
          $('rec-text').textContent = 'Rendering Audio...';
          const hookDurA = getHookDurationSec();
          const sfxEvents = [];
          if (state.eventSfx) {
            camDirector.getTransitionSecs().forEach((ts) => sfxEvents.push({ sec: ts, type: 'whoosh' }));
            // Estimate exact stop crossing seconds for Pop & Turbo SFX
            state.stops.forEach((st) => {
              const targetFrac = st.km / Math.max(0.05, state.routeTable.totalKm);
              const cum = state.routeTable.speedProfile?.cum;
              let uFound = targetFrac;
              if (cum) {
                for (let k = 0; k < cum.length; k++) {
                  if (cum[k] >= targetFrac) { uFound = k / (cum.length - 1); break; }
                }
              }
              const crossSec = hookDurA + uFound * state.durationSec;
              sfxEvents.push({ sec: crossSec, type: 'pop' });
              if (state.speedRamp && st.action === 'pass') sfxEvents.push({ sec: crossSec + 0.25, type: 'turbo' });
            });
          }
          audioBuffer = await soundEngine.renderOfflineAudio({
            startSec,
            lenSec,
            profile: activeSoundProfile,
            getSpeedAtSec: (absSec) => {
              const dSec = absSec - hookDurA;
              if (dSec < 0 || dSec > state.durationSec) return { spd: 0, isStopped: true };
              const { speedFactor } = mapTimeToDistAndSpeed(dSec / state.durationSec);
              return { spd: speedFactor, isStopped: speedFactor < 0.04 };
            },
            events: sfxEvents
          });
          if (audioBuffer) canEncodeAudio = true;
        }
      } catch {}
    }

    try {
      const muxerOpts = {
        target: new Mp4Muxer.ArrayBufferTarget(),
        video: { codec: 'avc', width: outW, height: outH },
        fastStart: 'in-memory'
      };
      if (canEncodeAudio) {
        muxerOpts.audio = { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 };
      }
      const muxer = new Mp4Muxer.Muxer(muxerOpts);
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
        for (const tm of camDirector.getActiveMediaAt(curSec)) {
          if (tm.videoEl) await seekVideoExact(tm.videoEl, Math.max(0, curSec - tm.start));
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

        if (canEncodeAudio && audioBuffer) {
          try {
            $('rec-text').textContent = 'Encoding Audio...';
            const aEnc = new AudioEncoder({
              output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
              error: () => {}
            });
            aEnc.configure({ codec: 'mp4a.40.2', numberOfChannels: 2, sampleRate: 48000, bitrate: 128000 });
            const ch0 = audioBuffer.getChannelData(0);
            const ch1 = audioBuffer.getChannelData(1);
            const chunkSize = 48000; // 1s chunks
            for (let off = 0; off < audioBuffer.length; off += chunkSize) {
              const len = Math.min(chunkSize, audioBuffer.length - off);
              const planar = new Float32Array(len * 2);
              planar.set(ch0.subarray(off, off + len), 0);
              planar.set(ch1.subarray(off, off + len), len);
              const ad = new AudioData({
                format: 'f32-planar',
                sampleRate: 48000,
                numberOfFrames: len,
                numberOfChannels: 2,
                timestamp: Math.round((off / 48000) * 1_000_000),
                data: planar
              });
              aEnc.encode(ad);
              ad.close();
            }
            await aEnc.flush();
            aEnc.close();
          } catch {}
        }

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
      camDirector.setVisibleForExport(false);
      $('btn-export').disabled = false;
      $('btn-stop-export').classList.add('hidden');
      $('rec-badge').classList.add('hidden');
      renderAtSec(elapsedSec, true, 0.033);
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  // ---- Init Stored Gemini Key & Model ----
  if (state.geminiKey) {
    $('gemini-api-key').value = state.geminiKey;
    $('gemini-key-status').textContent = '✓ Local API Key सेव है (AI Stops Ready!)';
  }
  $('gemini-model').value = state.geminiModel;

  $('btn-save-key').addEventListener('click', () => {
    state.geminiKey = $('gemini-api-key').value.trim();
    state.geminiModel = $('gemini-model').value.trim() || 'gemini-2.5-flash';
    localStorage.setItem('mapstudio_gemini_key', state.geminiKey);
    localStorage.setItem('mapstudio_gemini_model', state.geminiModel);
    $('gemini-key-status').textContent = state.geminiKey ? '✓ Local API Key सेव हो गई!' : 'Key हटा दी गई।';
    toast(state.geminiKey ? '✓ Gemini API Key लोकली सेव हो गई!' : 'API Key हटा दी गई।');
  });
  $('btn-open-key-step1').addEventListener('click', () => {
    goToStep(1);
    setTimeout(() => $('gemini-api-key').focus(), 80);
  });
  $('btn-ai-gen-stops').addEventListener('click', generateStopsWithGemini);

  // ---- Region & Flag Controls ----
  $('opt-region').addEventListener('change', (e) => applyRegionPreset(e.target.value));
  $('opt-flag-country').addEventListener('change', (e) => { state.flagCountry = e.target.value; });
  $('opt-show-flag').addEventListener('change', (e) => { state.showFlag = e.target.checked; });
  $('opt-flag-size').addEventListener('input', (e) => {
    state.flagSize = Number(e.target.value);
    $('val-flag-size').textContent = `${state.flagSize.toFixed(1)}x`;
  });
  $('flag-file').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    loadPropAsset(f, (asset) => {
      state.flagCustom = asset;
      state.flagCountry = 'custom';
      $('opt-flag-country').value = 'custom';
      $('opt-show-flag').checked = true;
      state.showFlag = true;
      $('flag-file-name').textContent = `✓ 3D Flag लोड हो गया: ${f.name.slice(0, 24)}`;
      toast('✓ Custom 3D Flag टॉप-लेफ्ट में सेट हो गया!');
    });
  });

  // ---- Header Title Controls ----
  $('opt-header-title').addEventListener('input', (e) => { state.headerTitle = e.target.value; });
  $('btn-sync-header').addEventListener('click', () => {
    state.headerTitle = '';
    $('opt-header-title').value = '';
    toast('Header Title अब ऑटो Start ➔ End दिखाएगा!');
  });
  $('opt-header-grad').addEventListener('change', (e) => { state.headerGrad = e.target.value; });
  $('opt-header-size').addEventListener('input', (e) => {
    state.headerSize = Number(e.target.value);
    $('val-header-size').textContent = `${state.headerSize}px`;
  });

  // ---- Step & Tab Navigation ----
  $('nav-step-1').addEventListener('click', () => goToStep(1));
  $('nav-step-2').addEventListener('click', () => goToStep(2));
  $('btn-go-step2-top').addEventListener('click', () => goToStep(2));
  $('btn-go-step2-hero').addEventListener('click', () => goToStep(2));
  $('btn-go-step2-bottom').addEventListener('click', () => goToStep(2));
  $('btn-go-step1-top').addEventListener('click', () => goToStep(1));
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // ---- Standard Controls ----
  $('start-pin-img').addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const im = new Image();
    im.onload = () => { state.start.pinImg = im; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); toast('✓ Start Photo Pin जुड़ गया!'); };
    im.src = URL.createObjectURL(f);
  });
  $('end-pin-img').addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const im = new Image();
    im.onload = () => { state.end.pinImg = im; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); toast('✓ End Photo Pin जुड़ गया!'); };
    im.src = URL.createObjectURL(f);
  });
  $('opt-pin-size').addEventListener('input', (e) => {
    state.pinSize = Number(e.target.value);
    $('val-pin-size').textContent = `${state.pinSize.toFixed(1)}x`;
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  $('opt-hook-mode').addEventListener('change', (e) => {
    state.hookMode = e.target.value;
    const isOff = state.hookMode === 'none';
    $('hook-sec-row').classList.toggle('disabled-row', isOff);
    $('hook-zoom-row').classList.toggle('disabled-row', isOff);
    updateExportButtonLabel();
  });
  $('opt-hook-zoom').addEventListener('input', (e) => {
    state.startHookZoom = Number(e.target.value);
    $('val-hook-zoom').textContent = state.startHookZoom.toFixed(1);
  });
  $('opt-hook-sec').addEventListener('input', (e) => {
    state.hookSec = Number(e.target.value);
    $('val-hook-sec').textContent = `${state.hookSec.toFixed(1)}s`;
    updateExportButtonLabel();
  });

  $('kids-file').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) loadKidsFile(f); });
  $('opt-show-kids').addEventListener('change', (e) => { state.kids.enabled = e.target.checked; syncInteractiveMarkers(); });
  $('btn-kids-rot').addEventListener('click', () => { state.kids.rotOffset = (state.kids.rotOffset + Math.PI / 2) % (Math.PI * 2); });
  $('btn-kids-anim').addEventListener('click', () => {
    state.kids.animOn = !state.kids.animOn;
    $('btn-kids-anim').textContent = state.kids.animOn ? '▶ Anim ON' : '❚❚ Anim OFF';
    $('btn-kids-anim').classList.toggle('active', state.kids.animOn);
  });
  $('opt-kids-size').addEventListener('input', (e) => { state.kids.size = Number(e.target.value); $('val-kids-size').textContent = `${state.kids.size.toFixed(1)}x`; });
  $('opt-kids-speed').addEventListener('input', (e) => { state.kids.animSpeed = Number(e.target.value); $('val-kids-speed').textContent = `${state.kids.animSpeed.toFixed(1)}x`; });
  $('opt-kids-vis').addEventListener('change', (e) => { state.kids.vis = e.target.value; });

  $('kids-coords').addEventListener('change', (e) => {
    const val = e.target.value.trim();
    if (!val) { state.kids.lat = null; state.kids.lng = null; syncInteractiveMarkers(); if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); return; }
    const parsed = parseCoords(val);
    if (parsed) {
      state.kids.lat = parsed.lat; state.kids.lng = parsed.lng; state.kids.offX = 0; state.kids.offY = 0;
      syncInteractiveMarkers();
      if (map) map.flyTo({ center: [parsed.lng, parsed.lat], zoom: Math.max(15.0, map.getZoom()), duration: 500 });
      if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
    } else toast('सही फॉर्मेट डालें: 25.74944, 82.68494');
  });
  $('btn-pick-kids').addEventListener('click', () => {
    if (playing) { playing = false; $('btn-play').textContent = '▶ Play'; cancelAnimationFrame(rafId); syncInteractiveMarkers(); }
    setPickTarget('kids');
    toast('🧒 मैप पर क्लिक करके Happy Kids की Exact जगह चुनें!');
  });
  $('btn-reset-kids-pos').addEventListener('click', () => {
    state.kids.lat = null; state.kids.lng = null; state.kids.offX = 52; state.kids.offY = -12; $('kids-coords').value = '';
    syncInteractiveMarkers();
    if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
  });

  $('opt-endhold').addEventListener('input', (e) => { state.endHoldSec = Number(e.target.value); $('val-endhold').textContent = `${state.endHoldSec.toFixed(1)}s`; updateExportButtonLabel(); });
  $('opt-end-zoom').addEventListener('input', (e) => { state.endZoom = Number(e.target.value); $('val-end-zoom').textContent = state.endZoom.toFixed(1); });
  $('opt-end-santa').addEventListener('input', (e) => { state.endSantaScale = Number(e.target.value); $('val-end-santa').textContent = `${state.endSantaScale.toFixed(1)}x`; });

  $('opt-border-style').addEventListener('change', (e) => { state.borderStyle = e.target.value; });
  $('opt-border-width').addEventListener('input', (e) => { state.borderWidth = Number(e.target.value); $('val-border-w').textContent = `${state.borderWidth}px`; });

  $('opt-show-landmarks').addEventListener('change', (e) => { state.showLandmarks = e.target.checked; syncInteractiveMarkers(); if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); });
  $('opt-dblclick-pin').addEventListener('change', (e) => {
    state.dblClickPin = e.target.checked;
    if (map) { if (state.dblClickPin) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable(); }
  });
  $('btn-add-landmark').addEventListener('click', () => { if (!map) return; const c = map.getCenter(); addLandmarkAt(c.lat, c.lng, null); });
  $('btn-auto-landmarks').addEventListener('click', autoFetchLandmarksAlongRoute);

  $('opt-lm-font').addEventListener('change', (e) => { state.lmFont = e.target.value; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); });
  $('opt-lm-style').addEventListener('change', (e) => { state.lmStyle = e.target.value; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); });
  $('opt-lm-size').addEventListener('input', (e) => { state.lmSize = Number(e.target.value); $('val-lm-size').textContent = `${state.lmSize}px`; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); });
  $('opt-lm-color').addEventListener('input', (e) => { state.lmColor = e.target.value; $('val-lm-color').textContent = state.lmColor; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); });
  $('opt-lm-vis').addEventListener('change', (e) => { state.lmVis = e.target.value; $('lm-radius-row').classList.toggle('disabled-row', state.lmVis !== 'proximity'); if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); });
  $('opt-lm-radius').addEventListener('input', (e) => { state.lmRadiusKm = Number(e.target.value); $('val-lm-radius').textContent = `${kmToDisp(state.lmRadiusKm).toFixed(1)} ${unitLabel()}`; if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033); });

  $('opt-confetti-theme').addEventListener('change', (e) => { state.confettiTheme = e.target.value; });

  document.querySelectorAll('.veh-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.veh-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.vehicle = btn.dataset.veh;
      $('custom-veh-box').classList.toggle('hidden', state.vehicle !== 'custom');
    });
  });

  $('custom-veh-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) loadGlbFile(file);
    else {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        state.customType = 'image'; state.customVehImg = im;
        $('glb-controls').classList.add('hidden');
        $('custom-veh-name').textContent = `✓ अपलोड हो गया: ${file.name.slice(0, 24)}`;
      };
      im.src = url;
    }
  });

  $('btn-glb-rot').addEventListener('click', () => { state.glbRotOffset = (state.glbRotOffset + Math.PI / 2) % (Math.PI * 2); });
  $('btn-glb-anim').addEventListener('click', () => {
    state.glbAnimOn = !state.glbAnimOn;
    $('btn-glb-anim').textContent = state.glbAnimOn ? '▶ Anim ON' : '❚❚ Anim OFF';
    $('btn-glb-anim').classList.toggle('active', state.glbAnimOn);
  });
  $('opt-glb-speed').addEventListener('input', (e) => { state.glbAnimSpeed = Number(e.target.value); $('val-glb-speed').textContent = `${state.glbAnimSpeed.toFixed(1)}x`; });
  $('opt-santa-on-car').addEventListener('change', (e) => { state.santaOnCar = e.target.checked; });

  $('fps-30').addEventListener('click', () => { state.exportFps = 30; $('fps-30').classList.add('active'); $('fps-60').classList.remove('active'); updateExportButtonLabel(); });
  $('fps-60').addEventListener('click', () => { state.exportFps = 60; $('fps-60').classList.add('active'); $('fps-30').classList.remove('active'); updateExportButtonLabel(); });

  $('btn-pick-start').addEventListener('click', () => { setPickTarget('start'); toast('मैप पर सिंगल क्लिक करके Start चुनें'); });
  $('btn-pick-end').addEventListener('click', () => { setPickTarget('end'); toast('मैप पर सिंगल क्लिक करके End चुनें'); });

  $('ori-vertical').addEventListener('click', () => {
    state.orientation = 'vertical'; $('ori-vertical').classList.add('active'); $('ori-horizontal').classList.remove('active');
    frame.className = 'video-frame vertical';
    if (map && state.activeStep === 2) setTimeout(() => { map.resize(); resizeOverlay(); if (state.routeTable) renderAtSec(elapsedSec, true, 0.033); }, 60);
  });
  $('ori-horizontal').addEventListener('click', () => {
    state.orientation = 'horizontal'; $('ori-horizontal').classList.add('active'); $('ori-vertical').classList.remove('active');
    frame.className = 'video-frame horizontal';
    if (map && state.activeStep === 2) setTimeout(() => { map.resize(); resizeOverlay(); if (state.routeTable) renderAtSec(elapsedSec, true, 0.033); }, 60);
  });

  function syncCompassControl() {
    const isNorth = state.cameraMode === 'north';
    $('opt-compass').disabled = !isNorth;
    $('compass-row').classList.toggle('disabled-row', !isNorth);
  }
  $('cam-follow').addEventListener('click', () => { state.cameraMode = 'follow'; $('cam-follow').classList.add('active'); $('cam-north').classList.remove('active'); syncCompassControl(); });
  $('cam-north').addEventListener('click', () => { state.cameraMode = 'north'; $('cam-north').classList.add('active'); $('cam-follow').classList.remove('active'); syncCompassControl(); });
  $('opt-compass').addEventListener('change', (e) => { state.showCompass = e.target.checked; });

  $('opt-top-bar').addEventListener('change', (e) => { state.showTopBar = e.target.checked; });
  $('opt-dyn-zoom').addEventListener('change', (e) => { state.dynamicZoom = e.target.checked; });
  $('opt-zoom').addEventListener('input', (e) => { state.zoom = Number(e.target.value); $('val-zoom').textContent = state.zoom.toFixed(1); });
  $('opt-tilt').addEventListener('input', (e) => { state.tilt = Number(e.target.value); $('val-tilt').textContent = `${state.tilt}°`; });
  $('opt-car-size').addEventListener('input', (e) => { state.carSize = Number(e.target.value); $('val-car-size').textContent = `${state.carSize.toFixed(1)}x`; });
  $('opt-car-offset').addEventListener('input', (e) => { state.carOffsetPct = Number(e.target.value); $('val-car-offset').textContent = `${state.carOffsetPct}%`; });
  $('opt-duration').addEventListener('input', (e) => { state.durationSec = Number(e.target.value); $('val-duration').textContent = `${state.durationSec}s`; refreshSpeedProfile(); updateExportButtonLabel(); renderClipsList(); });
  $('opt-slow-start').addEventListener('change', (e) => { state.slowStart = e.target.checked; $('pickup-row').classList.toggle('disabled-row', !state.slowStart); refreshSpeedProfile(); });
  $('opt-pickup').addEventListener('input', (e) => { state.pickupSec = Number(e.target.value); $('val-pickup').textContent = `${state.pickupSec.toFixed(1)}s`; refreshSpeedProfile(); });
  $('opt-turn-slow').addEventListener('change', (e) => { state.turnSlow = e.target.checked; refreshSpeedProfile(); });

  $('opt-summary').addEventListener('change', (e) => { state.showSummary = e.target.checked; });
  $('opt-end-confetti').addEventListener('change', (e) => { state.showEndConfetti = e.target.checked; });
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
    state.stops.push({
      id: `s_${Date.now()}`,
      name: `${state.lang === 'hi' ? 'स्टॉप' : 'Stop'} ${state.stops.length + 1}`,
      fact: '',
      km, lat, lng,
      color: $('ai-stop-color').value || 'yellow',
      confetti: true,
      action: 'pass',
      prop: null,
      propSize: 1.5,
      propTriggerKm: 1.0
    });
    refreshSpeedProfile();
    renderStopsList();
    syncInteractiveMarkers();
  });

  $('btn-add-clip').addEventListener('click', () => {
    const total = state.routeTable ? state.routeTable.totalKm : 27;
    const sKm = Number(Math.max(0, total * 0.2).toFixed(1));
    const eKm = Number(Math.min(total, sKm + 4).toFixed(1));
    state.clips.push({
      id: `c_${Date.now()}`, startKm: sKm, endKm: eKm, label: 'Road Clip',
      position: 'center', xPct: 50, yPct: 50, sizePct: 80, pipCorner: 'br',
      type: null, url: null, mediaDurSec: 0, imgEl: null, videoEl: null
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
    if (elapsedSec >= getTotalTimelineSec()) { elapsedSec = 0; stopPassTimes = {}; lastCamBlockId = null; lastTurboStopId = null; }
    playing = !playing; lastTs = null;
    $('btn-play').textContent = playing ? '❚❚ Pause' : '▶ Play';
    syncInteractiveMarkers();
    if (playing) rafId = requestAnimationFrame(loop);
    else soundEngine.stopEngine();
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

  function setRouteMode(mode) {
    state.routeMode = mode;
    ['mode-road', 'mode2-road'].forEach((id) => $(id)?.classList.toggle('active', mode === 'road'));
    ['mode-train', 'mode2-train'].forEach((id) => $(id)?.classList.toggle('active', mode === 'train'));
    ['mode-flight', 'mode2-flight'].forEach((id) => $(id)?.classList.toggle('active', mode === 'flight'));
    $('train-coach-box').classList.toggle('hidden', mode !== 'train');

    // Update Start & End search placeholders dynamically for clarity
    const phStart = mode === 'train'
      ? '🔍 Search Railway Station (e.g. JNU, Varanasi, LTT)...'
      : (mode === 'flight' ? '🔍 Search Departure Airport (e.g. DEL, BOM, JFK)...' : '🔍 Search Start City, Bazaar or Place...');
    const phEnd = mode === 'train'
      ? '🔍 Search Destination Station (e.g. LTT, NDLS, BSB)...'
      : (mode === 'flight' ? '🔍 Search Arrival Airport (e.g. LHR, DXB, BOM)...' : '🔍 Search Final City, Bazaar or Place...');
    if ($('start-search')) $('start-search').placeholder = phStart;
    if ($('end-search')) $('end-search').placeholder = phEnd;

    // Auto-switch vehicle icon unless user is using custom .GLB
    if (state.vehicle !== 'custom') {
      const targetVeh = mode === 'train' ? 'train' : (mode === 'flight' ? 'flight' : 'car');
      state.vehicle = targetVeh;
      document.querySelectorAll('.veh-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.veh === targetVeh);
      });
    }
    applyRouteLayerStyle();
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  }

  $('mode-road').addEventListener('click', () => setRouteMode('road'));
  $('mode-train').addEventListener('click', () => setRouteMode('train'));
  $('mode-flight').addEventListener('click', () => setRouteMode('flight'));
  $('mode2-road').addEventListener('click', () => setRouteMode('road'));
  $('mode2-train').addEventListener('click', () => setRouteMode('train'));
  $('mode2-flight').addEventListener('click', () => setRouteMode('flight'));

  $('opt-train-coaches').addEventListener('input', (e) => {
    state.trainCoaches = Number(e.target.value);
    $('val-train-coaches').textContent = String(state.trainCoaches);
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  });

  $('opt-flag-pos').addEventListener('change', (e) => {
    state.flagPos = e.target.value;
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  });

  const camDirector = createCameraDirector({
    getTotalSec: () => getTotalTimelineSec(),
    getCurSec: () => elapsedSec,
    getRouteMeta: () => {
      const totalKm = state.routeTable ? state.routeTable.totalKm : 25;
      const turnPcts = (state.routeTable?.turns || []).slice(0, 6).map((t) => `${Math.round((t.km / totalKm) * 100)}%`);
      const stopPcts = state.stops.map((s) => `${s.name} (${Math.round((s.km / totalKm) * 100)}%)`);
      return { totalKm, mode: state.routeMode, turnPcts, stopPcts };
    },
    getAiConfig: () => ({ apiKey: state.geminiKey, model: state.geminiModel }),
    onSeek: (sec) => {
      if (!state.routeTable) return;
      elapsedSec = Math.max(0, Math.min(getTotalTimelineSec(), sec));
      renderAtSec(elapsedSec, true, 0.033);
    },
    onChange: () => {
      if (state.routeTable && !playing) renderAtSec(elapsedSec, true, 0.033);
    },
    onSpeedChange: () => {
      refreshSpeedProfile();
    },
    onLayoutResize: () => {
      if (map && state.activeStep === 2 && !exporting) {
        map.resize();
        resizeOverlay();
        if (state.routeTable) renderAtSec(elapsedSec, true, 0.033);
      }
    },
    onToast: (msg) => toast(msg, 3400)
  });
  camDirector.bindEvents();

  $('opt-sound-profile').addEventListener('change', (e) => {
    state.soundProfile = e.target.value;
    soundEngine.setEnabled(state.soundProfile !== 'off');
  });
  $('opt-sound-vol').addEventListener('input', (e) => {
    const pct = Number(e.target.value);
    state.soundVol = pct / 100;
    $('val-sound-vol').textContent = `${pct}%`;
    soundEngine.setVolume(state.soundVol);
  });
  $('opt-event-sfx').addEventListener('change', (e) => { state.eventSfx = e.target.checked; });
  $('opt-env-mode').addEventListener('change', (e) => {
    state.envMode = e.target.value;
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-speed-ramp').addEventListener('change', (e) => {
    state.speedRamp = e.target.checked;
    refreshSpeedProfile();
  });
  $('opt-stop-facts').addEventListener('change', (e) => {
    state.showStopFacts = e.target.checked;
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  });

  // Smart Mode-Aware Autocomplete on Dedicated Search Bars (Stations / Airports / Places)
  attachSmartSearch({
    inputEl: $('start-search'),
    listEl: $('start-suggest'),
    getMode: () => state.routeMode,
    getRegion: () => state.region,
    onSelect: (it) => {
      state.start.lat = it.lat;
      state.start.lng = it.lng;
      state.start.name = it.name.replace(/\s*\([A-Z]{2,4}\)$/, '');
      $('start-search').value = it.name;
      $('start-input').value = `${it.lat.toFixed(5)}, ${it.lng.toFixed(5)}`;
      $('start-name').value = state.start.name;
      if (startMarker) startMarker.setLngLat([it.lng, it.lat]);
      if (map) map.flyTo({ center: [it.lng, it.lat], zoom: Math.max(11, map.getZoom()), duration: 500 });
      toast(`✓ Start set: ${it.name}`);
    }
  });
  attachSmartSearch({
    inputEl: $('end-search'),
    listEl: $('end-suggest'),
    getMode: () => state.routeMode,
    getRegion: () => state.region,
    onSelect: (it) => {
      state.end.lat = it.lat;
      state.end.lng = it.lng;
      state.end.name = it.name.replace(/\s*\([A-Z]{2,4}\)$/, '');
      $('end-search').value = it.name;
      $('end-input').value = `${it.lat.toFixed(5)}, ${it.lng.toFixed(5)}`;
      $('end-name').value = state.end.name;
      if (endMarker) endMarker.setLngLat([it.lng, it.lat]);
      if (map) map.flyTo({ center: [it.lng, it.lat], zoom: Math.max(11, map.getZoom()), duration: 500 });
      toast(`✓ End set: ${it.name}`);
    }
  });

  // Also allow pasting coordinates directly into start-input / end-input to update pins immediately!
  $('start-input').addEventListener('change', (e) => {
    const p = parseCoords(e.target.value);
    if (p) {
      state.start.lat = p.lat; state.start.lng = p.lng;
      if (startMarker) startMarker.setLngLat([p.lng, p.lat]);
      if (map) map.flyTo({ center: [p.lng, p.lat], zoom: Math.max(11, map.getZoom()), duration: 450 });
      toast('✓ Start Exact Coordinates सेट हो गए!');
    }
  });
  $('end-input').addEventListener('change', (e) => {
    const p = parseCoords(e.target.value);
    if (p) {
      state.end.lat = p.lat; state.end.lng = p.lng;
      if (endMarker) endMarker.setLngLat([p.lng, p.lat]);
      if (map) map.flyTo({ center: [p.lng, p.lat], zoom: Math.max(11, map.getZoom()), duration: 450 });
      toast('✓ End Exact Coordinates सेट हो गए!');
    }
  });

  // ---- Header Color, Gap, Unlock Drag & Reset ----
  $('opt-header-color').addEventListener('input', (e) => {
    state.headerColor = e.target.value;
    state.headerGrad = 'custom';
    $('opt-header-grad').value = 'custom';
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  });
  $('opt-header-gap').addEventListener('input', (e) => {
    state.headerGap = Number(e.target.value);
    $('val-header-gap').textContent = `${state.headerGap}px`;
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  });
  function resetHeaderPos() {
    state.headerXPct = 50;
    state.headerYPx = 10;
    state.headerGap = 18;
    $('opt-header-gap').value = 18;
    $('val-header-gap').textContent = '18px';
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
    toast('✓ Header पोज़ीशन रीसेट हो गई');
  }
  $('btn-reset-header').addEventListener('click', resetHeaderPos);
  $('btn-reset-header-2').addEventListener('click', resetHeaderPos);
  $('btn-unlock-header').addEventListener('click', () => {
    state.headerUnlocked = !state.headerUnlocked;
    $('btn-unlock-header').textContent = state.headerUnlocked ? '🔓 Drag ON' : '🔒 Locked';
    $('btn-unlock-header').classList.toggle('active', state.headerUnlocked);
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
    toast(state.headerUnlocked ? '🔓 Header अनलॉक हो गया — अब Preview में ड्रैग करें!' : '🔒 Header लॉक हो गया');
  });

  // ---- Multi-Line Summary Detail Size & Local Save ----
  $('opt-summary-size').addEventListener('input', (e) => {
    state.summaryDetailSize = Number(e.target.value);
    $('val-summary-size').textContent = `${state.summaryDetailSize.toFixed(1)}px`;
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
  });
  $('btn-save-summary').addEventListener('click', () => {
    state.summaryTitle = $('summary-title').value;
    state.summaryText = $('summary-text').value;
    try {
      localStorage.setItem('mapstudio_last_summary', JSON.stringify({
        title: state.summaryTitle,
        text: state.summaryText,
        detailSize: state.summaryDetailSize
      }));
    } catch {}
    if (state.routeTable && !playing && state.activeStep === 2) renderAtSec(elapsedSec, true, 0.033);
    toast('✓ Summary Card (Multi-line + Size) सेव हो गया!');
  });
  try {
    const savedSum = JSON.parse(localStorage.getItem('mapstudio_last_summary') || 'null');
    if (savedSum) {
      if (savedSum.title) { state.summaryTitle = savedSum.title; $('summary-title').value = savedSum.title; }
      if (savedSum.text) { state.summaryText = savedSum.text; $('summary-text').value = savedSum.text; }
      if (savedSum.detailSize) {
        state.summaryDetailSize = Number(savedSum.detailSize);
        $('opt-summary-size').value = state.summaryDetailSize;
        $('val-summary-size').textContent = `${state.summaryDetailSize.toFixed(1)}px`;
      }
    }
  } catch {}

  // ---- Dedicated Saved Trips (Local) + JSON Export/Import ----
  function refreshSavedTripsDropdown(selectId = null) {
    const sel = $('saved-trips-select');
    if (!sel) return;
    const list = listSavedTrips();
    sel.innerHTML = `<option value="">-- Saved Trips (${list.length}) --</option>`;
    list.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.name} (${(t.data?.stops || []).length} stops, ${(t.data?.landmarks || []).length} places)`;
      if (selectId && t.id === selectId) opt.selected = true;
      sel.appendChild(opt);
    });
  }

  function applyLoadedTripData(data, tripLabel = '') {
    if (!data) return;
    if (data.region && REGION_PRESETS[data.region]) {
      $('opt-region').value = data.region;
      applyRegionPreset(data.region);
    }
    if (data.routeMode) setRouteMode(data.routeMode);
    if (Number.isFinite(data.trainCoaches)) {
      state.trainCoaches = data.trainCoaches;
      $('opt-train-coaches').value = data.trainCoaches;
      $('val-train-coaches').textContent = String(data.trainCoaches);
    }
    if (data.start && Number.isFinite(data.start.lat)) {
      state.start.lat = data.start.lat;
      state.start.lng = data.start.lng;
      state.start.name = data.start.name || 'Start';
      state.start.offX = data.start.offX || 0;
      state.start.offY = data.start.offY || 0;
      $('start-input').value = `${state.start.lat.toFixed(5)}, ${state.start.lng.toFixed(5)}`;
      $('start-name').value = state.start.name;
      if (startMarker) startMarker.setLngLat([state.start.lng, state.start.lat]);
    }
    if (data.end && Number.isFinite(data.end.lat)) {
      state.end.lat = data.end.lat;
      state.end.lng = data.end.lng;
      state.end.name = data.end.name || 'End';
      state.end.offX = data.end.offX || 0;
      state.end.offY = data.end.offY || 0;
      $('end-input').value = `${state.end.lat.toFixed(5)}, ${state.end.lng.toFixed(5)}`;
      $('end-name').value = state.end.name;
      if (endMarker) endMarker.setLngLat([state.end.lng, state.end.lat]);
    }
    if (data.header) {
      state.headerTitle = data.header.title || '';
      state.headerGrad = data.header.grad || 'royal_gold';
      state.headerColor = data.header.color || '#facc15';
      state.headerSize = data.header.size || 15;
      state.headerGap = data.header.gap || 18;
      state.headerXPct = data.header.xPct ?? 50;
      state.headerYPx = data.header.yPx ?? 10;
      $('opt-header-title').value = state.headerTitle;
      $('opt-header-grad').value = state.headerGrad;
      $('opt-header-color').value = state.headerColor;
      $('opt-header-size').value = state.headerSize;
      $('val-header-size').textContent = `${state.headerSize}px`;
      $('opt-header-gap').value = state.headerGap;
      $('val-header-gap').textContent = `${state.headerGap}px`;
    }
    if (data.summary) {
      state.showSummary = data.summary.show !== false;
      state.summaryTitle = data.summary.title || '';
      state.summaryText = data.summary.text || '';
      state.summaryDetailSize = data.summary.detailSize || 12.5;
      state.summaryXPct = data.summary.xPct ?? 50;
      state.summaryYPct = data.summary.yPct ?? 80;
      $('opt-summary').checked = state.showSummary;
      $('summary-title').value = state.summaryTitle;
      $('summary-text').value = state.summaryText;
      $('opt-summary-size').value = state.summaryDetailSize;
      $('val-summary-size').textContent = `${state.summaryDetailSize.toFixed(1)}px`;
    }
    if (Array.isArray(data.stops)) {
      state.stops = data.stops.map((s, idx) => ({
        id: s.id || `s_${Date.now()}_${idx}`,
        name: s.name || '',
        fact: s.fact || '',
        km: Number(s.km) || 1,
        lat: Number.isFinite(s.lat) ? s.lat : null,
        lng: Number.isFinite(s.lng) ? s.lng : null,
        color: s.color || 'yellow',
        confetti: Boolean(s.confetti),
        action: s.action || 'pass',
        prop: null,
        propSize: s.propSize || 1.5,
        propTriggerKm: s.propTriggerKm || 1.0
      }));
    }
    if (Array.isArray(data.landmarks)) {
      state.landmarks = data.landmarks.map((l, idx) => ({
        id: l.id || `lm_${Date.now()}_${idx}`,
        name: l.name || '',
        lat: Number(l.lat),
        lng: Number(l.lng),
        visible: l.visible !== false,
        scale: l.scale || 1.0,
        prop: null,
        propSize: l.propSize || 1.5,
        propTriggerKm: l.propTriggerKm || 1.5
      })).filter((l) => Number.isFinite(l.lat) && Number.isFinite(l.lng));
    }
    if (data.camera) {
      camDirector.loadState(data.camera);
    }

    renderStopsList();
    renderLandmarksList();
    syncInteractiveMarkers();
    if (tripLabel) $('trip-save-name').value = tripLabel;
    toast(`✓ "${tripLabel || 'Trip'}" लोड हो गया! अब "Route बनाएँ & Play करें" दबाएँ।`, 3400);
  }

  $('btn-save-trip').addEventListener('click', () => {
    state.start.name = $('start-name').value.trim() || state.start.name;
    state.end.name = $('end-name').value.trim() || state.end.name;
    state.summaryTitle = $('summary-title').value;
    state.summaryText = $('summary-text').value;
    const name = $('trip-save-name').value.trim() || `${state.start.name} → ${state.end.name}`;
    const payload = serializeTrip(state, camDirector);
    const saved = saveTripLocal(name, payload);
    $('trip-save-name').value = saved.name;
    refreshSavedTripsDropdown(saved.id);
    toast(`💾 "${saved.name}" लोकली सेव हो गया!`);
  });

  $('btn-load-trip').addEventListener('click', () => {
    const id = $('saved-trips-select').value;
    if (!id) { toast('पहले कोई Saved Trip चुनें'); return; }
    const found = listSavedTrips().find((t) => t.id === id);
    if (found) applyLoadedTripData(found.data, found.name);
  });

  $('btn-del-trip').addEventListener('click', () => {
    const id = $('saved-trips-select').value;
    if (!id) return;
    deleteTripLocal(id);
    refreshSavedTripsDropdown();
    toast('Saved Trip हटा दिया गया');
  });

  $('btn-export-trip-json').addEventListener('click', () => {
    state.start.name = $('start-name').value.trim() || state.start.name;
    state.end.name = $('end-name').value.trim() || state.end.name;
    state.summaryTitle = $('summary-title').value;
    state.summaryText = $('summary-text').value;
    const name = $('trip-save-name').value.trim() || `${state.start.name}-to-${state.end.name}`;
    exportTripJsonFile(name, serializeTrip(state, camDirector));
    toast('⬇ Trip + Stops + Places (.json) डाउनलोड हो गया!');
  });

  $('import-trip-json').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseImportedTripJson(String(reader.result || ''));
        applyLoadedTripData(imported.data, imported.name);
        // Also save automatically to local Saved Trips list for instant reuse!
        const saved = saveTripLocal(imported.name, imported.data);
        refreshSavedTripsDropdown(saved.id);
      } catch (err) {
        toast(`Import Error: ${err.message}`, 3800);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  refreshSavedTripsDropdown();
  syncCompassControl();
  updateExportButtonLabel();
})();
