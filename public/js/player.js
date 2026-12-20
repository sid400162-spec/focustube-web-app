// YouTube IFrame player, seek bar, A-B loop, resume, status tracking and mini player.
import { $, fmtTime, setRangeFill, h, clamp } from './dom.js';
import { state, save, emit, on, currentVideo, currentPlaylist, findPlaylist } from './store.js';

let apiPromise = null;
export function loadYT() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev && prev(); resolve(window.YT); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => { apiPromise = null; reject(new Error('YouTube API failed to load')); };
      document.head.append(s);
    });
  }
  return apiPromise;
}

let yt = null;          // YT.Player
let ready = false;
let pendingLoad = null; // { vid, start, autoplay }
let seeking = false;
let ab = { a: null, b: null };
let lastSave = 0;
let pollId = 0;
let playing = false;

const els = {};

export const player = {
  get ready() { return ready; },
  get playing() { return playing; },
  time() { try { return ready ? yt.getCurrentTime() || 0 : 0; } catch { return 0; } },
  duration() { try { return ready ? yt.getDuration() || 0 : 0; } catch { return 0; } },
  seek(t) {
    if (!ready || !currentVideo()) return;
    const d = player.duration();
    yt.seekTo(clamp(t, 0, d || t), true);
    tick();
  },
  skip(delta) { if (currentVideo()) player.seek(player.time() + delta); },
  toggle() {
    if (!ready || !currentVideo()) return;
    const s = yt.getPlayerState();
    if (s === 1 || s === 3) yt.pauseVideo(); else yt.playVideo();
  },
  pause() { try { ready && yt.pauseVideo(); } catch {} },
  setSpeed(r) { state.settings.speed = r; save(); try { ready && yt.setPlaybackRate(r); } catch {} },
  play: playVideo,
  next, prev,
};

/** Play a video (by uid) from a playlist. */
export async function playVideo(playlistId, videoUid, { autoplay = true } = {}) {
  const pl = findPlaylist(playlistId);
  const v = pl && pl.videos.find((x) => x.uid === videoUid);
  if (!v) return;
  saveProgress(true);
  state.current = { playlistId, videoUid };
  ab = { a: null, b: null };
  renderAB();
  save();
  const start = v.status !== 'watched' && v.position > 5 && (!v.duration || v.position < v.duration - 8) ? Math.floor(v.position) : 0;
  if (start) emit('toast', { text: 'Resuming at ' + fmtTime(start), icon: '↻' });
  pendingLoad = { vid: v.vid, start, autoplay };
  emit('current-changed', v);
  renderNow();
  try { await ensurePlayer(); } catch { emit('toast', { text: 'Could not load the YouTube player. Check your connection.', icon: '!' }); return; }
  flushLoad();
  renderNow();
}

function flushLoad() {
  if (!ready || !pendingLoad) return;
  const { vid, start, autoplay } = pendingLoad;
  pendingLoad = null;
  if (autoplay) yt.loadVideoById({ videoId: vid, startSeconds: start });
  else yt.cueVideoById({ videoId: vid, startSeconds: start });
  try { yt.setPlaybackRate(state.settings.speed || 1); } catch {}
}

async function ensurePlayer() {
  if (yt) return;
  const YT = await loadYT();
  if (yt) return;
  await new Promise((resolve) => {
    yt = new YT.Player('ytPlayer', {
      width: '100%', height: '100%',
      playerVars: { rel: 0, modestbranding: 1, playsinline: 1, enablejsapi: 1, origin: location.origin },
      events: {
        onReady: () => { ready = true; $('#playerEmpty').hidden = true; resolve(); startPolling(); },
        onStateChange: onStateChange,
        onError: (e) => {
          const msg = e.data === 101 || e.data === 150 ? 'The owner does not allow this video to be embedded. Use “Open on YouTube”.' : 'This video could not be played.';
          emit('toast', { text: msg, icon: '!' });
        },
      },
    });
  });
}

function onStateChange(e) {
  const v = currentVideo();
  playing = e.data === 1;
  renderPlayIcon();
  emit('playstate', playing);
  if (e.data === 1 && v) {
    try { yt.setPlaybackRate(state.settings.speed || 1); } catch {}
    // Use the title from the player if oEmbed has not resolved yet
    const data = yt.getVideoData && yt.getVideoData();
    if (data && data.title && !v.titleFetched) { v.title = data.title; v.titleFetched = true; save(); emit('library-changed'); renderNow(); }
  }
  if (e.data === 2) saveProgress(true);
  if (e.data === 0 && v) { // ended
    v.position = 0;
    setStatus(v, 'watched');
    save();
    next(true);
  }
}

function startPolling() {
  clearInterval(pollId);
  pollId = setInterval(tick, 500);
}

function tick() {
  const v = currentVideo();
  if (!ready || !v) return;
  const t = player.time(), d = player.duration();
  if (d && Math.abs(v.duration - d) > 1) v.duration = d;
  if (playing) {
    v.position = t;
    if (v.status === 'new' && t > 5) setStatus(v, 'progress');
    if (d && t / d >= 0.92 && v.status !== 'watched') setStatus(v, 'watched');
    if (ab.a != null && ab.b != null && t >= ab.b) yt.seekTo(ab.a, true);
    if (Date.now() - lastSave > 5000) saveProgress();
  }
  if (!seeking) {
    els.seek.value = d ? Math.round((t / d) * 1000) : 0;
    setRangeFill(els.seek);
  }
  els.cur.textContent = fmtTime(t);
  els.dur.textContent = fmtTime(d);
  emit('time', { t, d });
}

function saveProgress(force) {
  const v = currentVideo();
  if (!v || !ready) return;
  if (playing || force) { const t = player.time(); if (t) v.position = t; }
  lastSave = Date.now();
  save();
  emit('progress', v);
}

export function setStatus(v, status) {
  if (v.status === status) return;
  v.status = status;
  if (status === 'watched') emit('video-watched', v);
  save();
  emit('library-changed');
  if (v === currentVideo()) els.status.value = status;
}

export function next(auto = false) {
  const pl = currentPlaylist();
  const v = currentVideo();
  if (!pl || !v || !pl.videos.length) return;
  let i = pl.videos.indexOf(v) + 1;
  if (i >= pl.videos.length) {
    if (!pl.loop) { if (auto) emit('toast', { text: 'End of playlist', icon: '✓' }); return; }
    i = 0;
  }
  playVideo(pl.id, pl.videos[i].uid);
}
export function prev() {
  const pl = currentPlaylist();
  const v = currentVideo();
  if (!pl || !v) return;
  if (player.time() > 5) { player.seek(0); return; }
  let i = pl.videos.indexOf(v) - 1;
  if (i < 0) i = pl.loop ? pl.videos.length - 1 : 0;
  playVideo(pl.id, pl.videos[i].uid);
}

/* ---------- rendering ---------- */
function renderPlayIcon() {
  const use = els.playPause.querySelector('use');
  use.setAttribute('href', playing ? '#i-pause' : '#i-play');
  els.playPause.setAttribute('aria-label', playing ? 'Pause (K)' : 'Play (K)');
}

export function renderNow() {
  const v = currentVideo();
  const has = !!v;
  els.title.textContent = has ? v.title : 'Nothing playing';
  els.title.classList.toggle('empty', !has);
  els.title.title = has ? v.title : '';
  $('#miniTitle').textContent = has ? v.title : 'Mini player';
  els.openYT.href = has ? `https://www.youtube.com/watch?v=${v.vid}&t=${Math.floor(player.time() || v.position || 0)}s` : 'https://www.youtube.com';
  els.openYT.setAttribute('aria-disabled', String(!has));
  els.seek.disabled = !has;
  els.status.disabled = !has;
  if (has) els.status.value = v.status;
  ['#btnPrev', '#btnNext', '#btnPlayPause', '#btnBack10', '#btnFwd10', '#btnA', '#btnB'].forEach((s) => { $(s).disabled = !has; });
  if (!has) { els.cur.textContent = '0:00'; els.dur.textContent = '0:00'; els.seek.value = 0; setRangeFill(els.seek); }
  renderMarkers();
  updateMini();
}

export function renderMarkers() {
  const v = currentVideo();
  const box = els.markers;
  box.replaceChildren();
  const d = (v && (v.duration || player.duration())) || 0;
  if (!v || !d) return;
  for (const b of v.bookmarks) {
    box.append(h('button.seek-marker', {
      type: 'button', style: { left: (b.t / d) * 100 + '%' },
      'aria-label': 'Bookmark: ' + b.label + ' at ' + fmtTime(b.t), title: b.label + ' · ' + fmtTime(b.t),
      onclick: () => player.seek(b.t),
    }));
  }
}

function renderAB() {
  const band = $('#seekAB');
  const d = player.duration();
  $('#btnA').setAttribute('aria-pressed', String(ab.a != null));
  $('#btnB').setAttribute('aria-pressed', String(ab.b != null));
  $('#btnA').textContent = ab.a != null ? 'A ' + fmtTime(ab.a) : 'A';
  $('#btnB').textContent = ab.b != null ? 'B ' + fmtTime(ab.b) : 'B';
  $('#btnABClear').hidden = ab.a == null && ab.b == null;
  if (ab.a != null && d) {
    const end = ab.b != null ? ab.b : ab.a;
    band.hidden = false;
    band.style.left = (ab.a / d) * 100 + '%';
    band.style.width = Math.max(0.5, ((end - ab.a) / d) * 100) + '%';
  } else band.hidden = true;
}

/* ---------- Mini player ---------- */
let slotVisible = true, miniDismissed = false, view = 'watch', focusMode = false, miniPos = null;
function updateMini() {
  const shell = $('#playerShell'), slot = $('#playerSlot');
  const has = !!currentVideo() && ready;
  const want = has && !miniDismissed && !focusMode && (view === 'stats' || !slotVisible);
  const was = shell.classList.contains('mini');
  if (want === was) return;
  shell.classList.toggle('mini', want);
  slot.classList.toggle('has-mini', want);
  if (want && miniPos) { shell.style.left = miniPos.x + 'px'; shell.style.top = miniPos.y + 'px'; shell.style.right = 'auto'; shell.style.bottom = 'auto'; }
  if (!want) { shell.style.left = shell.style.top = shell.style.right = shell.style.bottom = ''; }
}

function initMini() {
  const slot = $('#playerSlot'), shell = $('#playerShell'), bar = $('#miniBar');
  new IntersectionObserver(([en]) => {
    slotVisible = en.isIntersecting;
    if (slotVisible) miniDismissed = false;
    updateMini();
  }, { threshold: 0.25 }).observe(slot);

  on('view', (v) => { view = v; if (v === 'stats') miniDismissed = false; updateMini(); });
  on('focus-mode', (f) => { focusMode = f; updateMini(); });

  $('#miniClose').addEventListener('click', () => { miniDismissed = true; player.pause(); updateMini(); });
  $('#miniExpand').addEventListener('click', () => {
    emit('go-view', 'watch');
    requestAnimationFrame(() => slot.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  });

  let drag = null;
  bar.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = shell.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    shell.classList.add('dragging');
    bar.setPointerCapture(e.pointerId);
  });
  bar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = shell.getBoundingClientRect();
    const x = clamp(e.clientX - drag.dx, 4, innerWidth - r.width - 4);
    const y = clamp(e.clientY - drag.dy, 4, innerHeight - r.height - 4);
    miniPos = { x, y };
    Object.assign(shell.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
  });
  const end = () => { drag = null; shell.classList.remove('dragging'); };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
  addEventListener('resize', () => {
    if (!miniPos || !shell.classList.contains('mini')) return;
    const r = shell.getBoundingClientRect();
    miniPos = { x: clamp(miniPos.x, 4, innerWidth - r.width - 4), y: clamp(miniPos.y, 4, innerHeight - r.height - 4) };
    Object.assign(shell.style, { left: miniPos.x + 'px', top: miniPos.y + 'px' });
  });
}

/* ---------- init ---------- */
export function initPlayer() {
  els.seek = $('#seekBar'); els.cur = $('#timeCur'); els.dur = $('#timeDur');
  els.title = $('#nowTitle'); els.openYT = $('#openYT'); els.status = $('#statusSel');
  els.playPause = $('#btnPlayPause'); els.markers = $('#seekMarkers');

  els.seek.addEventListener('input', () => {
    seeking = true;
    setRangeFill(els.seek);
    els.cur.textContent = fmtTime((els.seek.value / 1000) * player.duration());
  });
  els.seek.addEventListener('change', () => { seeking = false; player.seek((els.seek.value / 1000) * player.duration()); });

  $('#btnPrev').addEventListener('click', prev);
  $('#btnNext').addEventListener('click', () => next());
  els.playPause.addEventListener('click', player.toggle);
  $('#btnBack10').addEventListener('click', () => player.skip(-10));
  $('#btnFwd10').addEventListener('click', () => player.skip(10));
  els.openYT.addEventListener('click', (e) => {
    if (!currentVideo()) { e.preventDefault(); return; }
    player.pause();
    els.openYT.href = `https://www.youtube.com/watch?v=${currentVideo().vid}&t=${Math.floor(player.time())}s`;
  });

  const speed = $('#speedSel');
  speed.value = String(state.settings.speed || 1);
  speed.addEventListener('change', () => { player.setSpeed(+speed.value); emit('toast', { text: 'Speed ' + speed.value + '×', icon: '⏩' }); });

  $('#btnA').addEventListener('click', () => {
    if (!currentVideo()) return;
    ab.a = player.time(); if (ab.b != null && ab.b <= ab.a) ab.b = null;
    renderAB(); emit('toast', { text: 'Loop start set at ' + fmtTime(ab.a), icon: 'A' });
  });
  $('#btnB').addEventListener('click', () => {
    if (!currentVideo()) return;
    const t = player.time();
    if (ab.a == null || t <= ab.a + 0.5) { emit('toast', { text: 'Set point A first, then B after it.', icon: '!' }); return; }
    ab.b = t; renderAB(); emit('toast', { text: 'Looping ' + fmtTime(ab.a) + ' – ' + fmtTime(ab.b), icon: '↻' });
  });
  $('#btnABClear').addEventListener('click', () => { ab = { a: null, b: null }; renderAB(); });

  els.status.addEventListener('change', () => { const v = currentVideo(); if (v) { setStatus(v, els.status.value); if (els.status.value === 'new') { v.position = 0; save(); emit('library-changed'); } } });

  on('bookmarks-changed', renderMarkers);
  on('time', ({ d }) => { if (d && !els.markers.childElementCount && currentVideo()?.bookmarks.length) renderMarkers(); });
  on('progress', () => { if (currentVideo()) els.openYT.href = `https://www.youtube.com/watch?v=${currentVideo().vid}&t=${Math.floor(player.time())}s`; });

  initMini();
  renderNow();

  // Restore last video (cued, not autoplayed)
  const v = currentVideo();
  if (v) playVideo(state.current.playlistId, v.uid, { autoplay: false });
}
