/* FocusTube theme core — classic (non-module) script loaded in <head> so the
   saved theme is applied before first paint (no flash). Exposes window.FTTheme. */
(function () {
  'use strict';
  var KEY = 'focustube:theme:v1';

  var PRESETS = {
    dark:     { name: 'Dark',          bg: '#0d0f12', surface: '#ffffff', text: '#e8eaed', alpha: 0.06, tint: '#3b2f7a', shift: -38, gradA: '#0d0f12', gradB: '#151821' },
    midnight: { name: 'Midnight blue', bg: '#0a1022', surface: '#c9d6ff', text: '#e6ebf5', alpha: 0.07, tint: '#1d3a8a', shift: 60,  gradA: '#081026', gradB: '#101a3a' },
    forest:   { name: 'Forest',        bg: '#0b1410', surface: '#e6fff0', text: '#e4efe8', alpha: 0.06, tint: '#1f6e48', shift: 45,  gradA: '#08120d', gradB: '#11241a' },
    plum:     { name: 'Plum',          bg: '#150d18', surface: '#ffe8ff', text: '#f0e6f3', alpha: 0.06, tint: '#6d2a85', shift: -55, gradA: '#120a16', gradB: '#231229' },
    charcoal: { name: 'Charcoal',      bg: '#1b1c1f', surface: '#ffffff', text: '#ececee', alpha: 0.07, tint: '#454b57', shift: 25,  gradA: '#18191c', gradB: '#232529' },
    light:    { name: 'Light',         bg: '#eef0f4', surface: '#ffffff', text: '#17191d', alpha: 0.62, tint: '#b9c6f5', shift: 40,  gradA: '#f3f4f8', gradB: '#e4e8f0' }
  };
  var ACCENTS = ['#ff5a4d', '#ff8a3d', '#f5c542', '#3ecf8e', '#2bb8d6', '#5b8cff', '#9b6bff', '#ff5fa2'];
  var DEFAULTS = { preset: 'dark', accent: '#ff5a4d', bg: null, surface: null, text: null, glass: true, blur: 16, alpha: null };

  /* ---------- colour maths ---------- */
  function hexToRgb(h) {
    h = String(h || '').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    if (isNaN(n) || h.length !== 6) return [0, 0, 0];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(c) {
    return '#' + c.map(function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }).join('');
  }
  function mix(a, b, t) { // t = weight of b
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  function lum(c) {
    var a = c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  function contrast(a, b) {
    var l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function rgbToHsl(c) {
    var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    function f(p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
    if (s === 0) return [l * 255, l * 255, l * 255];
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
  }
  function rotate(c, deg) { var h = rgbToHsl(c); return hslToRgb(h[0] + deg, h[1], h[2]); }
  function rgba(c, a) { return 'rgba(' + c.map(Math.round).join(',') + ',' + a + ')'; }

  /* ---------- environment ---------- */
  function mq(q) { try { return window.matchMedia(q).matches; } catch (e) { return false; } }
  function lowPower() {
    var n = navigator, c = n.connection;
    return (n.hardwareConcurrency && n.hardwareConcurrency <= 4) || (n.deviceMemory && n.deviceMemory <= 4) || !!(c && c.saveData);
  }

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && typeof s === 'object') { var o = {}; for (var k in DEFAULTS) o[k] = k in s ? s[k] : DEFAULTS[k]; return o; }
    } catch (e) {}
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }

  function resolvePreset(id) {
    if (id === 'system') return mq('(prefers-color-scheme: light)') ? 'light' : 'dark';
    return PRESETS[id] ? id : 'dark';
  }

  /* Compute every CSS variable plus contrast warnings from a theme state. */
  function compute(s) {
    var pid = resolvePreset(s.preset), p = PRESETS[pid];
    var bg = hexToRgb(s.bg || p.bg), surf = hexToRgb(s.surface || p.surface), text = hexToRgb(s.text || p.text);
    var accent = hexToRgb(s.accent || DEFAULTS.accent);
    var alpha = s.alpha == null ? p.alpha : +s.alpha;
    var dark = lum(bg) < 0.4;
    var reducedT = mq('(prefers-reduced-transparency: reduce)');
    var solid = !s.glass || reducedT;
    var blur = Math.max(0, Math.min(30, +s.blur || 0));
    if (lowPower()) blur = Math.min(blur, 8);

    var card = mix(bg, surf, Math.max(alpha, dark ? 0.06 : 0.55));
    var cardGlass = mix(bg, surf, alpha);
    var blob1 = accent, blob2 = rotate(accent, p.shift), blob3 = hexToRgb(p.tint);
    var blobBehind = mix(cardGlass, blob1, dark ? 0.16 : 0.12); // worst case: card over a blob
    var effective = solid ? [card] : [cardGlass, blobBehind];

    var minText = Math.min.apply(null, effective.map(function (c) { return contrast(text, c); }));
    // Muted text: as far from text as possible while keeping 4.5:1
    var muted = text, t;
    for (t = 0.55; t >= 0; t -= 0.05) {
      var m = mix(text, solid ? card : cardGlass, t), ok = true;
      for (var i = 0; i < effective.length; i++) if (contrast(m, effective[i]) < 4.6) ok = false;
      if (ok) { muted = m; break; }
    }
    // Text on accent buttons
    var onAccent = contrast([255, 255, 255], accent) >= contrast([16, 16, 18], accent) ? [255, 255, 255] : [16, 16, 18];
    var onAccentC = contrast(onAccent, accent);
    // Accent used as text/links: nudge toward text colour until readable
    var accentText = accent;
    for (t = 0; t <= 1; t += 0.1) {
      accentText = mix(accent, text, t);
      if (contrast(accentText, effective[0]) >= 4.5) break;
    }

    var warnings = [];
    if (minText < 4.5) warnings.push('Text contrast on cards is ' + minText.toFixed(1) + ':1 (needs 4.5:1). Pick a lighter text or darker background, or raise transparency.');
    if (onAccentC < 4.5) warnings.push('Text on accent buttons is only ' + onAccentC.toFixed(1) + ':1. Try a darker or lighter accent.');
    if (contrast(accent, bg) < 3) warnings.push('Accent is hard to see against the background (' + contrast(accent, bg).toFixed(1) + ':1).');

    var b = s.glass ? Math.min(alpha + (dark ? 0.06 : 0.2), 0.95) : 1;
    var vars = {
      '--bg': rgbToHex(bg),
      '--grad-a': s.bg ? rgbToHex(bg) : p.gradA,
      '--grad-b': s.bg ? rgbToHex(mix(bg, surf, dark ? 0.05 : 0.08)) : p.gradB,
      '--surface': solid ? rgbToHex(card) : rgba(surf, alpha),
      '--surface-solid': rgbToHex(card),
      '--surface-strong': solid ? rgbToHex(mix(card, surf, dark ? 0.05 : 0.5)) : rgba(surf, b),
      '--surface-hover': rgba(text, dark ? 0.07 : 0.06),
      '--border': dark ? 'rgba(255,255,255,0.10)' : 'rgba(20,24,34,0.12)',
      '--border-strong': dark ? 'rgba(255,255,255,0.18)' : 'rgba(20,24,34,0.22)',
      '--highlight': dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.75)',
      '--shadow': dark ? '0 10px 30px rgba(0,0,0,0.35)' : '0 10px 30px rgba(30,40,70,0.12)',
      '--text': rgbToHex(text),
      '--muted': rgbToHex(muted),
      '--accent': rgbToHex(accent),
      '--accent-contrast': rgbToHex(onAccent),
      '--accent-text': rgbToHex(accentText),
      '--glass-alpha': String(alpha),
      '--glass-blur': (solid ? 0 : blur) + 'px',
      '--blob-1': rgbToHex(blob1),
      '--blob-2': rgbToHex(blob2),
      '--blob-3': rgbToHex(blob3),
      '--blob-opacity': dark ? '0.42' : '0.5'
    };
    return { vars: vars, warnings: warnings, dark: dark, solid: solid, preset: pid, bgHex: rgbToHex(bg), alpha: alpha };
  }

  function apply(s) {
    var r = compute(s), root = document.documentElement;
    for (var k in r.vars) root.style.setProperty(k, r.vars[k]);
    root.classList.toggle('solid', r.solid);
    root.classList.toggle('low-power', !!lowPower());
    root.setAttribute('data-scheme', r.dark ? 'dark' : 'light');
    root.style.colorScheme = r.dark ? 'dark' : 'light';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', r.bgHex);
    return r;
  }

  var state = load();
  apply(state);

  window.FTTheme = {
    KEY: KEY, PRESETS: PRESETS, ACCENTS: ACCENTS, DEFAULTS: DEFAULTS,
    get: function () { return state; },
    set: function (patch) { for (var k in patch) state[k] = patch[k]; save(state); return apply(state); },
    reset: function () { state = JSON.parse(JSON.stringify(DEFAULTS)); save(state); return apply(state); },
    replace: function (s) { state = load(); for (var k in s) if (k in DEFAULTS) state[k] = s[k]; save(state); return apply(state); },
    refresh: function () { return apply(state); },
    compute: compute, resolvePreset: resolvePreset, hexToRgb: hexToRgb, rgbToHex: rgbToHex, contrast: contrast
  };

  try {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', function () { if (state.preset === 'system') apply(state); });
    window.matchMedia('(prefers-reduced-transparency: reduce)').addEventListener('change', function () { apply(state); });
  } catch (e) {}
})();
