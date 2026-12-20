// Shared UI: toasts, dialogs, confetti, tooltip, tour, views, theater/focus mode, install, shortcuts.
import { $, $$, h, prefersReducedMotion } from './dom.js';
import { state, save, emit, on } from './store.js';

/* ---------- Toasts ---------- */
export function toast(text, iconChar = '✓', action = null, ms = 3800) {
  const box = $('#toasts');
  const el = h('div.toast.glass', { role: 'status' }, h('span.t-icon', { 'aria-hidden': 'true' }, iconChar), h('span', null, text));
  if (action) el.append(h('button.btn.sm.accent', { type: 'button', onclick: () => { action.onClick(); close(); } }, action.label));
  box.append(el);
  while (box.children.length > 4) box.firstChild.remove();
  let t = setTimeout(close, action ? ms + 3000 : ms);
  el.addEventListener('mouseenter', () => clearTimeout(t));
  el.addEventListener('mouseleave', () => { t = setTimeout(close, 1500); });
  function close() { el.classList.add('out'); setTimeout(() => el.remove(), 260); }
}
on('toast', (p) => toast(p.text, p.icon));

/* ---------- Dialogs ---------- */
function openModal({ title, body, okLabel = 'OK', cancel = true, input = null }) {
  const dlg = $('#modal');
  $('#modalTitle').textContent = title;
  $('#modalBody').textContent = body || '';
  $('#modalOk').textContent = okLabel;
  $('#modalCancel').hidden = !cancel;
  const inp = $('#modalInput');
  inp.hidden = !input;
  if (input) { inp.value = input.value || ''; inp.readOnly = !input.editable; inp.setAttribute('aria-label', title); }
  return new Promise((resolve) => {
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok' ? (input ? inp.value : true) : (input ? null : false)), { once: true });
    dlg.showModal();
    if (input) { inp.focus(); inp.select(); } else $('#modalOk').focus();
  });
}
export const confirmDialog = (title, body, okLabel = 'OK') => openModal({ title, body, okLabel });
export const promptDialog = (title, body, value = '', editable = false) =>
  openModal({ title, body, okLabel: editable ? 'Save' : 'Done', cancel: editable, input: { value, editable } }).then((v) => (v == null ? null : String(v).trim()));
export const isModalOpen = () => $('#modal').open;

/* ---------- Tooltip ---------- */
export function showTip(x, y, title, sub) {
  const tip = $('#tooltip');
  tip.replaceChildren(h('strong', null, title), sub ? h('span.muted', null, sub) : null);
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + 'px';
  tip.style.top = Math.max(8, y - r.height - 12) + 'px';
}
export const hideTip = () => { $('#tooltip').hidden = true; };

/* ---------- Confetti ---------- */
export function confetti(power = 1) {
  if (prefersReducedMotion()) return;
  const c = $('#confetti'), ctx = c.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  c.width = innerWidth * dpr; c.height = innerHeight * dpr; ctx.scale(dpr, dpr);
  const cs = getComputedStyle(document.documentElement);
  const colors = ['--accent', '--blob-2', '--blob-3', '--text', '--accent-text'].map((v) => cs.getPropertyValue(v).trim()).filter(Boolean);
  const n = Math.round(150 * power);
  const parts = Array.from({ length: n }, (_, i) => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120, y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 4,
    w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
    color: colors[i % colors.length],
  }));
  const start = performance.now();
  (function frame(now) {
    const t = now - start;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.32; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - t / 2800); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    }
    if (t < 2800) requestAnimationFrame(frame); else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })(start);
}

/* ---------- Views ---------- */
let view = 'watch';
export function switchView(v) {
  view = v;
  $$('.tabs .tab').forEach((t) => {
    const sel = t.dataset.view === v;
    t.setAttribute('aria-selected', String(sel));
    t.tabIndex = sel ? 0 : -1;
  });
  $('#view-watch').classList.toggle('away', v !== 'watch');
  $('#view-watch').setAttribute('aria-hidden', String(v !== 'watch'));
  $('#view-stats').hidden = v !== 'stats';
  emit('view', v);
  if (v === 'stats') window.scrollTo({ top: 0 });
}
export const currentView = () => view;
on('go-view', switchView);

/* ---------- Theater / focus mode ---------- */
function setTheater(onOff) {
  state.settings.theater = onOff;
  document.body.classList.toggle('theater', onOff);
  $('#btnTheater').setAttribute('aria-pressed', String(onOff));
  save();
}
let focusMode = false;
export function setFocusMode(onOff) {
  focusMode = onOff;
  if (onOff) switchView('watch');
  document.body.classList.toggle('focus-mode', onOff);
  $('#exitFocus').hidden = !onOff;
  emit('focus-mode', onOff);
  if (onOff) { $('#exitFocus').focus(); toast('Focus mode on — press Esc to exit', '◎'); }
  else $('#btnFocus').focus();
}

/* ---------- Onboarding tour ---------- */
const STEPS = [
  { sel: '#addForm', title: 'Add videos', text: 'Paste one or more YouTube links (videos, shorts or full playlists) and press Add.' },
  { sel: '#playerSlot', title: 'Your player', text: 'Videos play here and resume where you left off. Shortcuts: J / L skip 10s, K plays/pauses, T is theater mode.' },
  { sel: '#timerCard', title: 'Pomodoro timer', text: 'Pick a preset, press Start, and the timer moves from focus to break on its own. It keeps time even in a background tab.' },
  { sel: '#tasksCard', title: 'Tasks', text: 'Add tasks with estimated Pomodoros, then set one as current. Completed sessions count towards it.' },
  { sel: '#playlistCard', title: 'Playlist', text: 'Organise videos with tags, statuses and search. Export, import or share the whole playlist as a link.' },
  { sel: '#tab-stats', title: 'Stats', text: 'Track focus time, streaks and achievements. Replay this tour any time with the ? button.' },
];
let step = 0, tourReturn = null;
export function startTour() {
  if (focusMode) setFocusMode(false);
  switchView('watch');
  tourReturn = document.activeElement;
  step = 0;
  $('#tour').hidden = false;
  showStep();
}
function endTour() {
  $('#tour').hidden = true;
  state.onboarded = true; save();
  tourReturn && tourReturn.focus && tourReturn.focus();
}
function showStep() {
  const s = STEPS[step];
  const target = $(s.sel);
  $('#tourStep').textContent = `Step ${step + 1} of ${STEPS.length}`;
  $('#tourTitle').textContent = s.title;
  $('#tourText').textContent = s.text;
  $('#tourBack').disabled = step === 0;
  $('#tourNext').textContent = step === STEPS.length - 1 ? 'Done' : 'Next';
  target.scrollIntoView({ block: 'center' });
  requestAnimationFrame(() => {
    const r = target.getBoundingClientRect(), pad = 6;
    Object.assign($('#tourSpot').style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    const pop = $('#tourPop'), pr = pop.getBoundingClientRect();
    let top = r.bottom + 16;
    if (top + pr.height > innerHeight - 8) top = r.top - pr.height - 16;
    if (top < 8) top = Math.max(8, innerHeight - pr.height - 12);
    const left = Math.max(12, Math.min(innerWidth - pr.width - 12, r.left + r.width / 2 - pr.width / 2));
    Object.assign(pop.style, { top: top + 'px', left: left + 'px' });
    $('#tourNext').focus();
  });
}

/* ---------- Install (PWA) ---------- */
let deferredPrompt = null;
function initInstall() {
  const btn = $('#btnInstall');
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; btn.hidden = false; });
  btn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null; btn.hidden = true;
    if (outcome === 'accepted') toast('FocusTube installed', '⤓');
  });
  addEventListener('appinstalled', () => { btn.hidden = true; });
}

/* ---------- Keyboard ---------- */
const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
export function initShortcuts(actions) {
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#tour').hidden) { endTour(); return; }
      if (isModalOpen()) return;
      if (!$('#themePanel').hidden) { actions.closeTheme(); return; }
      if (focusMode) { setFocusMode(false); return; }
      return;
    }
    if (!$('#tour').hidden) {
      if (e.key === 'Tab') { // keep focus inside the tour popover
        const f = $$('#tourPop button:not([disabled])');
        const i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        return;
      }
      if (e.key === 'ArrowRight') $('#tourNext').click();
      if (e.key === 'ArrowLeft' && step > 0) $('#tourBack').click();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || typing(document.activeElement) || isModalOpen()) return;
    const k = e.key.toLowerCase();
    if (k === 'j') { actions.player.skip(-10); e.preventDefault(); }
    else if (k === 'l') { actions.player.skip(10); e.preventDefault(); }
    else if (k === 'k' || (e.key === ' ' && !(document.activeElement && document.activeElement.closest('button, a')))) { actions.player.toggle(); e.preventDefault(); }
    else if (e.key === 'N') actions.player.next();
    else if (e.key === 'P') actions.player.prev();
    else if (k === 't') setTheater(!document.body.classList.contains('theater'));
    else if (k === 'f') setFocusMode(!focusMode);
    else if (e.key === '?') startTour();
  });
}

/* ---------- init ---------- */
export function initUI() {
  $$('.tabs .tab').forEach((t) => t.addEventListener('click', () => switchView(t.dataset.view)));
  $('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = view === 'watch' ? 'stats' : 'watch';
    switchView(next);
    $('#tab-' + next).focus();
  });
  $('#brandLink').addEventListener('click', (e) => { e.preventDefault(); switchView('watch'); scrollTo({ top: 0, behavior: 'smooth' }); });

  setTheater(!!state.settings.theater);
  $('#btnTheater').addEventListener('click', () => setTheater(!document.body.classList.contains('theater')));
  $('#btnFocus').addEventListener('click', () => setFocusMode(!focusMode));
  $('#exitFocus').addEventListener('click', () => setFocusMode(false));
  $('#btnHelp').addEventListener('click', startTour);

  $('#tourNext').addEventListener('click', () => { if (step < STEPS.length - 1) { step++; showStep(); } else endTour(); });
  $('#tourBack').addEventListener('click', () => { if (step > 0) { step--; showStep(); } });
  $('#tourSkip').addEventListener('click', endTour);
  addEventListener('resize', () => { if (!$('#tour').hidden) showStep(); });

  initInstall();
}
