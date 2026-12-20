// Timestamped notes and bookmarks for the current video, plus Markdown export.
import { $, $$, h, iconBtn, uid, fmtTime, parseTime, download } from './dom.js';
import { state, save, emit, on, currentVideo, activePlaylist } from './store.js';
import { player } from './player.js';
import { toast } from './ui.js';

let pane = 'notes';
let timeDirty = { notes: false, bm: false };

function noVideo() { toast('Play a video first, then add notes to it.', '!'); }

function renderNotes() {
  const v = currentVideo();
  const list = $('#noteList');
  list.replaceChildren();
  if (!v) { list.append(h('li.empty-hint', null, 'Notes are saved per video. Play a video to start taking notes.')); return; }
  const notes = [...v.notes].sort((a, b) => a.t - b.t);
  if (!notes.length) list.append(h('li.empty-hint', null, 'No notes for this video yet.'));
  for (const n of notes) {
    const text = h('div.note-text', null, n.text);
    const startEdit = () => {
      const ta = h('textarea', { rows: 3, 'aria-label': 'Edit note' });
      ta.value = n.text;
      const saveEdit = () => { const val = ta.value.trim(); if (val) { n.text = val; save(); } renderNotes(); };
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveEdit();
        if (e.key === 'Escape') { e.stopPropagation(); renderNotes(); }
      });
      text.replaceChildren(ta, h('div', { style: { display: 'flex', gap: '6px', marginTop: '6px' } },
        h('button.btn.accent.sm', { type: 'button', onclick: saveEdit }, 'Save'),
        h('button.btn.ghost.sm', { type: 'button', onclick: renderNotes }, 'Cancel')));
      ta.focus();
    };
    list.append(h('li.note-item', null,
      h('button.note-time', { type: 'button', 'aria-label': 'Jump to ' + fmtTime(n.t), onclick: () => player.seek(n.t) }, fmtTime(n.t)),
      text,
      h('span.note-actions', null,
        iconBtn('edit', 'Edit note', startEdit),
        iconBtn('trash', 'Delete note', () => { v.notes = v.notes.filter((x) => x !== n); save(); renderNotes(); emit('library-changed'); }))));
  }
}

function renderBookmarks() {
  const v = currentVideo();
  const list = $('#bmList');
  list.replaceChildren();
  if (!v) { list.append(h('li.empty-hint', null, 'Bookmarks appear as markers on the seek bar. Play a video to add one.')); return; }
  const bms = [...v.bookmarks].sort((a, b) => a.t - b.t);
  if (!bms.length) list.append(h('li.empty-hint', null, 'No bookmarks for this video yet.'));
  for (const b of bms) {
    list.append(h('li.note-item', null,
      h('button.note-time', { type: 'button', 'aria-label': 'Jump to ' + fmtTime(b.t), onclick: () => player.seek(b.t) }, fmtTime(b.t)),
      h('div.note-text', null, b.label),
      h('span.note-actions', null,
        iconBtn('trash', 'Delete bookmark', () => { v.bookmarks = v.bookmarks.filter((x) => x !== b); save(); renderBookmarks(); emit('bookmarks-changed'); }))));
  }
}

function render() { renderNotes(); renderBookmarks(); }

function switchPane(p) {
  pane = p;
  $$('#notesCard [role="tab"]').forEach((t) => { const sel = t.dataset.pane === p; t.setAttribute('aria-selected', String(sel)); t.tabIndex = sel ? 0 : -1; });
  $('#notesPane').hidden = p !== 'notes';
  $('#bmPane').hidden = p !== 'bm';
}

function exportMarkdown() {
  const cur = currentVideo();
  const videos = cur && (cur.notes.length || cur.bookmarks.length) ? [cur] : activePlaylist().videos.filter((v) => v.notes.length || v.bookmarks.length);
  if (!videos.length) { toast('No notes to export yet.', '!'); return; }
  const link = (v, t) => `https://youtu.be/${v.vid}?t=${Math.floor(t)}`;
  const lines = [`# ${videos.length === 1 ? videos[0].title : activePlaylist().name + ' — notes'}`, '', `_Exported from FocusTube on ${new Date().toLocaleString()}_`, ''];
  for (const v of videos) {
    if (videos.length > 1) lines.push(`## ${v.title}`, '');
    lines.push(`<https://www.youtube.com/watch?v=${v.vid}>`, '');
    if (v.notes.length) {
      lines.push('### Notes', '');
      [...v.notes].sort((a, b) => a.t - b.t).forEach((n) => lines.push(`- [${fmtTime(n.t)}](${link(v, n.t)}) ${n.text.replace(/\n/g, '\n  ')}`));
      lines.push('');
    }
    if (v.bookmarks.length) {
      lines.push('### Bookmarks', '');
      [...v.bookmarks].sort((a, b) => a.t - b.t).forEach((b) => lines.push(`- [${fmtTime(b.t)}](${link(v, b.t)}) ${b.label}`));
      lines.push('');
    }
  }
  const name = (videos.length === 1 ? videos[0].title : activePlaylist().name).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 60) || 'notes';
  download(name + '-notes.md', lines.join('\n'), 'text/markdown');
  toast('Notes exported as Markdown', '↓');
}

export function initNotes() {
  $$('#notesCard [role="tab"]').forEach((t) => t.addEventListener('click', () => switchPane(t.dataset.pane)));
  $('#notesCard [role="tablist"]').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const p = pane === 'notes' ? 'bm' : 'notes'; switchPane(p); $(`#notesCard [data-pane="${p}"]`).focus();
  });

  const noteTime = $('#noteTime'), bmTime = $('#bmTime');
  noteTime.addEventListener('input', () => { timeDirty.notes = true; });
  bmTime.addEventListener('input', () => { timeDirty.bm = true; });

  $('#noteForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = currentVideo();
    if (!v) return noVideo();
    const text = $('#noteText').value.trim();
    if (!text) { $('#noteText').focus(); return; }
    const t = parseTime(noteTime.value);
    if (t == null) { toast('Use a time like 1:23 or 1:02:03.', '!'); noteTime.focus(); return; }
    v.notes.push({ id: uid(), t, text });
    $('#noteText').value = '';
    timeDirty.notes = false;
    save(); renderNotes(); emit('note-added'); emit('library-changed');
    toast('Note added at ' + fmtTime(t), '✎');
  });
  $('#noteText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#noteForm').requestSubmit(); });
  $('#noteText').addEventListener('focus', () => { if (!timeDirty.notes && currentVideo()) noteTime.value = fmtTime(player.time()); });

  $('#bmForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = currentVideo();
    if (!v) return noVideo();
    const t = parseTime(bmTime.value);
    if (t == null) { toast('Use a time like 1:23 or 1:02:03.', '!'); bmTime.focus(); return; }
    const label = $('#bmLabel').value.trim() || 'Bookmark ' + (v.bookmarks.length + 1);
    v.bookmarks.push({ id: uid(), t, label: label.slice(0, 80) });
    $('#bmLabel').value = '';
    timeDirty.bm = false;
    save(); renderBookmarks(); emit('bookmarks-changed');
    toast('Bookmarked ' + fmtTime(t), '🔖');
  });

  $('#btnExportNotes').addEventListener('click', exportMarkdown);

  // Keep the time fields following playback until the user edits them
  on('time', ({ t }) => {
    if (!timeDirty.notes && document.activeElement !== noteTime) noteTime.value = fmtTime(t);
    if (!timeDirty.bm && document.activeElement !== bmTime) bmTime.value = fmtTime(t);
  });
  on('current-changed', () => { timeDirty = { notes: false, bm: false }; render(); });
  render();
}
