// Pomodoro timer: modes, presets, ring, goal, strict mode, background-safe timing, full-screen overlay.
import { $, $$, h, icon, uid, dayKey, clamp } from './dom.js';
import { state, save, emit, on, currentTask, currentVideo, currentPlaylist } from './store.js';
import { chime, audioCtx } from './sounds.js';
import { toast, confirmDialog, confetti, switchView } from './ui.js';

const T = state.timer, S = state.settings;
const BASE_TITLE = 'FocusTube — YouTube playlists + Pomodoro focus';
const LABEL = { focus: 'Focus', short: 'Short break', long: 'Long break' };
const BUILTIN = [{ id: 'p25', focus: 25, short: 5, long: 15 }, { id: 'p50', focus: 50, short: 10, long: 30 }, { id: 'p90', focus: 90, short: 20, long: 30 }];
const TIPS = [
  'Stand up and stretch your back and shoulders.',
  'Look at something 20 feet away for 20 seconds to rest your eyes.',
  'Drink a glass of water.',
  'Take five slow, deep breaths.',
  'Walk around the room — get your blood moving.',
  'Jot down what you will tackle in the next session.',
  'Roll your neck and wrists gently.',
  'Step away from screens. Your brain consolidates while you rest.',
  'Open a window and get some fresh air.',
  'Tidy one thing on your desk.',
  'Avoid social feeds — they make the next focus block harder.',
];
const RING_C = 2 * Math.PI * 80, GOAL_C = 2 * Math.PI * 15;

const lengthFor = (m) => (m === 'focus' ? S.focus : m === 'short' ? S.short : S.long) * 60000;
const remaining = () => (T.running ? Math.max(0, T.endsAt - Date.now()) : T.remainingMs);
const fmt = (ms) => { const s = Math.ceil(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const strictLocked = () => S.strict && T.mode === 'focus' && T.running;

export const completedToday = () => { const k = dayKey(); return state.sessions.filter((s) => s.completed && dayKey(s.end) === k).length; };

/* ---------- actions ---------- */
export function start() {
  if (T.running) return;
  audioCtx(); // unlock audio on user gesture
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  if (T.remainingMs <= 0) T.remainingMs = T.totalMs = lengthFor(T.mode);
  T.running = true;
  T.endsAt = Date.now() + T.remainingMs;
  if (!T.startedAt) T.startedAt = Date.now();
  save(); render();
}
export function pause() {
  if (!T.running) return;
  if (strictLocked()) { toast('Strict mode: no pausing during focus. Use “End session early”.', '🔒'); return; }
  T.remainingMs = remaining(); T.running = false; save(); render();
}
export const toggle = () => (T.running ? pause() : start());
function reset() {
  if (strictLocked()) { toast('Strict mode: reset is locked during focus.', '🔒'); return; }
  T.running = false; T.totalMs = T.remainingMs = lengthFor(T.mode); T.startedAt = 0;
  save(); render();
}
function skip() {
  if (strictLocked()) { toast('Strict mode: skipping is locked during focus.', '🔒'); return; }
  if (T.mode === 'focus') recordPartial();
  advance(false);
}
async function endEarly() {
  if (!(await confirmDialog('End this focus session early?', 'The minutes so far are saved to your stats, but it will not count as a full Pomodoro.', 'End session'))) return;
  recordPartial();
  advance(false);
}
function setMode(m, user = false) {
  if (user && strictLocked() && m !== 'focus') { toast('Strict mode: finish or end the focus session first.', '🔒'); return; }
  if (user && T.mode === 'focus' && T.running) recordPartial();
  T.mode = m; T.running = false; T.totalMs = T.remainingMs = lengthFor(m); T.startedAt = 0;
  if (m !== 'focus') pickTip();
  save(); render();
}

function recordPartial() {
  const elapsed = T.totalMs - remaining();
  if (T.startedAt && elapsed >= 60000) record(elapsed / 60000, false, Date.now());
}
function record(minutes, completed, end) {
  const task = currentTask(), pl = currentPlaylist(), v = currentVideo();
  const s = {
    id: uid(), start: T.startedAt || end - minutes * 60000, end, minutes: Math.round(minutes * 10) / 10, completed,
    taskId: task ? task.id : null, taskTitle: task ? task.title : null,
    playlistId: pl ? pl.id : null, playlistName: pl ? pl.name : null, videoTitle: v ? v.title : null,
  };
  state.sessions.push(s);
  save();
  emit('session-recorded', s);
  return s;
}

function complete() {
  const end = T.endsAt || Date.now();
  const wasMode = T.mode;
  chime(wasMode === 'focus' ? 'focus' : 'break');
  if (wasMode === 'focus') {
    const s = record(T.totalMs / 60000, true, end);
    T.cycle = (T.cycle || 0) + 1;
    emit('pomodoro-complete', s);
    const n = completedToday();
    if (n >= S.goal && state.goalCelebrated !== dayKey()) {
      state.goalCelebrated = dayKey();
      setTimeout(() => { confetti(1.2); toast(`Daily goal reached: ${n} Pomodoros!`, '🎯'); emit('goal-hit'); }, 300);
    } else toast('Pomodoro complete — time for a break.', '🍅');
  } else toast('Break over — back to focus.', '◎');
  notify(wasMode);
  advance(true);
}

function advance(auto) {
  const next = T.mode === 'focus' ? ((T.cycle || 0) > 0 && T.cycle % S.longEvery === 0 && auto ? 'long' : 'short') : 'focus';
  T.mode = next; T.running = false; T.totalMs = T.remainingMs = lengthFor(next); T.startedAt = 0;
  if (next !== 'focus') pickTip();
  if (next === 'long') T.cycle = 0;
  save();
  if (auto && S.autoStart) start(); else render();
}

function notify(mode) {
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try { new Notification(mode === 'focus' ? 'Pomodoro complete' : 'Break is over', { body: mode === 'focus' ? 'Take a break — you earned it.' : 'Time to focus again.', icon: '/icons/icon-192.png', tag: 'focustube-timer' }); } catch {}
}

let tip = '';
function pickTip() { tip = TIPS[Math.floor(Math.random() * TIPS.length)]; }

/* ---------- presets ---------- */
function applyPreset(p) {
  if (strictLocked()) { toast('Strict mode: presets are locked during focus.', '🔒'); return; }
  S.focus = p.focus; S.short = p.short; S.long = p.long;
  if (!T.running) { T.totalMs = T.remainingMs = lengthFor(T.mode); T.startedAt = 0; }
  save(); syncSettings(); render();
  toast(`Preset ${p.focus}/${p.short} applied`, '⏱');
}
function renderPresets() {
  const box = $('#presetChips');
  box.replaceChildren();
  const isActive = (p) => p.focus === S.focus && p.short === S.short && p.long === S.long;
  for (const p of BUILTIN) {
    box.append(h('button.chip', { type: 'button', 'aria-pressed': String(isActive(p)), 'aria-label': `Preset ${p.focus} minutes focus, ${p.short} minutes break`, onclick: () => applyPreset(p) }, `${p.focus}/${p.short}`));
  }
  for (const p of S.customPresets) {
    box.append(h('span.chip-group', null, h('span.chip', { 'aria-pressed': String(isActive(p)) },
      h('button', { type: 'button', style: { border: 0, background: 'none', padding: 0, font: 'inherit', color: 'inherit' }, 'aria-label': `Custom preset ${p.focus}/${p.short}/${p.long}`, onclick: () => applyPreset(p) }, `${p.focus}/${p.short}`),
      h('button.chip-x', { type: 'button', 'aria-label': `Delete preset ${p.focus}/${p.short}`, onclick: () => { S.customPresets = S.customPresets.filter((x) => x !== p); save(); renderPresets(); } }, icon('x')))));
  }
}

/* ---------- settings ---------- */
const FIELDS = { setFocus: ['focus', 1, 180], setShort: ['short', 1, 60], setLong: ['long', 1, 90], setEvery: ['longEvery', 2, 12], setGoal: ['goal', 1, 30] };
function syncSettings() {
  for (const [id, [k]] of Object.entries(FIELDS)) $('#' + id).value = S[k];
  $('#setAuto').checked = !!S.autoStart;
  $('#setStrict').checked = !!S.strict;
}

/* ---------- render ---------- */
let lastTitle = '';
export function render() {
  const rem = remaining();
  const total = T.totalMs || lengthFor(T.mode);
  const frac = clamp(rem / total, 0, 1);
  const time = fmt(rem);
  $('#timerTime').textContent = time;
  $('#timerModeLabel').textContent = LABEL[T.mode] + (T.running ? '' : rem < total ? ' · paused' : '');
  $('#ringProgress').style.strokeDashoffset = String(RING_C * (1 - frac));
  $('#timerCard').classList.toggle('break', T.mode !== 'focus');
  $$('#modePills .pill').forEach((p) => p.setAttribute('aria-checked', String(p.dataset.mode === T.mode)));

  const startBtn = $('#timerStart');
  startBtn.textContent = T.running ? 'Pause' : rem < total ? 'Resume' : 'Start';
  const locked = strictLocked();
  startBtn.disabled = locked;
  $('#timerReset').disabled = locked;
  $('#timerSkip').disabled = locked;
  $('#endEarly').hidden = !(S.strict && T.mode === 'focus' && T.running);

  const tipEl = $('#breakTip');
  tipEl.hidden = T.mode === 'focus';
  if (T.mode !== 'focus') { if (!tip) pickTip(); tipEl.textContent = '💡 ' + tip; }

  const n = completedToday();
  $('#goalText').textContent = `Pomodoros today: ${n} / ${S.goal}`;
  $('#goalProgress').style.strokeDashoffset = String(GOAL_C * (1 - Math.min(1, n / S.goal)));

  const chip = $('#timerChip');
  $('#timerChipText').textContent = time;
  chip.classList.toggle('running', T.running);
  chip.classList.toggle('break', T.mode !== 'focus');
  chip.setAttribute('aria-label', `${LABEL[T.mode]} timer ${time}${T.running ? ', running' : ''}. Go to timer`);

  $('#fsMode').textContent = LABEL[T.mode];
  $('#fsTime').textContent = time;
  $('#fsBar').style.width = frac * 100 + '%';
  $('#fsStart').textContent = T.running ? 'Pause' : rem < total ? 'Resume' : 'Start';
  $('#fsStart').disabled = locked;

  const title = T.running || rem < total ? `${time} · ${LABEL[T.mode]} — FocusTube` : BASE_TITLE;
  if (title !== lastTitle) { document.title = title; lastTitle = title; }
}

function tick() {
  if (T.running && T.endsAt <= Date.now()) complete();
  else render();
}

/* ---------- full screen ---------- */
function openFS() {
  $('#fsOverlay').hidden = false;
  const el = document.documentElement;
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  $('#fsStart').focus();
}
function closeFS() {
  $('#fsOverlay').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

/* ---------- init ---------- */
export function initTimer() {
  if (!T.totalMs) T.totalMs = lengthFor(T.mode);
  // If the tab was closed while running and the session ended in the meantime, finish it once.
  if (T.running && T.endsAt <= Date.now()) {
    const autoStart = S.autoStart; S.autoStart = false; complete(); S.autoStart = autoStart;
  }
  $('#ringProgress').style.strokeDasharray = String(RING_C);
  $('#goalProgress').style.strokeDasharray = String(GOAL_C);

  $('#timerStart').addEventListener('click', toggle);
  $('#timerReset').addEventListener('click', reset);
  $('#timerSkip').addEventListener('click', skip);
  $('#endEarly').addEventListener('click', endEarly);
  $$('#modePills .pill').forEach((p) => p.addEventListener('click', () => { if (p.dataset.mode !== T.mode) setMode(p.dataset.mode, true); }));
  $('#modePills').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const modes = ['focus', 'short', 'long'];
    const i = (modes.indexOf(T.mode) + (e.key === 'ArrowRight' ? 1 : 2)) % 3;
    setMode(modes[i], true);
    $(`#modePills [data-mode="${T.mode}"]`).focus();
  });

  syncSettings();
  for (const [id, [k, min, max]] of Object.entries(FIELDS)) {
    $('#' + id).addEventListener('change', (e) => {
      const v = clamp(Math.round(+e.target.value || min), min, max);
      e.target.value = v;
      S[k] = v;
      if (!T.running && T.remainingMs === T.totalMs) { T.totalMs = T.remainingMs = lengthFor(T.mode); }
      save(); renderPresets(); render();
    });
  }
  $('#setAuto').addEventListener('change', (e) => { S.autoStart = e.target.checked; save(); });
  $('#setStrict').addEventListener('change', (e) => { S.strict = e.target.checked; save(); render(); toast(S.strict ? 'Strict mode on' : 'Strict mode off', '🔒'); });
  $('#btnSavePreset').addEventListener('click', () => {
    const p = { id: uid(), focus: S.focus, short: S.short, long: S.long };
    if ([...BUILTIN, ...S.customPresets].some((x) => x.focus === p.focus && x.short === p.short && x.long === p.long)) { toast('That preset already exists.', '!'); return; }
    S.customPresets.push(p); save(); renderPresets();
    toast(`Saved preset ${p.focus}/${p.short}`, '+');
  });

  $('#timerChip').addEventListener('click', () => {
    switchView('watch');
    requestAnimationFrame(() => { $('#timerCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('#timerStart').focus({ preventScroll: true }); });
  });

  $('#btnTimerFS').addEventListener('click', openFS);
  $('#fsExit').addEventListener('click', closeFS);
  $('#fsStart').addEventListener('click', toggle);
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) $('#fsOverlay').hidden = true; });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#fsOverlay').hidden) closeFS(); });

  on('settings-changed', () => { syncSettings(); renderPresets(); render(); });
  on('session-recorded', render);

  renderPresets();
  render();
  setInterval(tick, 250);
  document.addEventListener('visibilitychange', tick);
}
