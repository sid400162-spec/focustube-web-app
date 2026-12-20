// Small DOM helpers. All user text goes through textContent — never innerHTML.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** h('button.btn.ghost', { onclick, 'aria-label': 'x' }, 'text', childNode) */
export function h(tag, attrs, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const SVGNS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  for (const c of children.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
/** Icon from the inline sprite */
export function icon(name) {
  const s = svg('svg', { 'aria-hidden': 'true', focusable: 'false' });
  s.append(svg('use', { href: '#i-' + name }));
  return s;
}
export function iconBtn(name, label, onclick, cls = 'icon-btn sm') {
  return h('button.' + cls.split(' ').join('.'), { type: 'button', 'aria-label': label, title: label, onclick }, icon(name));
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const hh = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (hh ? hh + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
export function parseTime(str) {
  const parts = String(str).trim().split(':').map((x) => parseInt(x, 10));
  if (!parts.length || parts.some((n) => isNaN(n) || n < 0)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}
export function fmtMinutes(min) {
  min = Math.round(min || 0);
  if (min < 60) return min + 'm';
  const hh = Math.floor(min / 60), m = min % 60;
  return hh + 'h' + (m ? ' ' + m + 'm' : '');
}
export function download(filename, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function readFile(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); });
}
export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const dayKey = (d = new Date()) => { d = new Date(d); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function setRangeFill(input) {
  const min = +input.min || 0, max = +input.max || 100;
  input.style.setProperty('--p', ((+input.value - min) / (max - min)) * 100 + '%');
}
