// Playlists, add bar, video list, tags, search, import/export, share links.
import { $, h, icon, iconBtn, uid, download, readFile, fmtTime } from './dom.js';
import { state, save, emit, on, activePlaylist, findPlaylist, normalizeVideo } from './store.js';
import { playVideo, setStatus, loadYT } from './player.js';
import { toast, confirmDialog, promptDialog } from './ui.js';

const VID_RE = /^[A-Za-z0-9_-]{11}$/;
let search = '';
let activeTags = new Set();
let importing = 0;

/* ---------- URL parsing ---------- */
export function parseToken(tok) {
  tok = tok.trim().replace(/^<|>$/g, '');
  if (!tok) return null;
  if (VID_RE.test(tok)) return { vid: tok };
  if (/^(PL|UU|LL|FL|OL|RD)[A-Za-z0-9_-]{10,}$/.test(tok)) return { list: tok };
  let u;
  try { u = new URL(/^https?:\/\//i.test(tok) ? tok : 'https://' + tok); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let vid = null;
  const list = u.searchParams.get('list');
  if (host === 'youtu.be') vid = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    vid = u.searchParams.get('v');
    const m = u.pathname.match(/^\/(?:shorts|embed|live|v|e)\/([A-Za-z0-9_-]{11})/);
    if (m) vid = m[1];
  } else return null;
  if (vid && !VID_RE.test(vid)) vid = vid.slice(0, 11);
  if (vid && !VID_RE.test(vid)) vid = null;
  if (list && (!vid || u.pathname === '/playlist')) return { list };
  if (vid) return { vid, list: list || null };
  return null;
}
export function parseInput(text) {
  return String(text).split(/[\s,]+/).map(parseToken).filter(Boolean);
}

/* ---------- Titles via oEmbed ---------- */
const titleQueue = [];
let titleActive = 0;
function queueTitle(v) { titleQueue.push(v); pumpTitles(); }
function pumpTitles() {
  while (titleActive < 4 && titleQueue.length) {
    const v = titleQueue.shift();
    titleActive++;
    fetchTitle(v.vid).then((title) => {
      if (title) { v.title = title; v.titleFetched = true; save(); scheduleRender(); }
    }).finally(() => { titleActive--; pumpTitles(); });
  }
}
async function fetchTitle(vid) {
  const watch = encodeURIComponent('https://www.youtube.com/watch?v=' + vid);
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${watch}`);
    if (r.ok) return (await r.json()).title;
  } catch {}
  try {
    const r = await fetch('/api/yt/oembed?id=' + vid);
    if (r.ok) return (await r.json()).title;
  } catch {}
  return null;
}

/* ---------- Adding videos ---------- */
function addVideos(pl, items) {
  const existing = new Set(pl.videos.map((v) => v.vid));
  let added = 0, dup = 0;
  for (const it of items) {
    if (existing.has(it.vid)) { dup++; continue; }
    const v = normalizeVideo({ vid: it.vid, title: it.title, titleFetched: !!it.title });
    pl.videos.push(v);
    existing.add(it.vid);
    added++;
    if (!it.title) queueTitle(v);
  }
  save();
  emit('library-changed');
  return { added, dup };
}

async function handleAdd(text) {
  const parsed = parseInput(text);
  if (!parsed.length) { toast('No YouTube links or IDs found in that text.', '!'); return false; }
  const pl = activePlaylist();
  const vids = parsed.filter((p) => p.vid);
  const lists = parsed.filter((p) => !p.vid && p.list);
  if (vids.length) {
    const wasEmpty = !pl.videos.length;
    const { added, dup } = addVideos(pl, vids);
    toast(`Added ${added} video${added === 1 ? '' : 's'}${dup ? ` (${dup} already in playlist)` : ''}`, '+');
    if (wasEmpty && added && !state.current) playVideo(pl.id, pl.videos[0].uid, { autoplay: false });
    const withList = vids.find((p) => p.list);
    if (withList && !lists.length) toast('This link is part of a playlist.', '≡', { label: 'Import playlist', onClick: () => importPlaylist(withList.list) });
  }
  for (const l of lists) await importPlaylist(l.list);
  return true;
}

export async function importPlaylist(listId) {
  const pl = activePlaylist();
  importing++;
  renderList();
  try {
    let items = null;
    try {
      const r = await fetch('/api/yt/playlist?list=' + encodeURIComponent(listId));
      if (r.ok) items = (await r.json()).items.map((x) => ({ vid: x.id, title: x.title }));
    } catch {}
    if (!items) items = (await iframePlaylist(listId)).map((vid) => ({ vid }));
    if (!items.length) { toast('That playlist looks empty or private.', '!'); return; }
    const wasEmpty = !pl.videos.length;
    const { added, dup } = addVideos(pl, items);
    toast(`Imported ${added} video${added === 1 ? '' : 's'} from the playlist${dup ? ` (${dup} duplicates skipped)` : ''}`, '≡');
    if (wasEmpty && added && !state.current) playVideo(pl.id, pl.videos[0].uid, { autoplay: false });
  } catch (e) {
    toast('Could not import that playlist. Is it public?', '!');
  } finally {
    importing--;
    renderList();
  }
}

/** Fallback without an API key: let a hidden IFrame player load the list and read its IDs. */
async function iframePlaylist(listId) {
  const YT = await loadYT();
  return new Promise((resolve, reject) => {
    const host = h('div');
    $('#ytImporter').append(host);
    let done = false;
    const finish = (ids) => { if (done) return; done = true; try { p.destroy(); } catch {} host.remove(); ids ? resolve(ids) : reject(new Error('timeout')); };
    const p = new YT.Player(host, {
      width: 200, height: 113,
      playerVars: { listType: 'playlist', list: listId, autoplay: 0, mute: 1 },
      events: {
        onReady: () => {
          let tries = 0;
          const iv = setInterval(() => {
            const ids = p.getPlaylist && p.getPlaylist();
            if (ids && ids.length) { clearInterval(iv); finish(ids); }
            else if (++tries > 40) { clearInterval(iv); finish(null); }
          }, 300);
        },
        onError: () => finish(null),
      },
    });
    setTimeout(() => finish(null), 20000);
  });
}

/* ---------- Rendering ---------- */
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderAll(); });
}

function renderAll() { renderHead(); renderTags(); renderList(); }

function renderHead() {
  const sel = $('#plSelect');
  sel.replaceChildren(...state.playlists.map((p) => h('option', { value: p.id, text: `${p.name} (${p.videos.length})` })));
  sel.value = state.activePlaylistId;
  const pl = activePlaylist();
  const name = $('#plName');
  if (document.activeElement !== name) name.value = pl.name;
  const watched = pl.videos.filter((v) => v.status === 'watched').length;
  $('#plCount').textContent = `${pl.videos.length} video${pl.videos.length === 1 ? '' : 's'}${pl.videos.length ? ` · ${watched} watched` : ''}`;
  const loop = $('#plLoop');
  loop.setAttribute('aria-pressed', String(!!pl.loop));
  loop.querySelector('span').textContent = pl.loop ? 'Loop on' : 'Loop off';
}

function renderTags() {
  const pl = activePlaylist();
  const tags = [...new Set(pl.videos.flatMap((v) => v.tags))].sort((a, b) => a.localeCompare(b));
  for (const t of [...activeTags]) if (!tags.includes(t)) activeTags.delete(t);
  const box = $('#tagFilters');
  box.replaceChildren();
  box.hidden = !tags.length;
  if (!tags.length) return;
  box.append(h('button.chip', { type: 'button', 'aria-pressed': String(!activeTags.size), onclick: () => { activeTags.clear(); renderTags(); renderList(); } }, 'All'));
  for (const t of tags) {
    box.append(h('button.chip', {
      type: 'button', 'aria-pressed': String(activeTags.has(t)),
      onclick: () => { activeTags.has(t) ? activeTags.delete(t) : activeTags.add(t); renderTags(); renderList(); },
    }, '#' + t));
  }
}

function skeletonRows(n) {
  return Array.from({ length: n }, () => h('li.skel-row', { 'aria-hidden': 'true' },
    h('div.skel'), h('div.skel-lines', h('div.skel.skel-line', { style: { width: '90%' } }), h('div.skel.skel-line', { style: { width: '60%' } }), h('div.skel.skel-line', { style: { width: '35%' } }))));
}

function renderList() {
  const list = $('#videoList');
  const pl = activePlaylist();
  const q = search.trim().toLowerCase();
  const shown = pl.videos.filter((v) => (!q || v.title.toLowerCase().includes(q)) && [...activeTags].every((t) => v.tags.includes(t)));
  const frag = document.createDocumentFragment();
  if (!pl.videos.length && !importing) {
    frag.append(h('li.empty-hint', null, 'This playlist is empty. Paste a YouTube link above and press Add.'));
  } else if (!shown.length && !importing) {
    frag.append(h('li.empty-hint', null, 'No videos match your search or tags.'));
  }
  shown.forEach((v) => frag.append(videoRow(pl, v)));
  if (importing) frag.append(...skeletonRows(3));
  list.replaceChildren(frag);
  list.setAttribute('aria-busy', String(!!importing));
}

const STATUS_LABEL = { new: 'Not started', progress: 'In progress', watched: 'Watched' };

function videoRow(pl, v) {
  const isCurrent = state.current && state.current.videoUid === v.uid;
  const pct = v.status === 'watched' ? 100 : v.duration ? Math.min(100, (v.position / v.duration) * 100) : 0;
  const play = () => playVideo(pl.id, v.uid);

  const img = h('img', { src: `https://i.ytimg.com/vi/${v.vid}/mqdefault.jpg`, alt: '', loading: 'lazy', decoding: 'async', width: 112, height: 63 });
  const thumb = h('button.thumb.skel-bg', { type: 'button', 'aria-label': 'Play ' + v.title, onclick: play },
    img, h('span.play-ov', null, icon('play')), h('span.bar', { 'aria-hidden': 'true' }, h('i', { style: { width: pct + '%' } })));
  img.addEventListener('load', () => { img.classList.add('loaded'); thumb.classList.remove('skel-bg'); }, { once: true });
  img.addEventListener('error', () => thumb.classList.remove('skel-bg'), { once: true });

  const statusSel = h('select.status-sel', { 'aria-label': 'Status of ' + v.title, class: v.status === 'watched' ? 'watched' : '' },
    ...Object.entries(STATUS_LABEL).map(([k, l]) => h('option', { value: k, text: l })));
  statusSel.value = v.status;
  statusSel.addEventListener('change', () => { if (statusSel.value === 'new') v.position = 0; setStatus(v, statusSel.value); scheduleRender(); });

  const tagsWrap = h('span.video-meta');
  v.tags.forEach((t) => tagsWrap.append(h('span.tag', null, '#' + t,
    h('button', { type: 'button', 'aria-label': `Remove tag ${t}`, onclick: () => { v.tags = v.tags.filter((x) => x !== t); save(); scheduleRender(); } }, icon('x')))));

  const tagBtn = iconBtn('tag', 'Add tag', () => {
    const input = h('input.tag-input', { placeholder: 'tag, Enter', 'aria-label': 'New tag for ' + v.title, maxlength: 30 });
    const commit = () => {
      const vals = input.value.split(',').map((s) => s.trim().replace(/^#/, '').toLowerCase()).filter(Boolean);
      vals.forEach((t) => { if (!v.tags.includes(t)) v.tags.push(t); });
      if (vals.length) save();
      scheduleRender();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') scheduleRender(); });
    input.addEventListener('blur', commit);
    tagBtn.replaceWith(input);
    input.focus();
  });

  const idx = pl.videos.indexOf(v);
  const move = (d) => {
    const j = idx + d;
    if (j < 0 || j >= pl.videos.length) return;
    [pl.videos[idx], pl.videos[j]] = [pl.videos[j], pl.videos[idx]];
    save(); scheduleRender();
  };
  const actions = h('span.video-actions', null,
    tagBtn,
    iconBtn('up', 'Move up', () => move(-1)),
    iconBtn('down', 'Move down', () => move(1)),
    iconBtn('trash', 'Remove from playlist', async () => {
      const notes = v.notes.length + v.bookmarks.length;
      if (notes && !(await confirmDialog('Remove video?', `“${v.title}” has ${notes} notes/bookmarks that will be deleted too.`, 'Remove'))) return;
      pl.videos = pl.videos.filter((x) => x !== v);
      if (state.current && state.current.videoUid === v.uid) { state.current = null; emit('current-changed', null); }
      save(); emit('library-changed');
      toast('Video removed', '−');
    }));

  const extra = [];
  if (v.position > 0 && v.status === 'progress') extra.push(h('span.muted.small', null, fmtTime(v.position) + (v.duration ? ' / ' + fmtTime(v.duration) : '')));
  if (v.notes.length) extra.push(h('span.muted.small', null, `${v.notes.length} note${v.notes.length === 1 ? '' : 's'}`));

  return h('li.video', { class: isCurrent ? 'active' : '', 'aria-current': isCurrent ? 'true' : null, 'data-uid': v.uid },
    thumb,
    h('div.video-info', null,
      h('button.video-title', { type: 'button', onclick: play, title: v.title }, v.title),
      h('div.video-meta', null, statusSel, ...extra, actions),
      v.tags.length ? tagsWrap : null));
}

/* ---------- Share links ---------- */
function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
export function shareLink(pl) {
  const payload = { n: pl.name, v: pl.videos.map((v) => [v.vid, v.title.slice(0, 90)]) };
  return location.origin + location.pathname + '#share=' + b64urlEncode(JSON.stringify(payload));
}
export function importFromHash() {
  const m = location.hash.match(/^#share=(.+)$/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const data = JSON.parse(b64urlDecode(m[1]));
    const videos = (data.v || []).map(([vid, title]) => normalizeVideo({ vid, title, titleFetched: !!title })).filter(Boolean);
    if (!videos.length) throw new Error('empty');
    const pl = { id: uid(), name: String(data.n || 'Shared playlist').slice(0, 80) + ' (shared)', videos, loop: false, createdAt: Date.now() };
    state.playlists.push(pl);
    state.activePlaylistId = pl.id;
    save(true);
    emit('library-changed');
    toast(`Imported shared playlist “${pl.name}” with ${videos.length} videos`, '≡');
  } catch { toast('That share link is invalid or damaged.', '!'); }
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { await promptDialog('Copy this link', 'Your browser blocked clipboard access. Copy the link below.', text); return false; }
}

/* ---------- Import / export ---------- */
function exportPlaylist(pl) {
  const data = { type: 'focustube-playlist', version: 1, exportedAt: new Date().toISOString(), playlist: { name: pl.name, loop: !!pl.loop, videos: pl.videos } };
  download(pl.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.focustube.json', JSON.stringify(data, null, 2));
  toast('Playlist exported', '↓');
}
async function importPlaylistFile(file) {
  try {
    const data = JSON.parse(await readFile(file));
    let lists = [];
    if (data.type === 'focustube-playlist' && data.playlist) lists = [data.playlist];
    else if (Array.isArray(data.playlists)) lists = data.playlists;
    else if (data.data && Array.isArray(data.data.playlists)) lists = data.data.playlists;
    else if (Array.isArray(data)) lists = [{ name: file.name.replace(/\.json$/i, ''), videos: data }];
    let count = 0;
    for (const l of lists) {
      const videos = (l.videos || []).map((v) => normalizeVideo({ ...v, uid: undefined })).filter(Boolean);
      const pl = { id: uid(), name: String(l.name || 'Imported').slice(0, 80), videos, loop: !!l.loop, createdAt: Date.now() };
      state.playlists.push(pl);
      state.activePlaylistId = pl.id;
      count += videos.length;
    }
    if (!lists.length) throw new Error('none');
    save(); emit('library-changed');
    toast(`Imported ${lists.length} playlist${lists.length === 1 ? '' : 's'} (${count} videos)`, '↑');
  } catch { toast('That file is not a FocusTube playlist export.', '!'); }
}

/* ---------- init ---------- */
export function initLibrary() {
  const form = $('#addForm'), input = $('#addInput');
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight + 2, 160) + 'px'; };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value;
    if (!text.trim()) { input.focus(); return; }
    if (await handleAdd(text)) { input.value = ''; grow(); }
  });

  $('#plSelect').addEventListener('change', (e) => { state.activePlaylistId = e.target.value; activeTags.clear(); save(); renderAll(); });
  $('#plName').addEventListener('change', (e) => {
    const pl = activePlaylist(); const name = e.target.value.trim();
    if (name) { pl.name = name.slice(0, 80); save(); renderHead(); } else e.target.value = pl.name;
  });
  $('#plNew').addEventListener('click', async () => {
    const name = await promptDialog('New playlist', 'Give your playlist a name.', 'Playlist ' + (state.playlists.length + 1), true);
    if (!name) return;
    const pl = { id: uid(), name: name.slice(0, 80), videos: [], loop: false, createdAt: Date.now() };
    state.playlists.push(pl); state.activePlaylistId = pl.id; save(); renderAll();
    toast('Playlist created', '+');
  });
  $('#plDelete').addEventListener('click', async () => {
    const pl = activePlaylist();
    if (!(await confirmDialog('Delete playlist?', `“${pl.name}” and its ${pl.videos.length} videos (with their notes) will be deleted. Focus stats are kept.`, 'Delete'))) return;
    state.playlists = state.playlists.filter((p) => p !== pl);
    if (!state.playlists.length) state.playlists.push({ id: uid(), name: 'My Playlist', videos: [], loop: false, createdAt: Date.now() });
    if (state.current && state.current.playlistId === pl.id) { state.current = null; emit('current-changed', null); }
    state.activePlaylistId = state.playlists[0].id;
    save(); emit('library-changed');
    toast('Playlist deleted', '−');
  });
  $('#plShuffle').addEventListener('click', () => {
    const v = activePlaylist().videos;
    for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; }
    save(); renderList(); toast('Playlist shuffled', '⤨');
  });
  $('#plLoop').addEventListener('click', () => { const pl = activePlaylist(); pl.loop = !pl.loop; save(); renderHead(); toast(pl.loop ? 'Loop on' : 'Loop off', '↻'); });
  $('#plExport').addEventListener('click', () => exportPlaylist(activePlaylist()));
  $('#plImport').addEventListener('click', () => $('#plImportFile').click());
  $('#plImportFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importPlaylistFile(f); e.target.value = ''; });
  $('#plShare').addEventListener('click', async () => {
    const pl = activePlaylist();
    if (!pl.videos.length) { toast('Add some videos before sharing.', '!'); return; }
    if (await copyText(shareLink(pl))) toast('Share link copied to clipboard', '🔗');
  });
  $('#plSearch').addEventListener('input', (e) => { search = e.target.value; renderList(); });

  on('library-changed', scheduleRender);
  on('current-changed', scheduleRender);
  let lastProgressRender = 0;
  on('progress', () => { if (Date.now() - lastProgressRender > 4000) { lastProgressRender = Date.now(); scheduleRender(); } });

  // Brief skeleton on first paint, then the real list
  $('#videoList').replaceChildren(...skeletonRows(Math.min(3, Math.max(1, activePlaylist().videos.length))));
  setTimeout(renderAll, 120);

  // Fetch any titles that never resolved
  state.playlists.forEach((p) => p.videos.forEach((v) => { if (!v.titleFetched) queueTitle(v); }));
}
