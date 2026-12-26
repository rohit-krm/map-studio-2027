// Modular, Non-Destructive Cinematic Camera & Speed Timeline Editor (NLE Drag + Resize + Gemini AI)
// Zero external dependencies; deterministic cubic ease-in-out + shortest-path bearing wrap.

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

export function createCameraDirector({ getTotalSec, getCurSec, getRouteMeta, getAiConfig, onSeek, onChange, onSpeedChange, onToast }) {
  const director = {
    enabled: false,
    collapsed: true,
    selectedId: null,
    blocks: []
  };

  const $ = (id) => document.getElementById(id);

  function sortedBlocks() {
    return director.blocks.slice().sort((a, b) => a.start - b.start);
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

  // Returns speed multiplier at any timeline second (used to shape speed profile cleanly)
  function getSpeedMultiplierAt(sec) {
    if (!director.enabled || !director.blocks.length) return 1.0;
    const list = sortedBlocks();
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (sec >= b.start && sec <= b.start + b.duration) {
        return clamp(b.speedMul || 1.0, 0.35, 2.5);
      }
    }
    return 1.0;
  }

  // Pure deterministic evaluation (identical in live preview & frame-by-frame MP4 export)
  function evaluate(sec, baseZoom, basePitch, baseBearing) {
    if (!director.enabled || director.blocks.length === 0) return null;
    const list = sortedBlocks();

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

  // 3.5s Auto-Director Cutaways: Shot 1 Low Chase -> Shot 2 Bird-Eye -> Shot 3 Side-Tracking
  function applyPresetAutoCutaway() {
    const total = Math.max(7, getTotalSec());
    const cycle = [
      { preset: 'low_hero',      zoomOffset:  1.1, pitch: 60, bearingOffset:  0, spd: 1.15 }, // Low-angle chase
      { preset: 'wide_overview', zoomOffset: -1.5, pitch: 22, bearingOffset:  0, spd: 1.00 }, // Bird-eye drone
      { preset: 'fly_ahead',     zoomOffset:  0.6, pitch: 52, bearingOffset: 58, spd: 0.92 }  // Side-tracking shot
    ];
    director.blocks = [];
    let t = 0, i = 0;
    const seg = 3.5;
    while (t < total - 0.5) {
      const dur = Number(Math.min(seg, total - t).toFixed(1));
      if (dur < 0.8) break;
      const c = cycle[i % cycle.length];
      const blk = makeBlock(c.preset, t, dur, 'smooth', c.spd);
      blk.zoomOffset = c.zoomOffset;
      blk.pitch = c.pitch;
      blk.bearingOffset = c.bearingOffset;
      director.blocks.push(blk);
      t = Number((t + dur).toFixed(1));
      i++;
    }
    director.enabled = true;
    director.collapsed = false;
    director.selectedId = director.blocks[0]?.id || null;
    renderUI();
    onSpeedChange();
    onChange();
    onToast('🎬 3.5s Auto-Director (Chase → Bird-Eye → Side Track) सेट हो गया!');
  }

  // Simplified, Spacious 4-Block Cinematic Auto (No Clutter!)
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
    director.selectedId = director.blocks[0]?.id || null;
    renderUI();
    onSpeedChange();
    onChange();
  }

  // Spacious 5-Block Dynamic Reels Preset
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
    director.selectedId = director.blocks[0]?.id || null;
    renderUI();
    onSpeedChange();
    onChange();
  }

  function addBlock() {
    const total = Math.max(6, getTotalSec());
    const list = sortedBlocks();
    let start = 0;
    if (list.length > 0) {
      const last = list[list.length - 1];
      start = Math.min(Math.max(0, total - 2.0), Number((last.start + last.duration).toFixed(1)));
    }
    const dur = Number(Math.min(5.0, Math.max(1.5, total - start)).toFixed(1));
    const keys = Object.keys(CAMERA_PRESETS);
    const blk = makeBlock(keys[list.length % keys.length], start, dur, 'smooth', 1.0);
    director.blocks.push(blk);
    director.selectedId = blk.id;
    director.enabled = true;
    director.collapsed = false;
    renderUI();
    onSpeedChange();
    onChange();
  }

  // ---- NEW: Gemini AI Camera & Speed Director ----
  async function generateTimelineWithAI() {
    const { apiKey, model } = getAiConfig();
    if (!apiKey) {
      onToast('Pehle Step 1 me apni Gemini API Key save karein!');
      return;
    }
    const promptInput = $('cam-ai-prompt');
    const userPrompt = (promptInput?.value || '').trim() ||
      'Start high overview, speed up on straight roads, slow down with close cinematic zoom on turns, gentle orbit near destination.';
    const total = Math.max(6, getTotalSec());
    const meta = getRouteMeta();
    const btn = $('btn-cam-ai');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ AI...'; }

    const sysPrompt = `You are a cinematic camera & pacing director for MapStudio PRO.
Total Video Duration: ${total.toFixed(1)} seconds
Route Distance: ${meta.totalKm.toFixed(1)} km (${meta.mode} mode)
Major Turns (in % of journey): ${meta.turnPcts.join(', ') || 'Few gentle curves'}
Stops (in % of journey): ${meta.stopPcts.join(', ') || 'None'}

Allowed preset keys: "wide_overview", "follow_close", "drone_orbit", "low_hero", "top_down", "fly_ahead".
User Instruction: "${userPrompt}"

Create 4 to 6 clean, non-overlapping sequential blocks covering 0 to ${total.toFixed(1)} seconds.
Return ONLY a valid JSON array (no markdown):
[
  { "preset": "wide_overview", "start": 0, "duration": 5.0, "zoomOffset": -1.4, "pitch": 36, "bearingOffset": 0, "speedMul": 1.2, "transition": "smooth" }
]
Rules:
- Keep camera angles smooth and slightly elevated (pitch 28-62, zoomOffset -1.8 to +1.4) unless user asks for top_down (pitch 0).
- speedMul between 0.45 (slow-mo cinematic) and 2.2 (fast-forward).
- transition must be "smooth" or "cut".`;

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
        const blk = makeBlock(
          key,
          Number(item.start) || 0,
          Number(item.duration) || 4,
          item.transition === 'cut' ? 'cut' : 'smooth',
          Number(item.speedMul) || 1.0
        );
        if (Number.isFinite(Number(item.zoomOffset))) blk.zoomOffset = clamp(Number(item.zoomOffset), -2.5, 2.5);
        if (Number.isFinite(Number(item.pitch))) blk.pitch = clamp(Number(item.pitch), 0, 75);
        if (Number.isFinite(Number(item.bearingOffset))) blk.bearingOffset = clamp(Number(item.bearingOffset), -180, 180);
        blk.id = `cam_ai_${Date.now()}_${idx}`;
        return blk;
      });
      director.enabled = true;
      director.collapsed = false;
      director.selectedId = director.blocks[0]?.id || null;
      renderUI();
      onSpeedChange();
      onChange();
      onToast(`✨ AI Director ne ${director.blocks.length} camera + speed blocks set kar diye!`);
    } catch (err) {
      onToast(`AI Camera Error: ${err.message}`);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '✨ AI Fit'; }
    }
  }

  function updatePlayhead(sec) {
    const ph = $('cam-playhead');
    if (!ph) return;
    const total = Math.max(1, getTotalSec());
    ph.style.left = `${clamp((sec / total) * 100, 0, 100)}%`;
  }

  // ---- NLE Drag-to-Move & Edge-Resize State ----
  let dragOp = null; // { mode: 'move'|'resize-l'|'resize-r', blk, startX, origStart, origDur, trackW }

  function renderUI() {
    const panel = $('cam-timeline-panel');
    if (!panel) return;
    const body = $('cam-timeline-body');
    const toggle = $('opt-cam-director');
    const arrow = $('cam-collapse-arrow');
    const ruler = $('cam-ruler');
    const track = $('cam-blocks-track');
    const inspector = $('cam-inspector');

    if (toggle) toggle.checked = director.enabled;
    if (body) body.classList.toggle('hidden', director.collapsed);
    if (arrow) arrow.textContent = director.collapsed ? '▴' : '▾';
    panel.classList.toggle('director-on', director.enabled);

    const total = Math.max(1, getTotalSec());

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

    if (track) {
      track.querySelectorAll('.cam-block').forEach((el) => el.remove());
      const list = sortedBlocks();
      const empty = track.querySelector('.cam-empty-hint');
      if (empty) empty.classList.toggle('hidden', list.length > 0);

      list.forEach((blk) => {
        const p = CAMERA_PRESETS[blk.preset] || CAMERA_PRESETS.follow_close;
        const leftPct = clamp((blk.start / total) * 100, 0, 100);
        const widthPct = clamp((blk.duration / total) * 100, 3.2, 100 - leftPct);

        const div = document.createElement('div');
        div.className = `cam-block${blk.id === director.selectedId ? ' selected' : ''}`;
        div.style.left = `${leftPct}%`;
        div.style.width = `${widthPct}%`;
        div.style.setProperty('--blk-color', p.color);
        div.title = `${p.label} • ${blk.start}s–${(blk.start + blk.duration).toFixed(1)}s • ${blk.speedMul || 1}x (Drag to move, drag edges to resize)`;

        const spdBadge = Math.abs((blk.speedMul || 1) - 1) > 0.05 ? ` · ${(blk.speedMul || 1).toFixed(1)}x` : '';
        div.innerHTML = `
          <span class="cam-handle cam-handle-l" title="Drag left edge to trim"></span>
          <span class="cam-blk-lbl">${p.label}${spdBadge}</span>
          <span class="cam-blk-time">${blk.duration}s</span>
          <span class="cam-handle cam-handle-r" title="Drag right edge to resize"></span>
        `;

        div.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          director.selectedId = blk.id;
          const rect = track.getBoundingClientRect();
          let mode = 'move';
          if (e.target.classList.contains('cam-handle-l')) mode = 'resize-l';
          else if (e.target.classList.contains('cam-handle-r')) mode = 'resize-r';
          dragOp = {
            mode,
            blk,
            startX: e.clientX,
            origStart: blk.start,
            origDur: blk.duration,
            trackW: Math.max(100, rect.width)
          };
          renderUI();
        });

        track.appendChild(div);
      });
    }

    const sel = director.blocks.find((b) => b.id === director.selectedId);
    if (inspector) {
      if (!sel) {
        inspector.classList.add('hidden');
      } else {
        inspector.classList.remove('hidden');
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
      setTimeout(() => window.dispatchEvent(new Event('resize')), 40);
    });

    $('opt-cam-director')?.addEventListener('change', (e) => {
      director.enabled = e.target.checked;
      if (director.enabled && director.blocks.length === 0) {
        applyPresetCinematicAuto();
        return;
      }
      if (director.enabled) director.collapsed = false;
      renderUI();
      onSpeedChange();
      onChange();
      setTimeout(() => window.dispatchEvent(new Event('resize')), 40);
    });

    $('btn-cam-add')?.addEventListener('click', addBlock);
    $('btn-cam-auto')?.addEventListener('click', applyPresetCinematicAuto);
    $('btn-cam-reels')?.addEventListener('click', applyPresetDynamicReels);
    $('btn-cam-cutaway')?.addEventListener('click', applyPresetAutoCutaway);
    $('btn-cam-ai')?.addEventListener('click', generateTimelineWithAI);

    // Global mousemove/mouseup for NLE block dragging & edge resizing
    window.addEventListener('mousemove', (e) => {
      if (!dragOp) return;
      const total = Math.max(1, getTotalSec());
      const dxSec = ((e.clientX - dragOp.startX) / dragOp.trackW) * total;
      const blk = dragOp.blk;

      if (dragOp.mode === 'move') {
        blk.start = Number(clamp(dragOp.origStart + dxSec, 0, Math.max(0, total - blk.duration)).toFixed(1));
      } else if (dragOp.mode === 'resize-r') {
        blk.duration = Number(clamp(dragOp.origDur + dxSec, 0.8, Math.max(0.8, total - blk.start)).toFixed(1));
      } else if (dragOp.mode === 'resize-l') {
        const endSec = dragOp.origStart + dragOp.origDur;
        const newStart = clamp(dragOp.origStart + dxSec, 0, endSec - 0.8);
        blk.start = Number(newStart.toFixed(1));
        blk.duration = Number((endSec - newStart).toFixed(1));
      }
      renderUI();
      onChange();
    });

    window.addEventListener('mouseup', () => {
      if (dragOp) {
        dragOp = null;
        onSpeedChange();
      }
    });

    // Ruler scrub
    const scrubFromEvent = (e, container) => {
      const rect = container.getBoundingClientRect();
      const frac = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const sec = frac * getTotalSec();
      updatePlayhead(sec);
      onSeek(sec);
    };
    const ruler = $('cam-ruler');
    const track = $('cam-blocks-track');
    let scrubbing = false;
    ruler?.addEventListener('mousedown', (e) => { scrubbing = true; scrubFromEvent(e, ruler); });
    window.addEventListener('mousemove', (e) => { if (scrubbing && ruler) scrubFromEvent(e, ruler); });
    window.addEventListener('mouseup', () => { scrubbing = false; });
    track?.addEventListener('click', (e) => {
      if (e.target === track || e.target.classList.contains('cam-empty-hint')) scrubFromEvent(e, track);
    });

    // Inspector inputs
    const getSel = () => director.blocks.find((b) => b.id === director.selectedId);

    $('cam-ins-start')?.addEventListener('input', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.start = Number(Math.max(0, parseFloat(e.target.value) || 0).toFixed(1));
      renderUI(); onSpeedChange(); onChange();
    });
    $('cam-ins-dur')?.addEventListener('input', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.duration = Number(Math.max(0.8, parseFloat(e.target.value) || 1).toFixed(1));
      renderUI(); onSpeedChange(); onChange();
    });
    $('cam-ins-preset')?.addEventListener('change', (e) => {
      const sel = getSel(); if (!sel) return;
      const key = e.target.value;
      const p = CAMERA_PRESETS[key] || CAMERA_PRESETS.follow_close;
      sel.preset = key;
      sel.zoomOffset = p.zoomOffset;
      sel.pitch = p.pitch;
      sel.bearingOffset = p.bearingOffset;
      renderUI(); onChange();
    });
    $('cam-ins-zoom')?.addEventListener('input', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.zoomOffset = Number(e.target.value);
      $('cam-ins-zoom-val').textContent = `${sel.zoomOffset >= 0 ? '+' : ''}${sel.zoomOffset.toFixed(1)}`;
      onChange();
    });
    $('cam-ins-pitch')?.addEventListener('input', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.pitch = Number(e.target.value);
      $('cam-ins-pitch-val').textContent = `${Math.round(sel.pitch)}°`;
      onChange();
    });
    $('cam-ins-bearing')?.addEventListener('input', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.bearingOffset = Number(e.target.value);
      $('cam-ins-bearing-val').textContent = `${sel.bearingOffset >= 0 ? '+' : ''}${Math.round(sel.bearingOffset)}°`;
      onChange();
    });
    $('cam-ins-speed')?.addEventListener('input', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.speedMul = Number(e.target.value);
      $('cam-ins-speed-val').textContent = `${sel.speedMul.toFixed(1)}x`;
      renderUI(); onSpeedChange(); onChange();
    });
    $('cam-ins-trans')?.addEventListener('change', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.transition = e.target.value;
      onChange();
    });
    $('btn-cam-del')?.addEventListener('click', () => {
      const idx = director.blocks.findIndex((b) => b.id === director.selectedId);
      if (idx >= 0) {
        director.blocks.splice(idx, 1);
        director.selectedId = director.blocks[Math.max(0, idx - 1)]?.id || null;
        renderUI(); onSpeedChange(); onChange();
      }
    });

    renderUI();
  }

  function getTransitionSecs() {
    if (!director.enabled) return [];
    const list = sortedBlocks();
    return list.slice(1).map((b) => b.start);
  }

  return {
    state: director,
    evaluate,
    getSpeedMultiplierAt,
    getTransitionSecs,
    updatePlayhead,
    renderUI,
    setVisibleForExport,
    bindEvents
  };
}
