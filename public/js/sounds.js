// Ambient sounds generated with the Web Audio API (no audio files) + the timer chime.
import { $, h, setRangeFill } from './dom.js';
import { state, save } from './store.js';

let ctx = null;
export function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

const buffers = {};
function noiseBuffer(kind) {
  if (buffers[kind]) return buffers[kind];
  const c = audioCtx(), len = c.sampleRate * 4;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'pink') { // Paul Kellet's pink noise
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } // brown
    }
  }
  return (buffers[kind] = buf);
}
function noiseSource(kind) {
  const s = audioCtx().createBufferSource();
  s.buffer = noiseBuffer(kind); s.loop = true;
  s.loopStart = Math.random(); // decorrelate layers
  return s;
}
function lfo(target, rate, depth) {
  const c = audioCtx(), o = c.createOscillator(), g = c.createGain();
  o.frequency.value = rate; g.gain.value = depth; o.connect(g); g.connect(target); o.start();
  return o;
}

/* Each generator builds a graph into `out` and returns a stop() function. */
const GENERATORS = {
  rain(out) {
    const c = audioCtx();
    const hiss = noiseSource('pink'), hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), g1 = c.createGain();
    hp.type = 'highpass'; hp.frequency.value = 600; lp.type = 'lowpass'; lp.frequency.value = 9000; g1.gain.value = 0.9;
    hiss.connect(hp); hp.connect(lp); lp.connect(g1); g1.connect(out);
    const rumble = noiseSource('brown'), lp2 = c.createBiquadFilter(), g2 = c.createGain();
    lp2.type = 'lowpass'; lp2.frequency.value = 350; g2.gain.value = 0.5;
    rumble.connect(lp2); lp2.connect(g2); g2.connect(out);
    const drops = noiseSource('white'), bp = c.createBiquadFilter(), g3 = c.createGain();
    bp.type = 'bandpass'; bp.frequency.value = 2800; bp.Q.value = 0.8; g3.gain.value = 0.12;
    drops.connect(bp); bp.connect(g3); g3.connect(out);
    const l = lfo(g1.gain, 0.13, 0.18), l2 = lfo(g3.gain, 7.3, 0.06);
    [hiss, rumble, drops].forEach((s) => s.start());
    return () => [hiss, rumble, drops, l, l2].forEach((n) => { try { n.stop(); } catch {} });
  },
  cafe(out) {
    const c = audioCtx();
    const murmur = noiseSource('brown'), bp = c.createBiquadFilter(), lp = c.createBiquadFilter(), g = c.createGain();
    bp.type = 'bandpass'; bp.frequency.value = 450; bp.Q.value = 0.6; lp.type = 'lowpass'; lp.frequency.value = 1400; g.gain.value = 0.8;
    murmur.connect(bp); bp.connect(lp); lp.connect(g); g.connect(out);
    const chatter = noiseSource('pink'), bp2 = c.createBiquadFilter(), g2 = c.createGain();
    bp2.type = 'bandpass'; bp2.frequency.value = 900; bp2.Q.value = 2.2; g2.gain.value = 0.18;
    chatter.connect(bp2); bp2.connect(g2); g2.connect(out);
    const l1 = lfo(bp2.frequency, 0.7, 250), l2 = lfo(g2.gain, 1.9, 0.1), l3 = lfo(g.gain, 0.08, 0.15);
    [murmur, chatter].forEach((s) => s.start());
    let alive = true, t = 0;
    const clink = () => { // occasional cups and spoons
      if (!alive) return;
      const o = c.createOscillator(), e = c.createGain(), now = c.currentTime;
      o.type = 'sine'; o.frequency.value = 2200 + Math.random() * 2600;
      e.gain.setValueAtTime(0.0001, now); e.gain.exponentialRampToValueAtTime(0.05 + Math.random() * 0.05, now + 0.005);
      e.gain.exponentialRampToValueAtTime(0.0001, now + 0.25 + Math.random() * 0.3);
      o.connect(e); e.connect(out); o.start(now); o.stop(now + 0.7);
      t = setTimeout(clink, 1800 + Math.random() * 5200);
    };
    t = setTimeout(clink, 1500);
    return () => { alive = false; clearTimeout(t); [murmur, chatter, l1, l2, l3].forEach((n) => { try { n.stop(); } catch {} }); };
  },
  white(out) {
    const s = noiseSource('white'), g = audioCtx().createGain();
    g.gain.value = 0.6; s.connect(g); g.connect(out); s.start();
    return () => { try { s.stop(); } catch {} };
  },
};

const SOUNDS = [
  { id: 'rain', name: 'Rain', emoji: '🌧' },
  { id: 'cafe', name: 'Café', emoji: '☕' },
  { id: 'white', name: 'White noise', emoji: '〰' },
];
const live = {}; // id -> { gain, stop }

function setVolume(id, v) {
  state.sounds[id] = v; save();
  const l = live[id];
  if (l) l.gain.gain.setTargetAtTime(v * v, audioCtx().currentTime, 0.08);
}
function toggle(id, btn) {
  const c = audioCtx();
  if (!c) return;
  if (live[id]) {
    const l = live[id]; delete live[id];
    l.gain.gain.setTargetAtTime(0, c.currentTime, 0.15);
    setTimeout(l.stop, 700);
  } else {
    const gain = c.createGain();
    gain.gain.value = 0; gain.connect(c.destination);
    const stop = GENERATORS[id](gain);
    gain.gain.setTargetAtTime(state.sounds[id] ** 2, c.currentTime, 0.3);
    live[id] = { gain, stop };
  }
  btn.setAttribute('aria-pressed', String(!!live[id]));
  btn.textContent = live[id] ? 'On' : 'Off';
}

/** Soft two-note bell for timer transitions. */
export function chime(kind = 'focus') {
  const c = audioCtx();
  if (!c) return;
  const notes = kind === 'focus' ? [659.25, 987.77, 1318.5] : [880, 659.25];
  notes.forEach((f, i) => {
    const t0 = c.currentTime + i * 0.22;
    const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2.01;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.28, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);
    const g2 = c.createGain(); g2.gain.value = 0.25;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(c.destination);
    o.start(t0); o2.start(t0); o.stop(t0 + 1.7); o2.stop(t0 + 1.7);
  });
}

export function initSounds() {
  const rows = $('#soundRows');
  for (const s of SOUNDS) {
    const btn = h('button.btn.sm.sound-toggle', { type: 'button', 'aria-pressed': 'false', 'aria-label': s.name + ' sound' }, 'Off');
    btn.addEventListener('click', () => toggle(s.id, btn));
    const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.01, 'aria-label': s.name + ' volume' });
    vol.value = state.sounds[s.id];
    setRangeFill(vol);
    vol.addEventListener('input', () => { setRangeFill(vol); setVolume(s.id, +vol.value); });
    rows.append(h('div.sound-row', null, btn, h('span.name', null, h('span', { 'aria-hidden': 'true' }, s.emoji + ' '), s.name), vol));
  }
}
