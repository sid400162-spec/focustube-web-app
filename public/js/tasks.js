// Tasks with estimated Pomodoros, current task, and the timer's "Working on" dropdown.
import { $, h, icon, iconBtn, uid } from './dom.js';
import { state, save, emit, on, currentTask } from './store.js';
import { toast } from './ui.js';

function setCurrent(id) {
  state.currentTaskId = id;
  save();
  render();
  const t = currentTask();
  if (t) toast(`Working on “${t.title}”`, '◎');
}

function render() {
  const list = $('#taskList');
  const frag = document.createDocumentFragment();
  const tasks = [...state.tasks].sort((a, b) => a.done - b.done);
  if (!tasks.length) frag.append(h('li.empty-hint', null, 'No tasks yet. What are you working on?'));
  for (const t of tasks) {
    const isCur = t.id === state.currentTaskId;
    const check = h('button.task-check', { type: 'button', role: 'checkbox', 'aria-checked': String(t.done), 'aria-label': `Mark “${t.title}” ${t.done ? 'not done' : 'done'}` }, icon('check'));
    check.addEventListener('click', () => {
      t.done = !t.done;
      if (t.done) { t.doneAt = Date.now(); if (isCur) state.currentTaskId = null; emit('task-done', t); toast('Task completed', '✓'); }
      save(); render();
    });
    const est = h('select.status-sel', { 'aria-label': `Estimated Pomodoros for “${t.title}”` }, ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => h('option', { value: n, text: `${n}🍅` })));
    est.value = String(t.est);
    est.addEventListener('change', () => { t.est = +est.value; save(); render(); });
    frag.append(h('li.task', { class: (isCur ? 'current ' : '') + (t.done ? 'done' : '') },
      check,
      h('span.task-title', null, t.title),
      h('span.task-count', { class: t.count > t.est ? 'over' : '', title: `${t.count} of ${t.est} Pomodoros done` }, `${t.count}/${t.est}`),
      h('span.task-actions', null,
        t.done ? null : est,
        t.done ? null : h('button.icon-btn.sm', { type: 'button', 'aria-pressed': String(isCur), 'aria-label': isCur ? `“${t.title}” is the current task` : `Set “${t.title}” as current task`, title: 'Set as current task', onclick: () => setCurrent(isCur ? null : t.id) }, icon('target')),
        iconBtn('trash', `Delete “${t.title}”`, () => {
          state.tasks = state.tasks.filter((x) => x !== t);
          if (isCur) state.currentTaskId = null;
          save(); render();
        }))));
  }
  list.replaceChildren(frag);

  const open = state.tasks.filter((t) => !t.done);
  $('#tasksSummary').textContent = state.tasks.length ? `${open.length} open · ${open.reduce((a, t) => a + Math.max(0, t.est - t.count), 0)}🍅 left` : '';

  // "Working on" dropdown in the timer card
  const sel = $('#workingOn');
  sel.replaceChildren(h('option', { value: '', text: '— No task —' }), ...open.map((t) => h('option', { value: t.id, text: `${t.title} (${t.count}/${t.est})` })));
  sel.value = state.currentTaskId && open.some((t) => t.id === state.currentTaskId) ? state.currentTaskId : '';
}

export function initTasks() {
  $('#taskForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#taskInput');
    const title = input.value.trim();
    if (!title) { input.focus(); return; }
    const t = { id: uid(), title: title.slice(0, 140), est: +$('#taskEst').value, count: 0, done: false, createdAt: Date.now() };
    state.tasks.push(t);
    if (!state.currentTaskId) state.currentTaskId = t.id;
    input.value = '';
    save(); render();
  });
  $('#workingOn').addEventListener('change', (e) => setCurrent(e.target.value || null));
  on('pomodoro-complete', () => {
    const t = currentTask();
    if (!t) return;
    t.count++;
    save(); render();
    if (t.count === t.est) toast(`“${t.title}” reached its estimate (${t.est}🍅). Done?`, '✓', { label: 'Mark done', onClick: () => { t.done = true; t.doneAt = Date.now(); state.currentTaskId = null; emit('task-done', t); save(); render(); } });
  });
  on('data-replaced', render);
  render();
}
