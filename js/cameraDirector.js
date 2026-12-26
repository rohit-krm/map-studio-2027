// Modular, Non-Destructive Cinematic Camera Timeline Editor for MapStudio PRO AI
// Zero external dependencies; deterministic cubic ease-in-out + shortest-path bearing wrap.

export const CAMERA_PRESETS = {
  follow_close:  { label: 'Follow Close',  zoomOffset:  1.2, pitch: 58, bearingOffset:  0, orbitSpeed:  0, color: '#00e5ff' },
  wide_overview: { label: 'Wide Overview', zoomOffset: -1.4, pitch: 35, bearingOffset:  0, orbitSpeed:  0, color: '#a855f7' },
  drone_orbit:   { label: 'Drone Orbit',   zoomOffset: -0.6, pitch: 52, bearingOffset:  0, orbitSpeed: 28, color: '#facc15' },
  low_hero:      { label: 'Low Hero',      zoomOffset:  1.8, pitch: 72, bearingOffset:  0, orbitSpeed:  0, color: '#f97316' },
  top_down:      { label: 'Top-Down',      zoomOffset: -0.8, pitch:  0, bearingOffset:  0, orbitSpeed:  0, color: '#22c55e' },
  fly_ahead:     { label: 'Fly-Ahead',     zoomOffset:  0.8, pitch: 60, bearingOffset: 24, orbitSpeed:  0, color: '#ec4899' }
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

export function createCameraDirector({ getTotalSec, getCurSec, onSeek, onChange }) {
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

  function makeBlock(presetKey, start, duration, transition = 'smooth') {
    const p = CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.follow_close;
    return {
      id: `cam_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      preset: presetKey,
      start: Number(Math.max(0, start).toFixed(1)),
      duration: Number(Math.max(0.5, duration).toFixed(1)),
      zoomOffset: p.zoomOffset,
      pitch: p.pitch,
      bearingOffset: p.bearingOffset,
      transition
    };
  }

  function computeBlockPose(blk, sec, baseZoom, baseBearing) {
    const p = CAMERA_PRESETS[blk.preset] || CAMERA_PRESETS.follow_close;
    const localSec = Math.max(0, sec - blk.start);
    const orbitAdd = (p.orbitSpeed || 0) * localSec;
    return {
      zoom: clamp(baseZoom + blk.zoomOffset, 9.5, 18.2),
      pitch: clamp(blk.pitch, 0, 75),
      bearing: wrapDeg(baseBearing + blk.bearingOffset + orbitAdd)
    };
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

    // If sec is inside a gap or after last block, gracefully hold nearest preceding block (or base before first)
    if (activeIdx === -1) {
      let prevIdx = -1;
      for (let i = 0; i < list.length; i++) {
        if (list[i].start <= sec) prevIdx = i;
      }
      if (prevIdx === -1) return null;
      const prevBlk = list[prevIdx];
      return computeBlockPose(prevBlk, prevBlk.start + prevBlk.duration, baseZoom, baseBearing);
    }

    const blk = list[activeIdx];
    const targetPose = computeBlockPose(blk, sec, baseZoom, baseBearing);

    if (blk.transition === 'cut') {
      return targetPose;
    }

    // Smooth cubic ease-in-out transition from previous block (or base camera for block 0)
    const transDur = Math.min(1.15, Math.max(0.25, blk.duration * 0.35));
    const localSec = sec - blk.start;
    if (localSec >= transDur) return targetPose;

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
      bearing: lerpAngleShortest(fromPose.bearing, targetPose.bearing, ease)
    };
  }

  function applyPresetCinematicAuto() {
    const total = Math.max(8, getTotalSec());
    const seq = ['wide_overview', 'follow_close', 'drone_orbit', 'low_hero', 'fly_ahead', 'wide_overview'];
    const segDur = Number(clamp(total / 5.5, 3.8, 5.2).toFixed(1));
    director.blocks = [];
    let t = 0, i = 0;
    while (t < total - 0.4) {
      const dur = Number(Math.min(segDur, total - t).toFixed(1));
      if (dur < 0.6) break;
      director.blocks.push(makeBlock(seq[i % seq.length], t, dur, 'smooth'));
      t = Number((t + dur).toFixed(1));
      i++;
    }
    director.enabled = true;
    director.collapsed = false;
    director.selectedId = director.blocks[0]?.id || null;
    renderUI();
    onChange();
  }

  function applyPresetDynamicReels() {
    const total = Math.max(6, getTotalSec());
    const seq = ['low_hero', 'wide_overview', 'follow_close', 'top_down', 'fly_ahead', 'drone_orbit'];
    const segDur = 2.8;
    director.blocks = [];
    let t = 0, i = 0;
    while (t < total - 0.4) {
      const dur = Number(Math.min(segDur, total - t).toFixed(1));
      if (dur < 0.5) break;
      const trans = (i % 3 === 2) ? 'cut' : 'smooth';
      director.blocks.push(makeBlock(seq[i % seq.length], t, dur, trans));
      t = Number((t + dur).toFixed(1));
      i++;
    }
    director.enabled = true;
    director.collapsed = false;
    director.selectedId = director.blocks[0]?.id || null;
    renderUI();
    onChange();
  }

  function addBlock() {
    const total = Math.max(6, getTotalSec());
    const list = sortedBlocks();
    let start = 0;
    if (list.length > 0) {
      const last = list[list.length - 1];
      start = Math.min(Math.max(0, total - 1.5), Number((last.start + last.duration).toFixed(1)));
    }
    const dur = Number(Math.min(4.0, Math.max(1.0, total - start)).toFixed(1));
    const keys = Object.keys(CAMERA_PRESETS);
    const nextKey = keys[list.length % keys.length];
    const blk = makeBlock(nextKey, start, dur, 'smooth');
    director.blocks.push(blk);
    director.selectedId = blk.id;
    director.enabled = true;
    director.collapsed = false;
    renderUI();
    onChange();
  }

  function updatePlayhead(sec) {
    const ph = $('cam-playhead');
    if (!ph) return;
    const total = Math.max(1, getTotalSec());
    const pct = clamp((sec / total) * 100, 0, 100);
    ph.style.left = `${pct}%`;
  }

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

    // 1. Time Ruler ticks
    if (ruler) {
      const tickCount = Math.min(10, Math.max(4, Math.floor(total / 4)));
      let html = '';
      for (let i = 0; i <= tickCount; i++) {
        const sec = (i / tickCount) * total;
        const pct = (i / tickCount) * 100;
        html += `<span class="cam-tick" style="left:${pct}%">${Math.round(sec)}s</span>`;
      }
      ruler.innerHTML = html;
    }

    // 2. Proportional Camera Blocks
    if (track) {
      // Remove old blocks while keeping playhead
      track.querySelectorAll('.cam-block').forEach((el) => el.remove());
      const list = sortedBlocks();
      if (list.length === 0) {
        const empty = track.querySelector('.cam-empty-hint');
        if (empty) empty.classList.remove('hidden');
      } else {
        const empty = track.querySelector('.cam-empty-hint');
        if (empty) empty.classList.add('hidden');
        list.forEach((blk) => {
          const p = CAMERA_PRESETS[blk.preset] || CAMERA_PRESETS.follow_close;
          const leftPct = clamp((blk.start / total) * 100, 0, 100);
          const widthPct = clamp((blk.duration / total) * 100, 2.5, 100 - leftPct);
          const div = document.createElement('button');
          div.type = 'button';
          div.className = `cam-block${blk.id === director.selectedId ? ' selected' : ''}`;
          div.style.left = `${leftPct}%`;
          div.style.width = `${widthPct}%`;
          div.style.setProperty('--blk-color', p.color);
          div.title = `${p.label} (${blk.start}s–${(blk.start + blk.duration).toFixed(1)}s)`;
          div.innerHTML = `<span class="cam-blk-lbl">${p.label}</span><span class="cam-blk-time">${blk.duration}s</span>`;
          div.addEventListener('click', (e) => {
            e.stopPropagation();
            director.selectedId = blk.id;
            renderUI();
          });
          track.appendChild(div);
        });
      }
    }

    // 3. Slim Inspector for Selected Block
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
      onChange();
      setTimeout(() => window.dispatchEvent(new Event('resize')), 40);
    });

    $('btn-cam-add')?.addEventListener('click', addBlock);
    $('btn-cam-auto')?.addEventListener('click', applyPresetCinematicAuto);
    $('btn-cam-reels')?.addEventListener('click', applyPresetDynamicReels);

    // Click on ruler or empty track to scrub playhead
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
      if (e.target === track || e.target.classList.contains('cam-empty-hint')) {
        scrubFromEvent(e, track);
      }
    });

    // Inspector inputs
    const getSel = () => director.blocks.find((b) => b.id === director.selectedId);

    $('cam-ins-start')?.addEventListener('input', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.start = Number(Math.max(0, parseFloat(e.target.value) || 0).toFixed(1));
      renderUI(); onChange();
    });
    $('cam-ins-dur')?.addEventListener('input', (e) => {
      const sel = getSel(); if (!sel) return;
      sel.duration = Number(Math.max(0.5, parseFloat(e.target.value) || 1).toFixed(1));
      renderUI(); onChange();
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
        renderUI(); onChange();
      }
    });

    renderUI();
  }

  return {
    state: director,
    evaluate,
    updatePlayhead,
    renderUI,
    setVisibleForExport,
    bindEvents
  };
}
