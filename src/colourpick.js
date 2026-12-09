// Colours on tasks (Dec 2026): each task wears its area's colour, the way
// his Google Calendar does. How it shows is a choice in the Look (Aa) panel,
// per device: Circle (the task's circle, the default), Edge (a band down its
// left), Dot (a dot at its end), Wash (a faint tint) or Off. The day pill
// stays rust either way: that's the "it's on a day" mark.
import { make } from './dom.js';
import { closeMenu } from './menu.js';
import { PALETTE } from './library.js';

const KEY = 'taskColour';
export const STYLES = [['circle', 'Circle'], ['edge', 'Edge'], ['dot', 'Dot'], ['wash', 'Wash'], ['off', 'Off']];
export function taskColour() { try { return localStorage.getItem(KEY) || 'circle'; } catch { return 'circle'; } }
export function applyTaskColour(v = taskColour()) {
  const h = document.documentElement;
  for (const [s] of STYLES) h.classList.toggle(`tc-${s}`, s === v);
}
export function setTaskColour(v) {
  try { localStorage.setItem(KEY, v); } catch { /* private */ }
  applyTaskColour(v);
}

// The two greys a "not in a project" task can take, then the areas' palette.
const EXTRA = ['#E8E2D6', '#8A8478', '#D9822B'];
// A fuller set by hue (Dec 9, Michael: "the defaults don't quite work for me"):
// deep, middle and soft of each, so there's more than eight to choose from.
const MORE = [
  '#B23A3A', '#C8553D', '#D9822B', '#C9A227', '#6E8B3D', '#2E8B57', '#1F8A8A', '#2F7DB5', '#4B5FB8', '#7A4FB0', '#B0488F', '#8A8478',
  '#E07A7A', '#E8956F', '#F0B060', '#E6CF6A', '#A3C46C', '#6CC49A', '#5FC2C2', '#6FAEE0', '#8C9AE6', '#B394E0', '#DE8CC0', '#E8E2D6',
];

const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0');
// Hue 0-360, s and v 0-1 -> #RRGGBB.
export function hsvHex(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${hex2(f(5) * 255)}${hex2(f(3) * 255)}${hex2(f(1) * 255)}`.toUpperCase();
}
export function hexHsv(hex) {
  let m = String(hex || '').replace('#', '');
  if (m.length === 3) m = m.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(m)) return { h: 20, s: 0.6, v: 0.6 };
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

// The swatches, for a menu: the area colours, a fuller set by hue, and
// "Any colour…": a square to drag across (how light and how strong) and a
// rainbow strip (which colour), with a preview and the hex, then Use.
// pick(hex | '') runs with the colour chosen ('' = none).
export function swatches(current, pick, { none = false, keep = false, base = true } = {}) {
  let follow = () => {};
  const shut = () => { if (!keep) closeMenu(); };
  const box = make('div', 'cp-box');
  const cur = String(current || '').toUpperCase();
  const grid = (list, cls = '') => {
    const g = make('div', `cp-grid${cls}`);
    for (const c of list) {
      const b = make('button', `cp-sw${c.toUpperCase() === cur ? ' current' : ''}`);
      b.type = 'button';
      b.style.setProperty('--sw', c);
      b.setAttribute('aria-label', `Colour ${c}`);
      b.title = c;
      b.addEventListener('click', (e) => { e.stopPropagation(); shut(); box.querySelectorAll('.cp-sw.current').forEach((x) => x.classList.remove('current')); b.classList.add('current'); follow(c); pick(c); });
      g.append(b);
    }
    return g;
  };
  const first = grid([...PALETTE, ...EXTRA.slice(0, 2)]);
  if (none) {
    const b = make('button', `cp-sw none${!cur ? ' current' : ''}`);
    b.type = 'button';
    b.setAttribute('aria-label', 'No colour');
    b.title = 'No colour';
    b.addEventListener('click', (e) => { e.stopPropagation(); shut(); pick(''); });
    first.append(b);
  }
  const more = grid(MORE, ' cp-more');

  // Any colour: the square and the strip.
  let { h, s, v } = hexHsv(current || '#9A4A2E');
  const any = make('div', 'cp-any');
  const pad = make('div', 'cp-pad');
  const dot = make('span', 'cp-dot');
  pad.append(dot);
  const hue = make('input', 'cp-hue');
  hue.type = 'range';
  hue.min = '0';
  hue.max = '359';
  hue.setAttribute('aria-label', 'Which colour');
  const row = make('form', 'cp-custom');
  const prev = make('span', 'cp-prev');
  const input = make('input');
  input.type = 'text';
  input.setAttribute('aria-label', 'Colour as a hex, like #D9822B');
  input.spellcheck = false;
  const ok = make('button', 'ghost-btn', 'Use');
  ok.type = 'submit';
  row.append(prev, input, ok);
  const show = ({ typed = false } = {}) => {
    const c = hsvHex(h, s, v);
    pad.style.setProperty('--hue', `hsl(${h} 100% 50%)`);
    dot.style.left = `${s * 100}%`;
    dot.style.top = `${(1 - v) * 100}%`;
    dot.style.background = c;
    hue.value = String(Math.round(h));
    prev.style.background = typed ? input.value : c;
    if (!typed) input.value = c;
  };
  const at = (e) => {
    const r = pad.getBoundingClientRect();
    s = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    show();
  };
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); pad.setPointerCapture?.(e.pointerId); at(e); });
  pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture?.(e.pointerId) || e.buttons) at(e); });
  hue.addEventListener('pointerdown', (e) => e.stopPropagation());
  hue.addEventListener('input', () => { h = Number(hue.value); show(); });
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => e.stopPropagation());
  input.addEventListener('input', () => {
    let t = input.value.trim();
    if (/^[0-9a-f]{6}$/i.test(t)) t = `#${t}`;
    if (/^#[0-9a-f]{6}$/i.test(t)) { ({ h, s, v } = hexHsv(t)); show(); } else prev.style.background = 'transparent';
  });
  row.addEventListener('submit', (e) => {
    e.preventDefault();
    let t = input.value.trim();
    if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(t)) t = `#${t}`;
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t)) { input.setCustomValidity('A colour like #D9822B'); input.reportValidity(); return; }
    shut();
    pick(t.toUpperCase());
  });
  any.append(make('div', 'cp-label', 'Any colour: drag in the square, pick the hue below'), pad, hue, row);
  show();
  // Kept open (the block box): a swatch picked also moves the square and the hex to it.
  follow = (k) => { ({ h, s, v } = hexHsv(k)); show(); };
  box.append(...(base ? [first, make('div', 'cp-label', 'More')] : []), more, any);
  return box;
}

// The Look panel's row: Colour on tasks.
export function styleRow() {
  const wrap = make('div', 'cp-style');
  const t = make('span', 'row');
  t.append(make('span', '', 'Colour on tasks'));
  wrap.append(t);
  const row = make('div', 'cp-styles');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', 'Colour on tasks');
  const now = taskColour();
  for (const [id, label] of STYLES) {
    const l = make('label', `cp-opt${id === now ? ' on' : ''}`);
    const r = make('input');
    r.type = 'radio';
    r.name = 'task-colour';
    r.value = id;
    r.checked = id === now;
    r.addEventListener('change', () => { setTaskColour(id); row.querySelectorAll('.cp-opt').forEach((x) => x.classList.toggle('on', x.contains(r))); });
    l.append(r, make('span', `cp-demo ${id}`), ` ${label}`);
    row.append(l);
  }
  wrap.append(row, make('p', 'hint', 'Each task in its area’s colour, on Week, Month and the steps shelf. An area’s colour: its ⋯ menu > Colour.'));
  return wrap;
}

// The Look panel's row: the day a week starts on (Week, Month, Year), kept
// with the plan so it's the same on every device. save(n) stores it.
export function weekStartRow(now, save) {
  const wrap = make('div', 'cp-style');
  const t = make('span', 'row');
  t.append(make('span', '', 'Weeks start on'));
  wrap.append(t);
  const row = make('div', 'cp-styles');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', 'Weeks start on');
  for (const [n, label] of [[0, 'Sunday'], [1, 'Monday']]) {
    const l = make('label', `cp-opt${n === now ? ' on' : ''}`);
    const r = make('input');
    r.type = 'radio';
    r.name = 'week-start';
    r.value = String(n);
    r.checked = n === now;
    r.addEventListener('change', () => { save(n); row.querySelectorAll('.cp-opt').forEach((x) => x.classList.toggle('on', x.contains(r))); });
    l.append(r, ` ${label}`);
    row.append(l);
  }
  wrap.append(row);
  return wrap;
}
