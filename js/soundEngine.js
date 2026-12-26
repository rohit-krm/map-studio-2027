// Pure Web Audio Speed-Adaptive Vehicle Sound + Event SFX Engine
// Supports Live Preview AND Offline Rendering for MP4 Export (zero external MP3 files needed).

export function createSoundEngine() {
  let ctx = null;
  let masterGain = null;
  let noiseBuf = null;
  let running = false;

  // Persistent engine nodes for live playback
  let osc1 = null;
  let osc2 = null;
  let engGain = null;
  let engFilter = null;
  let windSrc = null;
  let windGain = null;
  let windFilter = null;

  let curProfile = 'car';
  let volume = 0.72;
  let enabled = true;
  let lastStepPhase = 0; // For discrete beats (horse hooves, train rail clacks)
  let lastHornSec = -10;

  function makeNoiseBuffer(audioCtx) {
    const len = audioCtx.sampleRate * 2;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function ensureLiveCtx() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    masterGain = ctx.createGain();
    masterGain.gain.value = enabled ? volume : 0;
    masterGain.connect(ctx.destination);
    noiseBuf = makeNoiseBuffer(ctx);
    return ctx;
  }

  function startEngine(profile) {
    if (!enabled || profile === 'off') { stopEngine(); return; }
    const ac = ensureLiveCtx();
    if (!ac) return;
    curProfile = profile;
    if (running) return;

    engFilter = ac.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 340;

    engGain = ac.createGain();
    engGain.gain.value = 0.0001;

    osc1 = ac.createOscillator();
    osc2 = ac.createOscillator();
    osc1.type = profile === 'bike' ? 'sawtooth' : (profile === 'flight' ? 'sine' : 'sawtooth');
    osc2.type = profile === 'train' ? 'triangle' : 'triangle';
    osc1.frequency.value = 65;
    osc2.frequency.value = 130;

    osc1.connect(engFilter);
    osc2.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(masterGain);

    // Filtered noise bed (wind / jet roar / train rumble)
    windSrc = ac.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windFilter = ac.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 1.2;
    windGain = ac.createGain();
    windGain.gain.value = 0.0001;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);

    osc1.start();
    osc2.start();
    windSrc.start();
    running = true;
    lastStepPhase = 0;
  }

  function stopEngine() {
    if (!running) return;
    try { osc1?.stop(); osc2?.stop(); windSrc?.stop(); } catch {}
    try { osc1?.disconnect(); osc2?.disconnect(); windSrc?.disconnect(); engGain?.disconnect(); windGain?.disconnect(); } catch {}
    osc1 = osc2 = windSrc = engGain = windGain = engFilter = windFilter = null;
    running = false;
  }

  function triggerHoofBeat(ac, dest, when, strength = 1.0) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    const f = ac.createBiquadFilter();
    o.type = 'triangle';
    o.frequency.setValueAtTime(145 + Math.random() * 25, when);
    o.frequency.exponentialRampToValueAtTime(52, when + 0.065);
    f.type = 'bandpass'; f.frequency.value = 260;
    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(0.32 * strength, when + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.085);
    o.connect(f); f.connect(g); g.connect(dest);
    o.start(when); o.stop(when + 0.095);
  }

  function triggerTrainClack(ac, dest, buf, when, strength = 1.0) {
    // Classic "dak-dak" dual rail joint thump
    [0, 0.11].forEach((off, idx) => {
      const t = when + off;
      const src = ac.createBufferSource();
      src.buffer = buf;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = idx === 0 ? 190 : 250;
      f.Q.value = 2.4;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.28 * strength, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      src.connect(f); f.connect(g); g.connect(dest);
      src.start(t); src.stop(t + 0.11);
    });
  }

  function triggerTrainHorn(ac, dest, when) {
    // Dual-tone Indian Express horn (311Hz + 392Hz)
    [311, 392].forEach((freq) => {
      const o = ac.createOscillator();
      const f = ac.createBiquadFilter();
      const g = ac.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, when);
      f.type = 'lowpass'; f.frequency.value = 900;
      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(0.11, when + 0.08);
      g.gain.setValueAtTime(0.11, when + 0.48);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.72);
      o.connect(f); f.connect(g); g.connect(dest);
      o.start(when); o.stop(when + 0.75);
    });
  }

  function triggerWhooshAt(ac, dest, buf, when) {
    const src = ac.createBufferSource();
    src.buffer = buf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.8;
    f.frequency.setValueAtTime(220, when);
    f.frequency.exponentialRampToValueAtTime(1450, when + 0.14);
    f.frequency.exponentialRampToValueAtTime(280, when + 0.34);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(0.22, when + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.36);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(when); src.stop(when + 0.38);
  }

  function triggerPopDingAt(ac, dest, when) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(660, when);
    o.frequency.exponentialRampToValueAtTime(1180, when + 0.06);
    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(0.24, when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.24);
    o.connect(g); g.connect(dest);
    o.start(when); o.stop(when + 0.26);
  }

  function triggerTurboAt(ac, dest, buf, when) {
    const o = ac.createOscillator();
    const og = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(420, when);
    o.frequency.exponentialRampToValueAtTime(1350, when + 0.38);
    og.gain.setValueAtTime(0.001, when);
    og.gain.linearRampToValueAtTime(0.11, when + 0.12);
    og.gain.exponentialRampToValueAtTime(0.001, when + 0.48);
    o.connect(og); og.connect(dest);
    o.start(when); o.stop(when + 0.50);

    triggerWhooshAt(ac, dest, buf, when + 0.04);
  }

  function updateLive(profile, spdFactor, sec, dt, isStopped) {
    if (!enabled || profile === 'off') { stopEngine(); return; }
    if (!running || curProfile !== profile) {
      stopEngine();
      startEngine(profile);
    }
    if (!running || !ctx) return;

    const now = ctx.currentTime;
    const spd = isStopped ? 0 : Math.max(0, Math.min(2.6, spdFactor));

    if (profile === 'car') {
      // Gear-shift Sawtooth + Sub-Harmonic
      const gearMod = (spd * 1.35) % 0.65;
      const baseHz = 48 + spd * 54 + gearMod * 36;
      osc1.type = 'sawtooth';
      osc1.frequency.setTargetAtTime(baseHz, now, 0.04);
      osc2.frequency.setTargetAtTime(baseHz * 2.01, now, 0.04);
      engFilter.frequency.setTargetAtTime(180 + spd * 380, now, 0.05);
      engGain.gain.setTargetAtTime(isStopped ? 0.025 : Math.min(0.22, 0.06 + spd * 0.09), now, 0.06);
      windFilter.frequency.setTargetAtTime(300 + spd * 420, now, 0.06);
      windGain.gain.setTargetAtTime(isStopped ? 0.001 : Math.min(0.11, spd * 0.05), now, 0.06);
    } else if (profile === 'bike') {
      const baseHz = 72 + spd * 118;
      osc1.type = 'sawtooth';
      osc1.frequency.setTargetAtTime(baseHz, now, 0.03);
      osc2.frequency.setTargetAtTime(baseHz * 1.5, now, 0.03);
      engFilter.frequency.setTargetAtTime(280 + spd * 780, now, 0.04);
      engGain.gain.setTargetAtTime(isStopped ? 0.02 : Math.min(0.20, 0.05 + spd * 0.08), now, 0.05);
      windGain.gain.setTargetAtTime(isStopped ? 0.001 : Math.min(0.12, spd * 0.06), now, 0.05);
    } else if (profile === 'horse') {
      // Quiet ambient + rhythmic hoof-beats synced to speed!
      engGain.gain.setTargetAtTime(0.0001, now, 0.04);
      windGain.gain.setTargetAtTime(isStopped ? 0.001 : 0.025 * Math.min(1.5, spd), now, 0.05);
      if (!isStopped && spd > 0.06) {
        const prev = Math.floor(lastStepPhase);
        lastStepPhase += dt * (2.6 + spd * 4.4);
        if (Math.floor(lastStepPhase) > prev) {
          triggerHoofBeat(ctx, masterGain, now + 0.005, Math.min(1.2, 0.55 + spd * 0.45));
        }
      }
    } else if (profile === 'train') {
      // Deep diesel/electric hum + speed-synced rail clacks + occasional horn
      const baseHz = 42 + spd * 24;
      osc1.type = 'triangle';
      osc1.frequency.setTargetAtTime(baseHz, now, 0.06);
      osc2.frequency.setTargetAtTime(baseHz * 1.5, now, 0.06);
      engFilter.frequency.setTargetAtTime(160 + spd * 220, now, 0.06);
      engGain.gain.setTargetAtTime(isStopped ? 0.03 : Math.min(0.18, 0.06 + spd * 0.07), now, 0.06);
      windFilter.frequency.setTargetAtTime(180 + spd * 280, now, 0.06);
      windGain.gain.setTargetAtTime(isStopped ? 0.005 : Math.min(0.15, 0.04 + spd * 0.06), now, 0.06);
      if (!isStopped && spd > 0.08) {
        const prev = Math.floor(lastStepPhase);
        lastStepPhase += dt * (1.1 + spd * 2.2);
        if (Math.floor(lastStepPhase) > prev) {
          triggerTrainClack(ctx, masterGain, noiseBuf, now + 0.005, Math.min(1.1, 0.5 + spd * 0.4));
        }
        if (sec > 1.2 && sec - lastHornSec > 16) {
          lastHornSec = sec;
          triggerTrainHorn(ctx, masterGain, now + 0.02);
        }
      }
    } else if (profile === 'flight') {
      // Smooth turbine whine + jet airflow
      const baseHz = 190 + spd * 180;
      osc1.type = 'sine';
      osc1.frequency.setTargetAtTime(baseHz, now, 0.08);
      osc2.frequency.setTargetAtTime(baseHz * 2.02, now, 0.08);
      engFilter.frequency.setTargetAtTime(520 + spd * 650, now, 0.08);
      engGain.gain.setTargetAtTime(isStopped ? 0.015 : Math.min(0.13, 0.04 + spd * 0.05), now, 0.08);
      windFilter.frequency.setTargetAtTime(480 + spd * 750, now, 0.08);
      windGain.gain.setTargetAtTime(isStopped ? 0.01 : Math.min(0.24, 0.07 + spd * 0.11), now, 0.08);
    }
  }

  function playWhoosh() {
    if (!enabled) return;
    const ac = ensureLiveCtx(); if (!ac) return;
    triggerWhooshAt(ac, masterGain, noiseBuf, ac.currentTime + 0.005);
  }
  function playPop() {
    if (!enabled) return;
    const ac = ensureLiveCtx(); if (!ac) return;
    triggerPopDingAt(ac, masterGain, ac.currentTime + 0.005);
  }
  function playTurbo() {
    if (!enabled) return;
    const ac = ensureLiveCtx(); if (!ac) return;
    triggerTurboAt(ac, masterGain, noiseBuf, ac.currentTime + 0.005);
  }

  function setEnabled(val) {
    enabled = Boolean(val);
    if (masterGain && ctx) masterGain.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.03);
    if (!enabled) stopEngine();
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0.72));
    if (masterGain && ctx && enabled) masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.03);
  }

  // ---- Offline Audio Renderer for Direct MP4 Export (Exact Frame-Synced Audio!) ----
  async function renderOfflineAudio({ startSec, lenSec, profile, getSpeedAtSec, events = [] }) {
    if (!enabled || profile === 'off' || lenSec <= 0) return null;
    const sampleRate = 48000;
    const totalSamples = Math.ceil(lenSec * sampleRate);
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return null;

    const off = new OAC(2, totalSamples, sampleRate);
    const outGain = off.createGain();
    outGain.gain.value = volume;
    outGain.connect(off.destination);
    const buf = makeNoiseBuffer(off);

    // 1. Continuous Vehicle Engine & Wind Curve (sampled every 0.1s)
    const o1 = off.createOscillator();
    const o2 = off.createOscillator();
    const ef = off.createBiquadFilter(); ef.type = 'lowpass';
    const eg = off.createGain();
    o1.type = profile === 'flight' ? 'sine' : (profile === 'train' ? 'triangle' : 'sawtooth');
    o2.type = 'triangle';
    o1.connect(ef); o2.connect(ef); ef.connect(eg); eg.connect(outGain);

    const wn = off.createBufferSource(); wn.buffer = buf; wn.loop = true;
    const wf = off.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 1.2;
    const wg = off.createGain();
    wn.connect(wf); wf.connect(wg); wg.connect(outGain);

    const step = 0.1;
    let beatPhase = 0;
    let lastHorn = -10;

    for (let t = 0; t <= lenSec; t += step) {
      const absSec = startSec + t;
      const { spd, isStopped } = getSpeedAtSec(absSec);
      const s = isStopped ? 0 : Math.max(0, Math.min(2.6, spd));

      if (profile === 'car') {
        const gearMod = (s * 1.35) % 0.65;
        const hz = 48 + s * 54 + gearMod * 36;
        o1.frequency.setValueAtTime(hz, t);
        o2.frequency.setValueAtTime(hz * 2.01, t);
        ef.frequency.setValueAtTime(180 + s * 380, t);
        eg.gain.setValueAtTime(isStopped ? 0.02 : Math.min(0.22, 0.06 + s * 0.09), t);
        wf.frequency.setValueAtTime(300 + s * 420, t);
        wg.gain.setValueAtTime(isStopped ? 0.001 : Math.min(0.11, s * 0.05), t);
      } else if (profile === 'bike') {
        const hz = 72 + s * 118;
        o1.frequency.setValueAtTime(hz, t);
        o2.frequency.setValueAtTime(hz * 1.5, t);
        ef.frequency.setValueAtTime(280 + s * 780, t);
        eg.gain.setValueAtTime(isStopped ? 0.018 : Math.min(0.20, 0.05 + s * 0.08), t);
        wf.frequency.setValueAtTime(360 + s * 550, t);
        wg.gain.setValueAtTime(isStopped ? 0.001 : Math.min(0.12, s * 0.06), t);
      } else if (profile === 'horse') {
        eg.gain.setValueAtTime(0.0001, t);
        wf.frequency.setValueAtTime(420, t);
        wg.gain.setValueAtTime(isStopped ? 0.001 : 0.025 * Math.min(1.5, s), t);
        if (!isStopped && s > 0.06) {
          const prev = Math.floor(beatPhase);
          beatPhase += step * (2.6 + s * 4.4);
          if (Math.floor(beatPhase) > prev) triggerHoofBeat(off, outGain, t, Math.min(1.2, 0.55 + s * 0.45));
        }
      } else if (profile === 'train') {
        const hz = 42 + s * 24;
        o1.frequency.setValueAtTime(hz, t);
        o2.frequency.setValueAtTime(hz * 1.5, t);
        ef.frequency.setValueAtTime(160 + s * 220, t);
        eg.gain.setValueAtTime(isStopped ? 0.025 : Math.min(0.18, 0.06 + s * 0.07), t);
        wf.frequency.setValueAtTime(180 + s * 280, t);
        wg.gain.setValueAtTime(isStopped ? 0.004 : Math.min(0.15, 0.04 + s * 0.06), t);
        if (!isStopped && s > 0.08) {
          const prev = Math.floor(beatPhase);
          beatPhase += step * (1.1 + s * 2.2);
          if (Math.floor(beatPhase) > prev) triggerTrainClack(off, outGain, buf, t, Math.min(1.1, 0.5 + s * 0.4));
          if (t > 1.0 && t - lastHorn > 16) {
            lastHorn = t;
            triggerTrainHorn(off, outGain, t);
          }
        }
      } else if (profile === 'flight') {
        const hz = 190 + s * 180;
        o1.frequency.setValueAtTime(hz, t);
        o2.frequency.setValueAtTime(hz * 2.02, t);
        ef.frequency.setValueAtTime(520 + s * 650, t);
        eg.gain.setValueAtTime(isStopped ? 0.015 : Math.min(0.13, 0.04 + s * 0.05), t);
        wf.frequency.setValueAtTime(480 + s * 750, t);
        wg.gain.setValueAtTime(isStopped ? 0.01 : Math.min(0.24, 0.07 + s * 0.11), t);
      }
    }

    o1.start(0); o2.start(0); wn.start(0);
    o1.stop(lenSec); o2.stop(lenSec); wn.stop(lenSec);

    // 2. Schedule Event-Based SFX (Camera Whoosh, Stop Pop, Turbo Surge)
    events.forEach((ev) => {
      const t = ev.sec - startSec;
      if (t < 0 || t >= lenSec - 0.05) return;
      if (ev.type === 'whoosh') triggerWhooshAt(off, outGain, buf, t);
      else if (ev.type === 'pop') triggerPopDingAt(off, outGain, t);
      else if (ev.type === 'turbo') triggerTurboAt(off, outGain, buf, t);
    });

    return await off.startRendering();
  }

  return {
    updateLive,
    stopEngine,
    playWhoosh,
    playPop,
    playTurbo,
    setEnabled,
    setVolume,
    renderOfflineAudio
  };
}
