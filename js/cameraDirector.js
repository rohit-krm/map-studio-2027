// Clean, Compact Multi-Layer Studio Timeline (Single Active Layer View + Toggleable AI Bar)
// Non-destructive: when Camera Director is OFF, camera evaluation returns null (100% steady camera).

export const CAMERA_PRESETS = {
  follow_close:  { label: 'Smooth Follow',  zoomOffset:  0.7, pitch: 48, bearingOffset:  0, orbitSpeed:  0, color: '#00e5ff' },
  wide_overview: { label: 'High Overview',  zoomOffset: -1.6, pitch: 32, bearingOffset:  0, orbitSpeed:  0, color: '#a855f7' },
  drone_orbit:   { label: 'Gentle Orbit',   zoomOffset: -0.9, pitch: 44, bearingOffset:  0, orbitSpeed: 16, color: '#facc15' },
  low_hero:      { label: 'Cinematic Hero', zoomOffset:  1.2, pitch: 62, bearingOffset:  0, orbitSpeed:  0, color: '#f97316' },
  top_down:      { label: 'Top-Down Map',   zoomOffset: -1.1, pitch:  0, bearingOffset:  0, orbitSpeed:  0, color: '#22c55e' },
  fly_ahead:     { label: 'Fly-Ahead',      zoomOffset:  0.3, pitch: 50, bearingOffset: 16, orbitSpeed:  0, color: '#ec4899' }
};

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function wrapDeg(d) { return ((d % 360) + 360) % 360; }
function lerpAngleShortest(a, b, t) {
  const diff = (((b - a) + 540) % 360) - 180;
  return wrapDeg(a + diff * t);
}
function cubicEaseInOut(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function createCameraDirector({ getTotalSec, getCurSec, getRouteMeta, getAiConfig, onSeek, onChange, onSpeedChange, onLayoutResize, onToast }) {
  const director = {
    enabled: false,
    collapsed: false,
    activeLayer: 'all',     // 'all' | 'camera' | 'media' | 'text' (Multi-Track Editor default!)
    showAiBar: false,
    selectedLayer: null,
    selectedId: null,
    blocks: [],
    mediaBlocks: [],
    textBlocks: []
  };

  const $ = (id) => document.getElementById(id);

  function notifyLayout() {
    if (typeof onLayoutResize === 'function') {
      requestAnimationFrame(() => setTimeout(onLayoutResize, 30));
    }
  }

  function sorted(arr) {
    return arr.slice().sort((a, b) => a.start - b.start);
  }

  function makeBlock(presetKey, start, duration, transition = 'smooth', speedMul = 1.0) {
    const p = CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.follow_close;
    return {
      id: `cam_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      preset: presetKey,
      start: Number(Math.max(0, start).toFixed(1)),
      duration: Number(Math.max(0.8, duration).toFixed(1)),
      zoomOffset: p.zoomOffset,
      pitch: p.pitch,
      bearingOffset: p.bearingOffset,
      speedMul: Number(clamp(speedMul || 1.0, 0.35, 2.5).toFixed(2)),
      transition
    };
  }

  function computeBlockPose(blk, sec, baseZoom, baseBearing) {
    const p = CAMERA_PRESETS[blk.preset] || CAMERA_PRESETS.follow_close;
    const localSec = Math.max(0, sec - blk.start);
    const orbitAdd = (p.orbitSpeed || 0) * localSec;
    return {
      zoom: clamp(baseZoom + blk.zoomOffset, 2.0, 18.0),
      pitch: clamp(blk.pitch, 0, 75),
      bearing: wrapDeg(baseBearing + blk.bearingOffset + orbitAdd)
    };
  }

  function getSpeedMultiplierAt(sec) {
    if (!director.enabled || !director.blocks.length) return 1.0;
    const list = sorted(director.blocks);
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (sec >= b.start && sec <= b.start + b.duration) {
        return clamp(b.speedMul || 1.0, 0.35, 2.5);
      }
    }
    return 1.0;
  }

  function evaluate(sec, baseZoom, basePitch, baseBearing) {
    if (!director.enabled || director.blocks.length === 0) return null;
    const list = sorted(director.blocks);

    let activeIdx = -1;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (sec >= b.start && sec <= b.start + b.duration) {
        activeIdx = i;
        break;
      }
    }

    if (activeIdx === -1) {
      let prevIdx = -1;
      for (let i = 0; i < list.length; i++) {
        if (list[i].start <= sec) prevIdx = i;
      }
      if (prevIdx === -1) return null;
      const prevBlk = list[prevIdx];
      return { ...computeBlockPose(prevBlk, prevBlk.start + prevBlk.duration, baseZoom, baseBearing), activeId: prevBlk.id };
    }

    const blk = list[activeIdx];
    const targetPose = computeBlockPose(blk, sec, baseZoom, baseBearing);
    if (blk.transition === 'cut') return { ...targetPose, activeId: blk.id };

    const transDur = Math.min(1.5, Math.max(0.4, blk.duration * 0.38));
    const localSec = sec - blk.start;
    if (localSec >= transDur) return { ...targetPose, activeId: blk.id };

    let fromPose;
    if (activeIdx > 0) {
      const prevBlk = list[activeIdx - 1];
      fromPose = computeBlockPose(prevBlk, prevBlk.start + prevBlk.duration, baseZoom, baseBearing);
    } else {
      fromPose = { zoom: baseZoom, pitch: clamp(basePitch, 0, 75), bearing: wrapDeg(baseBearing) };
    }

    const ease = cubicEaseInOut(localSec / transDur);
    return {
      zoom: fromPose.zoom + (targetPose.zoom - fromPose.zoom) * ease,
      pitch: fromPose.pitch + (targetPose.pitch - fromPose.pitch) * ease,
      bearing: lerpAngleShortest(fromPose.bearing, targetPose.bearing, ease),
      activeId: blk.id
    };
  }

  function getActiveMediaAt(sec) {
    return director.mediaBlocks.filter((m) => m.url && sec >= m.start && sec <= m.start + m.duration);
  }

  function getActiveTextsAt(sec) {
    return director.textBlocks.filter((t) => t.text && t.text.trim() && sec >= t.start && sec <= t.start + t.duration);
  }

  function addOrUpdateStopMedia({ stopId, label, startSec, durationSec = 3.2, file }) {
    const url = URL.createObjectURL(file);
    const isVideo = file.type.startsWith('video/');
    let blk = stopId ? director.mediaBlocks.find((m) => m.stopId === stopId) : null;
    if (blk && blk.url) { try { URL.revokeObjectURL(blk.url); } catch {} }

    if (!blk) {
      blk = {
        id: `med_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
        stopId: stopId || null,
        label: label || file.name.slice(0, 18),
        start: Number(Math.max(0, startSec).toFixed(1)),
        duration: Number(Math.max(0.8, durationSec).toFixed(1)),
        xPct: 50,
        yPct: 30,
        sizePct: 56,
        type: isVideo ? 'video' : 'image',
        url,
        imgEl: null,
        videoEl: null,
        mediaDurSec: 0
      };
      director.mediaBlocks.push(blk);
    } else {
      blk.label = label || file.name.slice(0, 18);
      blk.type = isVideo ? 'video' : 'image';
      blk.url = url;
      blk.imgEl = null;
      blk.videoEl = null;
      blk.mediaDurSec = 0;
    }

    if (isVideo) {
      const v = document.createElement('video');
      v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.addEventListener('loadedmetadata', () => { blk.mediaDurSec = Number.isFinite(v.duration) ? v.duration : 0; });
      blk.videoEl = v;
    } else {
      const im = new Image();
      im.onload = () => { onChange(); };
      im.src = url;
      blk.imgEl = im;
    }

    director.collapsed = false;
    if (director.activeLayer !== 'all') director.activeLayer = 'media';
    director.selectedLayer = 'media';
    director.selectedId = blk.id;
    renderUI();
    notifyLayout();
    onSeek(Math.min(getTotalSec(), blk.start + 0.3));
    onChange();
    return blk;
  }

  function removeStopMedia(stopId) {
    const idx = director.mediaBlocks.findIndex((m) => m.stopId === stopId);
    if (idx >= 0) {
      const blk = director.mediaBlocks[idx];
      if (blk.url) { try { URL.revokeObjectURL(blk.url); } catch {} }
      director.mediaBlocks.splice(idx, 1);
      if (director.selectedId === blk.id) { director.selectedLayer = null; director.selectedId = null; }
      renderUI();
      onChange();
    }
  }

  function addTextBlock(initialText = 'खास लोकेशन', startSec = null) {
    const total = Math.max(4, getTotalSec());
    const start = startSec !== null ? startSec : Math.min(Math.max(0, total - 3), getCurSec());
    const blk = {
      id: `txt_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      text: initialText,
      start: Number(Math.max(0, start).toFixed(1)),
      duration: Number(Math.min(3.5, Math.max(1.0, total - start)).toFixed(1)),
      xPct: 50,
      yPct: 75,
      fontSize: 15,
      color: '#fef08a',
      bgStyle: 'pill'
    };
    director.textBlocks.push(blk);
    director.collapsed = false;
    if (director.activeLayer !== 'all') director.activeLayer = 'text';
    director.selectedLayer = 'text';
    director.selectedId = blk.id;
    renderUI();
    notifyLayout();
    onSeek(Math.min(total, blk.start + 0.2));
    onChange();
    onToast('✓ Text Layer जुड़ गया — Preview में टेक्स्ट को ड्रैग करें!');
    return blk;
  }

  function applyPresetCinematicAuto() {
    const total = Math.max(8, getTotalSec());
    const fracs = [
      { preset: 'wide_overview', p0: 0.00, p1: 0.24, spd: 1.0 },
      { preset: 'follow_close',  p0: 0.24, p1: 0.56, spd: 1.15 },
      { preset: 'drone_orbit',   p0: 0.56, p1: 0.80, spd: 0.85 },
      { preset: 'low_hero',      p0: 0.80, p1: 1.00, spd: 0.90 }
    ];
    director.blocks = fracs.map((f) =>
      makeBlock(f.preset, total * f.p0, total * (f.p1 - f.p0), 'smooth', f.spd)
    );
    director.enabled = true;
    director.collapsed = false;
    if (director.activeLayer !== 'all') director.activeLayer = 'camera';
    director.selectedLayer = null;
    director.selectedId = null;
    renderUI();
    notifyLayout();
    onSpeedChange();
    onChange();
  }

  function applyPresetDynamicReels() {
    const total = Math.max(6, getTotalSec());
    const fracs = [
      { preset: 'wide_overview', p0: 0.00, p1: 0.18, spd: 1.1 },
      { preset: 'follow_close',  p0: 0.18, p1: 0.42, spd: 1.4 },
      { preset: 'fly_ahead',     p0: 0.42, p1: 0.62, spd: 0.85 },
      { preset: 'top_down',      p0: 0.62, p1: 0.80, spd: 1.3 },
      { preset: 'drone_orbit',   p0: 0.80, p1: 1.00, spd: 0.8 }
    ];
    director.blocks = fracs.map((f) =>
      makeBlock(f.preset, total * f.p0, total * (f.p1 - f.p0), 'smooth', f.spd)
    );
    director.enabled = true;
    director.collapsed = false;
    if (director.activeLayer !== 'all') director.activeLayer = 'camera';
    director.selectedLayer = null;
    director.selectedId = null;
    renderUI();
    notifyLayout();
    onSpeedChange();
    onChange();
  }

  function addBlock() {
    const total = Math.max(6, getTotalSec());
    const list = sorted(director.blocks);
    let start = 0;
    if (list.length > 0) {
      const last = list[list.length - 1];
      start = Math.min(Math.max(0, total - 2.0), Number((last.start + last.duration).toFixed(1)));
    }
    const dur = Number(Math.min(5.0, Math.max(1.5, total - start)).toFixed(1));
    const keys = Object.keys(CAMERA_PRESETS);
    const blk = makeBlock(keys[list.length % keys.length], start, dur, 'smooth', 1.0);
    director.blocks.push(blk);
    if (director.activeLayer !== 'all') director.activeLayer = 'camera';
    director.selectedLayer = 'camera';
    director.selectedId = blk.id;
    director.enabled = true;
    director.collapsed = false;
    renderUI();
    notifyLayout();
    onSpeedChange();
    onChange();
  }

  async function generateTimelineWithAI() {
    const { apiKey, model } = getAiConfig();
    if (!apiKey) {
      onToast('पहले Step 1 में अपनी Gemini API Key सेव करें!');
      return;
    }
    const promptInput = $('cam-ai-prompt');
    const userPrompt = (promptInput?.value || '').trim() ||
      'Start high overview, speed up on straight roads, slow down with close cinematic zoom on turns, gentle orbit near destination.';
    const total = Math.max(6, getTotalSec());
    const meta = getRouteMeta();
    const btn = $('btn-cam-ai');
    if (btn) { btn.disabled = true; btn.textContent = '⏳...'; }

    const sysPrompt = `You are a cinematic camera & pacing director for MapStudio PRO.
Total Video Duration: ${total.toFixed(1)} seconds
Route Distance: ${meta.totalKm.toFixed(1)} km (${meta.mode} mode)
Major Turns (%): ${meta.turnPcts.join(', ') || 'Few gentle curves'}
Stops (%): ${meta.stopPcts.join(', ') || 'None'}
Allowed presets: "wide_overview", "follow_close", "drone_orbit", "low_hero", "top_down", "fly_ahead".
User Instruction: "${userPrompt}"
Return ONLY a valid JSON array (4 to 6 sequential blocks covering 0 to ${total.toFixed(1)}s):
[
  { "preset": "wide_overview", "start": 0, "duration": 5.0, "zoomOffset": -1.4, "pitch": 36, "bearingOffset": 0, "speedMul": 1.2, "transition": "smooth" }
]`;

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-2.5-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: sysPrompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.25 }
        })
      });
      if (!res.ok) {
        const errD = await res.json().catch(() => ({}));
        throw new Error(errD?.error?.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(raw.replace(/```json/gi, '').replace(/```/g, '').trim());
      if (!Array.isArray(parsed) || !parsed.length) throw new Error('Empty AI timeline');

      director.blocks = parsed.map((item, idx) => {
        const key = CAMERA_PRESETS[item.preset] ? item.preset : 'follow_close';
        const blk = makeBlock(key, Number(item.start) || 0, Number(item.duration) || 4, item.transition === 'cut' ? 'cut' : 'smooth', Number(item.speedMul) || 1.0);
        if (Number.isFinite(Number(item.zoomOffset))) blk.zoomOffset = clamp(Number(item.zoomOffset), -2.5, 2.5);
        if (Number.isFinite(Number(item.pitch))) blk.pitch = clamp(Number(item.pitch), 0, 75);
        if (Number.isFinite(Number(item.bearingOffset))) blk.bearingOffset = clamp(Number(item.bearingOffset), -180, 180);
        blk.id = `cam_ai_${Date.now()}_${idx}`;
        return blk;
      });
      director.enabled = true;
      director.collapsed = false;
      director.showAiBar = false;
      if (director.activeLayer !== 'all') director.activeLayer = 'camera';
      director.selectedLayer = null;
      director.selectedId = null;
      renderUI();
      notifyLayout();
      onSpeedChange();
      onChange();
      onToast(`✨ AI Director ने ${director.blocks.length} camera blocks सेट कर दिए!`);
    } catch (err) {
      onToast(`AI Camera Error: ${err.message}`);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '✨ Fit'; }
    }
  }

  function loadState(savedCam) {
    if (!savedCam) return;
    director.enabled = Boolean(savedCam.enabled);
    director.blocks = Array.isArray(savedCam.blocks) ? savedCam.blocks.map((b) => ({ ...b })) : [];
    director.textBlocks = Array.isArray(savedCam.textBlocks) ? savedCam.textBlocks.map((t) => ({ ...t })) : [];
    director.selectedId = null;
    director.selectedLayer = null;
    renderUI();
    onSpeedChange();
  }

  function fmtTc(s) {
    const v = Math.max(0, Number(s) || 0);
    const m = Math.floor(v / 60);
    const rem = v - m * 60;
    return `${String(m).padStart(2, '0')}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
  }

  function updatePlayhead(sec) {
    const total = Math.max(1, getTotalSec());
    const pct = `${clamp((sec / total) * 100, 0, 100)}%`;
    ['stops-playhead', 'cam-playhead', 'media-playhead', 'text-playhead'].forEach((id) => {
      const el = $(id);
      if (el) el.style.left = pct;
    });
    const tc = $('tl-timecode');
    if (tc) tc.textContent = `${fmtTc(sec)} / ${fmtTc(total)}`;
  }

  let dragOp = null;

  function renderTrackLayer(trackEl, items, layerName, colorFn, labelFn) {
    if (!trackEl) return;
    trackEl.querySelectorAll('.cam-block').forEach((el) => el.remove());
    const total = Math.max(1, getTotalSec());
    const list = sorted(items);
    const empty = trackEl.querySelector('.cam-empty-hint');
    if (empty) empty.classList.toggle('hidden', list.length > 0);

    list.forEach((blk) => {
      const leftPct = clamp((blk.start / total) * 100, 0, 100);
      const widthPct = clamp((blk.duration / total) * 100, 3.2, 100 - leftPct);
      const isSel = director.selectedLayer === layerName && director.selectedId === blk.id;

      const div = document.createElement('div');
      div.className = `cam-block${isSel ? ' selected' : ''}`;
      div.style.left = `${leftPct}%`;
      div.style.width = `${widthPct}%`;
      div.style.setProperty('--blk-color', colorFn(blk));
      div.title = `${labelFn(blk)} • ${blk.start}s–${(blk.start + blk.duration).toFixed(1)}s (Drag to move / edges to resize)`;
      div.innerHTML = `
        <span class="cam-handle cam-handle-l"></span>
        <span class="cam-blk-lbl">${labelFn(blk)}</span>
        <span class="cam-blk-time">${blk.duration}s</span>
        <span class="cam-handle cam-handle-r"></span>
      `;

      div.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        director.selectedLayer = layerName;
        director.selectedId = blk.id;
        const rect = trackEl.getBoundingClientRect();
        let mode = 'move';
        if (e.target.classList.contains('cam-handle-l')) mode = 'resize-l';
        else if (e.target.classList.contains('cam-handle-r')) mode = 'resize-r';
        dragOp = {
          layer: layerName,
          mode,
          blk,
          startX: e.clientX,
          origStart: blk.start,
          origDur: blk.duration,
          trackW: Math.max(100, rect.width)
        };
        renderUI();
        notifyLayout();
        if (layerName !== 'camera') {
          const cur = getCurSec();
          if (cur < blk.start || cur > blk.start + blk.duration) {
            onSeek(Math.min(total, blk.start + 0.2));
          }
        }
      });

      trackEl.appendChild(div);
    });
  }

  function renderUI() {
    const panel = $('cam-timeline-panel');
    if (!panel) return;
    const body = $('cam-timeline-body');
    const toggle = $('opt-cam-director');
    const arrow = $('cam-collapse-arrow');
    const ruler = $('cam-ruler');

    if (toggle) toggle.checked = director.enabled;
    if (body) body.classList.toggle('hidden', director.collapsed);
    if (arrow) arrow.textContent = director.collapsed ? '▴' : '▾';
    panel.classList.toggle('director-on', director.enabled);

    // Sync Layer Switcher Pills & show ONLY active layer track (keeps preview HUGE!)
    document.querySelectorAll('.tl-layer-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.layer === director.activeLayer);
    });
    const isAll = director.activeLayer === 'all';
    $('stops-layer-row')?.classList.toggle('hidden', !isAll);
    $('cam-layer-row')?.classList.toggle('hidden', !isAll && director.activeLayer !== 'camera');
    $('media-layer-row')?.classList.toggle('hidden', !isAll && director.activeLayer !== 'media');
    $('text-layer-row')?.classList.toggle('hidden', !isAll && director.activeLayer !== 'text');
    $('cam-layer-row')?.classList.toggle('layer-dimmed', !director.enabled);

    $('tl-cam-actions')?.classList.toggle('hidden', !isAll && director.activeLayer !== 'camera');
    $('tl-media-actions')?.classList.toggle('hidden', !isAll && director.activeLayer !== 'media');
    $('tl-text-actions')?.classList.toggle('hidden', !isAll && director.activeLayer !== 'text');
    $('cam-ai-bar-wrap')?.classList.toggle('hidden', !director.showAiBar);

    const total = Math.max(1, getTotalSec());

    const stopsTrack = $('stops-blocks-track');
    if (stopsTrack) {
      const stopsList = typeof getStopMarkers === 'function' ? (getStopMarkers() || []) : [];
      stopsTrack.innerHTML = '';
      if (!stopsList.length) {
        const hint = document.createElement('span');
        hint.className = 'cam-empty-hint';
        hint.textContent = 'रूट के स्टॉप्स यहाँ टाइमलाइन पर ऑटो-पिन होंगे (क्लिक करके जंप करें)';
        stopsTrack.appendChild(hint);
      } else {
        stopsList.forEach((st) => {
          const pin = document.createElement('button');
          pin.type = 'button';
          pin.className = 'tl-stop-pin';
          pin.style.left = `${clamp((st.sec / total) * 100, 1, 98)}%`;
          pin.title = `${st.name} (${st.sec.toFixed(1)}s) — क्लिक करके जंप करें`;
          pin.textContent = `📍 ${st.name.slice(0, 12)}`;
          pin.addEventListener('click', (e) => {
            e.stopPropagation();
            updatePlayhead(st.sec);
            onSeek?.(st.sec);
          });
          stopsTrack.appendChild(pin);
        });
      }
      const sp = document.createElement('div');
      sp.id = 'stops-playhead';
      sp.className = 'cam-playhead';
      stopsTrack.appendChild(sp);
    }
    if (ruler) {
      const tickCount = Math.min(10, Math.max(4, Math.floor(total / 5)));
      let html = '';
      for (let i = 0; i <= tickCount; i++) {
        const sec = (i / tickCount) * total;
        const pct = (i / tickCount) * 100;
        html += `<span class="cam-tick" style="left:${pct}%">${Math.round(sec)}s</span>`;
      }
      ruler.innerHTML = html;
    }

    renderTrackLayer(
      $('cam-blocks-track'),
      director.blocks,
      'camera',
      (b) => (CAMERA_PRESETS[b.preset] || CAMERA_PRESETS.follow_close).color,
      (b) => {
        const p = CAMERA_PRESETS[b.preset] || CAMERA_PRESETS.follow_close;
        const sp = Math.abs((b.speedMul || 1) - 1) > 0.05 ? ` · ${(b.speedMul || 1).toFixed(1)}x` : '';
        return `${p.label}${sp}`;
      }
    );
    renderTrackLayer(
      $('media-blocks-track'),
      director.mediaBlocks,
      'media',
      () => '#f97316',
      (b) => `🖼️ ${b.label || 'Image'}`
    );
    renderTrackLayer(
      $('text-blocks-track'),
      director.textBlocks,
      'text',
      () => '#22c55e',
      (b) => `📝 ${b.text || 'Text'}`
    );

    const camIns = $('cam-inspector');
    const medIns = $('media-inspector');
    const txtIns = $('text-inspector');
    camIns?.classList.add('hidden');
    medIns?.classList.add('hidden');
    txtIns?.classList.add('hidden');

    if (director.selectedLayer === 'camera' && (director.activeLayer === 'camera' || director.activeLayer === 'all')) {
      const sel = director.blocks.find((b) => b.id === director.selectedId);
      if (sel && camIns) {
        camIns.classList.remove('hidden');
        $('cam-ins-start').value = sel.start;
        $('cam-ins-dur').value = sel.duration;
        $('cam-ins-preset').value = sel.preset;
        $('cam-ins-zoom').value = sel.zoomOffset;
        $('cam-ins-zoom-val').textContent = `${sel.zoomOffset >= 0 ? '+' : ''}${sel.zoomOffset.toFixed(1)}`;
        $('cam-ins-pitch').value = sel.pitch;
        $('cam-ins-pitch-val').textContent = `${Math.round(sel.pitch)}°`;
        $('cam-ins-bearing').value = sel.bearingOffset;
        $('cam-ins-bearing-val').textContent = `${sel.bearingOffset >= 0 ? '+' : ''}${Math.round(sel.bearingOffset)}°`;
        $('cam-ins-speed').value = sel.speedMul || 1.0;
        $('cam-ins-speed-val').textContent = `${(sel.speedMul || 1.0).toFixed(1)}x`;
        $('cam-ins-trans').value = sel.transition;
      }
    } else if (director.selectedLayer === 'media' && (director.activeLayer === 'media' || director.activeLayer === 'all')) {
      const sel = director.mediaBlocks.find((b) => b.id === director.selectedId);
      if (sel && medIns) {
        medIns.classList.remove('hidden');
        $('med-ins-start').value = sel.start;
        $('med-ins-dur').value = sel.duration;
        $('med-ins-size').value = sel.sizePct;
        $('med-ins-size-val').textContent = `${sel.sizePct}%`;
        if ($('med-ins-crop')) $('med-ins-crop').value = sel.crop || 'auto';
      }
    } else if (director.selectedLayer === 'text' && (director.activeLayer === 'text' || director.activeLayer === 'all')) {
      const sel = director.textBlocks.find((b) => b.id === director.selectedId);
      if (sel && txtIns) {
        txtIns.classList.remove('hidden');
        $('txt-ins-start').value = sel.start;
        $('txt-ins-dur').value = sel.duration;
        $('txt-ins-content').value = sel.text;
        $('txt-ins-size').value = sel.fontSize;
        $('txt-ins-size-val').textContent = `${sel.fontSize}px`;
        $('txt-ins-color').value = sel.color;
        $('txt-ins-style').value = sel.bgStyle;
      }
    }

    updatePlayhead(getCurSec());
  }

  function setVisibleForExport(isExporting) {
    const panel = $('cam-timeline-panel');
    if (panel) panel.classList.toggle('hidden', isExporting);
  }

  function bindEvents() {
    $('btn-cam-collapse')?.addEventListener('click', () => {
      director.collapsed = !director.collapsed;
      renderUI();
      notifyLayout();
    });

    document.querySelectorAll('.tl-layer-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        director.activeLayer = btn.dataset.layer;
        director.collapsed = false;
        renderUI();
        notifyLayout();
      });
    });

    $('btn-toggle-cam-ai')?.addEventListener('click', () => {
      director.showAiBar = !director.showAiBar;
      director.collapsed = false;
      renderUI();
      notifyLayout();
    });

    $('opt-cam-director')?.addEventListener('change', (e) => {
      director.enabled = e.target.checked;
      if (director.enabled && director.blocks.length === 0) {
        applyPresetCinematicAuto();
        return;
      }
      if (director.enabled) {
        director.collapsed = false;
        if (director.activeLayer !== 'all') director.activeLayer = 'camera';
      }
      renderUI();
      notifyLayout();
      onSpeedChange();
      onChange();
    });

    $('btn-cam-add')?.addEventListener('click', addBlock);
    $('btn-cam-auto')?.addEventListener('click', applyPresetCinematicAuto);
    $('btn-cam-reels')?.addEventListener('click', applyPresetDynamicReels);
    $('btn-cam-ai')?.addEventListener('click', generateTimelineWithAI);

    // Close inspector buttons
    ['btn-cam-ins-close', 'btn-med-ins-close', 'btn-txt-ins-close'].forEach((id) => {
      $(id)?.addEventListener('click', () => {
        director.selectedId = null;
        director.selectedLayer = null;
        renderUI();
        notifyLayout();
      });
    });

    $('tl-add-image-file')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      addOrUpdateStopMedia({ stopId: null, label: f.name.slice(0, 16), startSec: getCurSec(), durationSec: 3.5, file: f });
      e.target.value = '';
      onToast('✓ Image जुड़ गई — Preview में ड्रैग करके पोज़ीशन सेट करें!');
    });
    $('btn-tl-add-text')?.addEventListener('click', () => addTextBlock('खास लोकेशन'));

    window.addEventListener('mousemove', (e) => {
      if (!dragOp) return;
      const total = Math.max(1, getTotalSec());
      const dxSec = ((e.clientX - dragOp.startX) / dragOp.trackW) * total;
      const blk = dragOp.blk;

      if (dragOp.mode === 'move') {
        blk.start = Number(clamp(dragOp.origStart + dxSec, 0, Math.max(0, total - blk.duration)).toFixed(1));
      } else if (dragOp.mode === 'resize-r') {
        blk.duration = Number(clamp(dragOp.origDur + dxSec, 0.6, Math.max(0.6, total - blk.start)).toFixed(1));
      } else if (dragOp.mode === 'resize-l') {
        const endSec = dragOp.origStart + dragOp.origDur;
        const newStart = clamp(dragOp.origStart + dxSec, 0, endSec - 0.6);
        blk.start = Number(newStart.toFixed(1));
        blk.duration = Number((endSec - newStart).toFixed(1));
      }
      renderUI();
      onChange();
    });

    window.addEventListener('mouseup', () => {
      if (dragOp) {
        const wasCam = dragOp.layer === 'camera';
        dragOp = null;
        if (wasCam) onSpeedChange();
      }
    });

    const scrubFromEvent = (e, container) => {
      const rect = container.getBoundingClientRect();
      const frac = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const sec = frac * getTotalSec();
      updatePlayhead(sec);
      onSeek(sec);
    };
    const ruler = $('cam-ruler');
    let scrubbing = false;
    ruler?.addEventListener('mousedown', (e) => { scrubbing = true; scrubFromEvent(e, ruler); });
    window.addEventListener('mousemove', (e) => { if (scrubbing && ruler) scrubFromEvent(e, ruler); });
    window.addEventListener('mouseup', () => { scrubbing = false; });

    ['cam-blocks-track', 'media-blocks-track', 'text-blocks-track'].forEach((id) => {
      const tr = $(id);
      tr?.addEventListener('click', (e) => {
        if (e.target === tr || e.target.classList.contains('cam-empty-hint')) scrubFromEvent(e, tr);
      });
    });

    const getCamSel = () => director.blocks.find((b) => b.id === director.selectedId);
    $('cam-ins-start')?.addEventListener('input', (e) => { const s = getCamSel(); if (!s) return; s.start = Number(Math.max(0, parseFloat(e.target.value) || 0).toFixed(1)); renderUI(); onSpeedChange(); onChange(); });
    $('cam-ins-dur')?.addEventListener('input', (e) => { const s = getCamSel(); if (!s) return; s.duration = Number(Math.max(0.8, parseFloat(e.target.value) || 1).toFixed(1)); renderUI(); onSpeedChange(); onChange(); });
    $('cam-ins-preset')?.addEventListener('change', (e) => {
      const s = getCamSel(); if (!s) return;
      const p = CAMERA_PRESETS[e.target.value] || CAMERA_PRESETS.follow_close;
      s.preset = e.target.value; s.zoomOffset = p.zoomOffset; s.pitch = p.pitch; s.bearingOffset = p.bearingOffset;
      renderUI(); onChange();
    });
    $('cam-ins-zoom')?.addEventListener('input', (e) => { const s = getCamSel(); if (!s) return; s.zoomOffset = Number(e.target.value); $('cam-ins-zoom-val').textContent = `${s.zoomOffset >= 0 ? '+' : ''}${s.zoomOffset.toFixed(1)}`; onChange(); });
    $('cam-ins-pitch')?.addEventListener('input', (e) => { const s = getCamSel(); if (!s) return; s.pitch = Number(e.target.value); $('cam-ins-pitch-val').textContent = `${Math.round(s.pitch)}°`; onChange(); });
    $('cam-ins-bearing')?.addEventListener('input', (e) => { const s = getCamSel(); if (!s) return; s.bearingOffset = Number(e.target.value); $('cam-ins-bearing-val').textContent = `${s.bearingOffset >= 0 ? '+' : ''}${Math.round(s.bearingOffset)}°`; onChange(); });
    $('cam-ins-speed')?.addEventListener('input', (e) => { const s = getCamSel(); if (!s) return; s.speedMul = Number(e.target.value); $('cam-ins-speed-val').textContent = `${s.speedMul.toFixed(1)}x`; renderUI(); onSpeedChange(); onChange(); });
    $('cam-ins-trans')?.addEventListener('change', (e) => { const s = getCamSel(); if (!s) return; s.transition = e.target.value; onChange(); });
    $('btn-cam-del')?.addEventListener('click', () => {
      const idx = director.blocks.findIndex((b) => b.id === director.selectedId);
      if (idx >= 0) { director.blocks.splice(idx, 1); director.selectedId = null; director.selectedLayer = null; renderUI(); notifyLayout(); onSpeedChange(); onChange(); }
    });

    const getMedSel = () => director.mediaBlocks.find((b) => b.id === director.selectedId);
    $('med-ins-start')?.addEventListener('input', (e) => { const s = getMedSel(); if (!s) return; s.start = Number(Math.max(0, parseFloat(e.target.value) || 0).toFixed(1)); renderUI(); onChange(); });
    $('med-ins-dur')?.addEventListener('input', (e) => { const s = getMedSel(); if (!s) return; s.duration = Number(Math.max(0.5, parseFloat(e.target.value) || 1).toFixed(1)); renderUI(); onChange(); });
    $('med-ins-size')?.addEventListener('input', (e) => { const s = getMedSel(); if (!s) return; s.sizePct = Number(e.target.value); $('med-ins-size-val').textContent = `${s.sizePct}%`; onChange(); });
    $('med-ins-crop')?.addEventListener('change', (e) => {
      const m = director.mediaBlocks.find((x) => x.id === director.selectedId);
      if (!m) return;
      m.crop = e.target.value || 'auto';
      onChange();
    });
    $('btn-med-center')?.addEventListener('click', () => { const s = getMedSel(); if (!s) return; s.xPct = 50; s.yPct = 32; onChange(); });
    $('btn-med-del')?.addEventListener('click', () => {
      const idx = director.mediaBlocks.findIndex((b) => b.id === director.selectedId);
      if (idx >= 0) {
        if (director.mediaBlocks[idx].url) { try { URL.revokeObjectURL(director.mediaBlocks[idx].url); } catch {} }
        director.mediaBlocks.splice(idx, 1);
        director.selectedId = null; director.selectedLayer = null;
        renderUI(); notifyLayout(); onChange();
      }
    });

    const getTxtSel = () => director.textBlocks.find((b) => b.id === director.selectedId);
    $('txt-ins-start')?.addEventListener('input', (e) => { const s = getTxtSel(); if (!s) return; s.start = Number(Math.max(0, parseFloat(e.target.value) || 0).toFixed(1)); renderUI(); onChange(); });
    $('txt-ins-dur')?.addEventListener('input', (e) => { const s = getTxtSel(); if (!s) return; s.duration = Number(Math.max(0.5, parseFloat(e.target.value) || 1).toFixed(1)); renderUI(); onChange(); });
    $('txt-ins-content')?.addEventListener('input', (e) => { const s = getTxtSel(); if (!s) return; s.text = e.target.value; renderUI(); onChange(); });
    $('txt-ins-size')?.addEventListener('input', (e) => { const s = getTxtSel(); if (!s) return; s.fontSize = Number(e.target.value); $('txt-ins-size-val').textContent = `${s.fontSize}px`; onChange(); });
    $('txt-ins-color')?.addEventListener('input', (e) => { const s = getTxtSel(); if (!s) return; s.color = e.target.value; onChange(); });
    $('txt-ins-style')?.addEventListener('change', (e) => { const s = getTxtSel(); if (!s) return; s.bgStyle = e.target.value; onChange(); });
    $('btn-txt-del')?.addEventListener('click', () => {
      const idx = director.textBlocks.findIndex((b) => b.id === director.selectedId);
      if (idx >= 0) { director.textBlocks.splice(idx, 1); director.selectedId = null; director.selectedLayer = null; renderUI(); notifyLayout(); onChange(); }
    });

    renderUI();
  }

  function getTransitionSecs() {
    if (!director.enabled) return [];
    return sorted(director.blocks).slice(1).map((b) => b.start);
  }

  return {
    state: director,
    evaluate,
    getSpeedMultiplierAt,
    getTransitionSecs,
    getActiveMediaAt,
    getActiveTextsAt,
    addOrUpdateStopMedia,
    removeStopMedia,
    addTextBlock,
    loadState,
    updatePlayhead,
    renderUI,
    setVisibleForExport,
    bindEvents
  };
}
