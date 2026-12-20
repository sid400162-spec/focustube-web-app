// Central state, persisted to localStorage under a versioned key, plus a tiny event bus.
import { uid } from './dom.js';

export const STORAGE_KEY = 'focustube:data:v1';
export const VERSION = 1;

function defaults() {
  const plId = uid();
  return {
    version: VERSION,
    playlists: [{ id: plId, name: 'My Playlist', videos: [], loop: false, createdAt: Date.now() }],
    activePlaylistId: plId,
    current: null, // { playlistId, videoUid }
    settings: {
      focus: 25, short: 5, long: 15, longEvery: 4, goal: 8,
      autoStart: true, strict: false, speed: 1,
      customPresets: [], // [{ id, focus, short, long }]
    },
    timer: { mode: 'focus', running: false, endsAt: 0, remainingMs: 25 * 60000, totalMs: 25 * 60000, cycle: 0, startedAt: 0 },
    tasks: [],
    currentTaskId: null,
    sessions: [], // { id, start, end, minutes, completed, taskId, taskTitle, playlistId, playlistName, videoTitle }
    badges: {}, // id -> unlockedAt
    goalCelebrated: null, // day key
    onboarded: false,
    sounds: { rain: 0.5, cafe: 0.5, white: 0.35 },
  };
}

function migrate(data) {
  const d = defaults();
  if (!data || typeof data !== 'object') return d;
  const out = { ...d, ...data };
  out.settings = { ...d.settings, ...(data.settings || {}) };
  out.timer = { ...d.timer, ...(data.timer || {}) };
  out.sounds = { ...d.sounds, ...(data.sounds || {}) };
  if (!Array.isArray(out.playlists) || !out.playlists.length) { out.playlists = d.playlists; out.activePlaylistId = d.activePlaylistId; }
  out.playlists.forEach((p) => { p.videos = Array.isArray(p.videos) ? p.videos.map(normalizeVideo).filter(Boolean) : []; p.id = p.id || uid(); p.name = String(p.name || 'Playlist'); });
  if (!out.playlists.some((p) => p.id === out.activePlaylistId)) out.activePlaylistId = out.playlists[0].id;
  ['tasks', 'sessions'].forEach((k) => { if (!Array.isArray(out[k])) out[k] = []; });
  if (typeof out.badges !== 'object' || !out.badges) out.badges = {};
  out.version = VERSION;
  return out;
}

export function normalizeVideo(v) {
  if (!v || !/^[A-Za-z0-9_-]{11}$/.test(v.vid || '')) return null;
  return {
    uid: v.uid || uid(), vid: v.vid, title: String(v.title || 'YouTube video ' + v.vid),
    status: ['new', 'progress', 'watched'].includes(v.status) ? v.status : 'new',
    position: +v.position || 0, duration: +v.duration || 0,
    tags: Array.isArray(v.tags) ? v.tags.map(String).slice(0, 20) : [],
    notes: Array.isArray(v.notes) ? v.notes.filter((n) => n && typeof n.text === 'string').map((n) => ({ id: n.id || uid(), t: +n.t || 0, text: n.text })) : [],
    bookmarks: Array.isArray(v.bookmarks) ? v.bookmarks.filter(Boolean).map((b) => ({ id: b.id || uid(), t: +b.t || 0, label: String(b.label || 'Bookmark') })) : [],
    addedAt: +v.addedAt || Date.now(),
    titleFetched: !!v.titleFetched,
  };
}

function load() {
  try { return migrate(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); }
  catch { return defaults(); }
}

export const state = load();

let saveTimer = 0;
export function save(immediate = false) {
  clearTimeout(saveTimer);
  const write = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch (e) { emit('toast', { text: 'Could not save — browser storage is full.', icon: '!' }); }
  };
  if (immediate) write(); else saveTimer = setTimeout(write, 250);
}
window.addEventListener('pagehide', () => save(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) save(true); });

/** Replace everything (import all). */
export function replaceAll(data) {
  const fresh = migrate(data);
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, fresh);
  save(true);
}

/* ---------- event bus ---------- */
const handlers = new Map();
export function on(evt, fn) { if (!handlers.has(evt)) handlers.set(evt, new Set()); handlers.get(evt).add(fn); return () => handlers.get(evt).delete(fn); }
export function emit(evt, payload) { (handlers.get(evt) || []).forEach((fn) => { try { fn(payload); } catch (e) { console.error(evt, e); } }); }

/* ---------- selectors ---------- */
export const activePlaylist = () => state.playlists.find((p) => p.id === state.activePlaylistId) || state.playlists[0];
export const findPlaylist = (id) => state.playlists.find((p) => p.id === id);
export function currentVideo() {
  if (!state.current) return null;
  const pl = findPlaylist(state.current.playlistId);
  return pl ? pl.videos.find((v) => v.uid === state.current.videoUid) || null : null;
}
export const currentPlaylist = () => (state.current ? findPlaylist(state.current.playlistId) : null);
export const currentTask = () => state.tasks.find((t) => t.id === state.currentTaskId) || null;
