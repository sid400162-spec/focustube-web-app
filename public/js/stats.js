// Stats: tiles, bar chart, heatmap, per-task/playlist breakdowns, achievements, data export/import.
import { $, $$, h, svg, dayKey, fmtMinutes, download, readFile } from './dom.js';
import { state, save, on, emit, replaceAll } from './store.js';
import { toast, confirmDialog, confetti, showTip, hideTip, currentView } from './ui.js';

const STREAK_MIN = 10;
let range = 'day';
let firstRender = true;

/* ---------- aggregation ---------- */
function minutesByDay() {
  const m = new Map();
  for (const s of state.sessions) { const k = dayKey(s.end); m.set(k, (m.get(k) || 0) + s.minutes); }
  return m;
}
function countByDay() {
  const m = new Map();
  for (const s of state.sessions) if (s.completed) { const k = dayKey(s.end); m.set(k, (m.get(k) || 0) + 1); }
  return m;
}
const startOfDay = (d) => { d = new Date(d); d.setHours(0, 0, 0, 0); return d; };
const startOfWeek = (d) => { d = startOfDay(d); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d; };
const startOfMonth = (d) => { d = startOfDay(d); d.setDate(1); return d; };
const addDays = (d, n) => { d = new Date(d); d.setDate(d.getDate() + n); return d; };

function sumSince(from) {
  let min = 0, n = 0;
  for (const s of state.sessions) if (s.end >= +from) { min += s.minutes; if (s.completed) n++; }
  return { min, n };
}
export function streaks() {
  const byDay = minutesByDay();
  const ok = (d) => (byDay.get(dayKey(d)) || 0) >= STREAK_MIN;
  let cur = 0, d = startOfDay(new Date());
  if (!ok(d)) d = addDays(d, -1);
  while (ok(d)) { cur++; d = addDays(d, -1); }
  const days = [...byDay.entries()].filter(([, m]) => m >= STREAK_MIN).map(([k]) => k).sort();
  let best = 0, run = 0, prev = null;
  for (const k of days) {
    const date = new Date(k + 'T00:00:00');
    run = prev && dayKey(addDays(prev, 1)) === k ? run + 1 : 1;
    best = Math.max(best, run);
    prev = date;
  }
  return { cur, best: Math.max(best, cur) };
}

/* ---------- badges ---------- */
const BADGES = [
  { id: 'first', emoji: '🍅', name: 'First Pomodoro', desc: 'Complete your first focus session', test: (c) => c.pomos >= 1 },
  { id: 'p10', emoji: '🔟', name: 'Getting going', desc: 'Complete 10 Pomodoros', test: (c) => c.pomos >= 10 },
  { id: 'p50', emoji: '⭐', name: 'Half century', desc: 'Complete 50 Pomodoros', test: (c) => c.pomos >= 50 },
  { id: 'p100', emoji: '🏆', name: 'Centurion', desc: 'Complete 100 Pomodoros', test: (c) => c.pomos >= 100 },
  { id: 's3', emoji: '🔥', name: 'On a roll', desc: '3-day focus streak', test: (c) => c.best >= 3 },
  { id: 's7', emoji: '📅', name: 'Week warrior', desc: '7-day focus streak', test: (c) => c.best >= 7 },
  { id: 's30', emoji: '💎', name: 'Unstoppable', desc: '30-day focus streak', test: (c) => c.best >= 30 },
  { id: 'goal', emoji: '🎯', name: 'Goal getter', desc: 'Hit your daily goal', test: (c) => c.goalHit },
  { id: 'notes10', emoji: '📝', name: 'Note taker', desc: 'Write 10 notes', test: (c) => c.notes >= 10 },
  { id: 'watched5', emoji: '🎬', name: 'Binge learner', desc: 'Watch 5 videos to the end', test: (c) => c.watched >= 5 },
  { id: 'tasks5', emoji: '✅', name: 'Finisher', desc: 'Complete 5 tasks', test: (c) => c.tasks >= 5 },
  { id: 'hours10', emoji: '⏱', name: 'Ten hours deep', desc: 'Focus for 10 hours in total', test: (c) => c.totalMin >= 600 },
  { id: 'marathon', emoji: '🏃', name: 'Deep diver', desc: 'Complete a 90-minute session', test: (c) => c.longest >= 90 },
  { id: 'early', emoji: '🌅', name: 'Early bird', desc: 'Finish a Pomodoro before 8am', test: (c) => c.early },
];
function badgeContext() {
  const done = state.sessions.filter((s) => s.completed);
  const counts = countByDay();
  const videos = state.playlists.flatMap((p) => p.videos);
  return {
    pomos: done.length,
    best: streaks().best,
    goalHit: [...counts.values()].some((n) => n >= state.settings.goal) || !!state.goalCelebrated,
    notes: videos.reduce((a, v) => a + v.notes.length, 0),
    watched: videos.filter((v) => v.status === 'watched').length,
    tasks: state.tasks.filter((t) => t.done).length,
    totalMin: state.sessions.reduce((a, s) => a + s.minutes, 0),
    longest: done.reduce((a, s) => Math.max(a, s.minutes), 0),
    early: done.some((s) => new Date(s.end).getHours() < 8),
  };
}
function checkBadges(silent = false) {
  const c = badgeContext();
  const unlocked = [];
  for (const b of BADGES) if (!state.badges[b.id] && b.test(c)) { state.badges[b.id] = Date.now(); unlocked.push(b); }
  if (!unlocked.length) return;
  save();
  if (!silent) unlocked.forEach((b, i) => setTimeout(() => { toast(`Achievement unlocked: ${b.name}`, b.emoji); if (i === 0) confetti(0.5); }, 600 + i * 900));
  if (currentView() === 'stats') render();
}

/* ---------- rendering ---------- */
function tile(label, value, sub) {
  return h('div.tile.glass', null, h('span.label', null, label), h('span.value', null, value), sub ? h('span.sub', null, sub) : null);
}
function renderTiles() {
  const now = new Date();
  const today = sumSince(startOfDay(now)), week = sumSince(startOfWeek(now)), month = sumSince(startOfMonth(now));
  const st = streaks();
  const pl = (n) => `${n} Pomodoro${n === 1 ? '' : 's'}`;
  $('#statTiles').replaceChildren(
    tile('Today', fmtMinutes(today.min), pl(today.n)),
    tile('This week', fmtMinutes(week.min), pl(week.n)),
    tile('This month', fmtMinutes(month.min), pl(month.n)),
    tile('Current streak', `${st.cur} day${st.cur === 1 ? '' : 's'}`, st.cur ? 'Keep it going!' : `${STREAK_MIN}+ min today starts one`),
    tile('Best streak', `${st.best} day${st.best === 1 ? '' : 's'}`, 'All time'),
  );
}

function buckets() {
  const now = new Date(), out = [];
  const fmtD = (d, o) => d.toLocaleDateString(undefined, o);
  if (range === 'day') {
    for (let i = 13; i >= 0; i--) { const s = addDays(startOfDay(now), -i); out.push({ from: s, to: addDays(s, 1), label: fmtD(s, { weekday: 'short' }).slice(0, 2), full: fmtD(s, { weekday: 'long', month: 'short', day: 'numeric' }) }); }
  } else if (range === 'week') {
    for (let i = 11; i >= 0; i--) { const s = addDays(startOfWeek(now), -7 * i); out.push({ from: s, to: addDays(s, 7), label: fmtD(s, { month: 'numeric', day: 'numeric' }), full: 'Week of ' + fmtD(s, { month: 'short', day: 'numeric' }) }); }
  } else {
    for (let i = 11; i >= 0; i--) { const s = new Date(now.getFullYear(), now.getMonth() - i, 1); out.push({ from: s, to: new Date(s.getFullYear(), s.getMonth() + 1, 1), label: fmtD(s, { month: 'short' }), full: fmtD(s, { month: 'long', year: 'numeric' }) }); }
  }
  for (const b of out) {
    b.min = 0; b.n = 0;
    for (const s of state.sessions) if (s.end >= +b.from && s.end < +b.to) { b.min += s.minutes; if (s.completed) b.n++; }
  }
  return out;
}

function niceMax(v) {
  if (v <= 0) return 60;
  const steps = [30, 60, 120, 180, 240, 300, 360, 480, 600, 900, 1200, 1800, 2400, 3000, 3600, 4800, 6000, 9000];
  return steps.find((s) => s >= v) || Math.ceil(v / 3000) * 3000;
}

function renderChart() {
  const box = $('#chart');
  const data = buckets();
  const W = Math.max(300, box.clientWidth || 600), H = 260, padL = 44, padB = 26, padT = 10;
  const max = niceMax(Math.max(...data.map((d) => d.min)));
  const plotW = W - padL - 4, plotH = H - padB - padT;
  const bw = plotW / data.length;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'list', 'aria-label': `Focus time per ${range}. Max ${fmtMinutes(Math.max(...data.map((d) => d.min)))}.` });
  for (let i = 0; i <= 4; i++) {
    const y = padT + plotH - (plotH * i) / 4;
    root.append(svg('line', { class: 'grid', x1: padL, x2: W - 4, y1: y, y2: y }));
    root.append(svg('text', { class: 'axis', x: padL - 8, y: y + 4, 'text-anchor': 'end' }, fmtMinutes((max * i) / 4)));
  }
  data.forEach((d, i) => {
    const bh = d.min ? Math.max(3, (d.min / max) * plotH) : 2;
    const x = padL + i * bw + bw * 0.18, w = bw * 0.64;
    const bar = svg('rect', {
      class: 'bar' + (d.min ? '' : ' zero'), x, y: padT + plotH - bh, width: w, height: bh, rx: Math.min(5, w / 3),
      tabindex: 0, role: 'listitem', 'aria-label': `${d.full}: ${fmtMinutes(d.min)}, ${d.n} Pomodoros`,
    });
    const show = () => { const r = bar.getBoundingClientRect(); showTip(r.left + r.width / 2, r.top, d.full, `${fmtMinutes(d.min)} focus · ${d.n} Pomodoro${d.n === 1 ? '' : 's'}`); };
    bar.addEventListener('mouseenter', show); bar.addEventListener('focus', show);
    bar.addEventListener('mouseleave', hideTip); bar.addEventListener('blur', hideTip);
    root.append(bar);
    if (data.length <= 14 || i % 2 === 0 || i === data.length - 1) root.append(svg('text', { class: 'axis', x: x + w / 2, y: H - 8, 'text-anchor': 'middle' }, d.label));
  });
  box.replaceChildren(root);
}

function renderHeatmap() {
  const byDay = minutesByDay();
  const today = startOfDay(new Date());
  const start = addDays(startOfWeek(today), -52 * 7);
  const grid = $('#heatmap');
  const frag = document.createDocumentFragment();
  for (let d = new Date(start); d <= addDays(startOfWeek(today), 6); d = addDays(d, 1)) {
    const k = dayKey(d), m = byDay.get(k) || 0;
    const lvl = m === 0 ? 0 : m < STREAK_MIN ? 1 : m < 30 ? 2 : m < 60 ? 3 : 4;
    const label = `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${m ? fmtMinutes(m) : 'no focus'}`;
    frag.append(h('div.heat', { class: (d > today ? 'future ' : '') + 'l' + lvl, title: label }));
  }
  grid.setAttribute('role', 'img');
  grid.setAttribute('aria-label', `Focus minutes per day over the last year. ${[...byDay.values()].filter((m) => m >= STREAK_MIN).length} streak days.`);
  grid.replaceChildren(frag);
  const scroller = grid.parentElement;
  requestAnimationFrame(() => { scroller.scrollLeft = scroller.scrollWidth; });
}

function renderBars(el, groups, emptyText) {
  const entries = [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (!entries.length) { el.replaceChildren(h('p.muted.small', null, emptyText)); return; }
  const max = entries[0][1];
  el.replaceChildren(...entries.map(([name, min]) => h('div.hbar', null,
    h('div.hbar-top', null, h('span', { title: name }, name), h('span', null, fmtMinutes(min))),
    h('div.hbar-track', { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': Math.round(max), 'aria-valuenow': Math.round(min), 'aria-label': name }, h('i', { style: { width: (min / max) * 100 + '%' } })))));
}
function renderBreakdowns() {
  const byTask = new Map(), byPl = new Map();
  for (const s of state.sessions) {
    const t = s.taskTitle || 'No task'; byTask.set(t, (byTask.get(t) || 0) + s.minutes);
    const p = s.playlistName || 'No playlist'; byPl.set(p, (byPl.get(p) || 0) + s.minutes);
  }
  renderBars($('#perTask'), byTask, 'Set a current task to see focus time per task.');
  renderBars($('#perPlaylist'), byPl, 'Focus while a video is loaded to see time per playlist.');
}

function renderBadges() {
  const n = BADGES.filter((b) => state.badges[b.id]).length;
  $('#badgeCount').textContent = `${n} / ${BADGES.length} unlocked`;
  $('#badges').replaceChildren(...BADGES.map((b) => {
    const at = state.badges[b.id];
    return h('div.badge', { class: at ? 'unlocked' : '', 'aria-label': `${b.name}: ${b.desc}. ${at ? 'Unlocked ' + new Date(at).toLocaleDateString() : 'Locked'}` },
      h('span.medal', { 'aria-hidden': 'true' }, b.emoji), h('span.b-name', null, b.name), h('span.b-desc', null, at ? b.desc + ' · ' + new Date(at).toLocaleDateString() : b.desc));
  }));
}

function renderSkeleton() {
  $('#statTiles').replaceChildren(...Array.from({ length: 5 }, () => h('div.tile.skel', { 'aria-hidden': 'true' })));
  $('#chart').replaceChildren(h('div.skel.chart-skel', { 'aria-hidden': 'true' }));
  $('#heatmap').replaceChildren(h('div.skel', { style: { width: '640px', height: '102px', gridRow: '1 / -1' } }));
}

export function render() {
  renderTiles(); renderChart(); renderHeatmap(); renderBreakdowns(); renderBadges();
}

/* ---------- export / import ---------- */
function exportAll() {
  const data = { app: 'FocusTube', version: state.version, exportedAt: new Date().toISOString(), data: state, theme: window.FTTheme.get() };
  download(`focustube-backup-${dayKey()}.json`, JSON.stringify(data, null, 2));
  toast('All data exported', '↓');
}
async function importAll(file) {
  try {
    const parsed = JSON.parse(await readFile(file));
    const data = parsed.data || parsed;
    if (!Array.isArray(data.playlists) && !Array.isArray(data.sessions)) throw new Error('bad');
    if (!(await confirmDialog('Replace all data?', 'Your current playlists, notes, tasks and stats will be replaced by this backup.', 'Replace'))) return;
    replaceAll(data);
    if (parsed.theme) window.FTTheme.replace(parsed.theme);
    toast('Backup restored — reloading…', '↑');
    setTimeout(() => location.reload(), 700);
  } catch { toast('That file is not a FocusTube backup.', '!'); }
}
function exportCSV() {
  if (!state.sessions.length) { toast('No sessions recorded yet.', '!'); return; }
  const esc = (v) => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const rows = [['start', 'end', 'minutes', 'completed', 'task', 'playlist', 'video']];
  for (const s of state.sessions) rows.push([new Date(s.start).toISOString(), new Date(s.end).toISOString(), s.minutes, s.completed, s.taskTitle, s.playlistName, s.videoTitle]);
  download(`focustube-sessions-${dayKey()}.csv`, rows.map((r) => r.map(esc).join(',')).join('\n'), 'text/csv');
  toast('Sessions exported as CSV', '↓');
}

/* ---------- init ---------- */
export function initStats() {
  $$('#chartRange .pill').forEach((p) => p.addEventListener('click', () => {
    range = p.dataset.range;
    $$('#chartRange .pill').forEach((x) => x.setAttribute('aria-checked', String(x === p)));
    renderChart();
  }));
  $('#exportAll').addEventListener('click', exportAll);
  $('#importAll').addEventListener('click', () => $('#importAllFile').click());
  $('#importAllFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importAll(f); e.target.value = ''; });
  $('#exportCSV').addEventListener('click', exportCSV);

  on('view', (v) => {
    if (v !== 'stats') return;
    if (firstRender) { firstRender = false; renderSkeleton(); setTimeout(render, 220); }
    else render();
  });
  ['session-recorded', 'pomodoro-complete', 'note-added', 'video-watched', 'task-done', 'goal-hit'].forEach((e) => on(e, () => checkBadges()));
  on('session-recorded', () => { if (currentView() === 'stats') render(); });
  let rt = 0;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (currentView() === 'stats') renderChart(); }, 150); });
  checkBadges(true);
}
