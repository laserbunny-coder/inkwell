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

// The swatches, for a menu: eight colours, a few more, and Custom (a hex).
// pick(hex | '') runs with the colour chosen ('' = none).
export function swatches(current, pick, { none = false } = {}) {
  const box = make('div', 'cp-box');
  const grid = make('div', 'cp-grid');
  const cur = String(current || '').toUpperCase();
  for (const c of [...PALETTE, ...EXTRA]) {
    const b = make('button', `cp-sw${c.toUpperCase() === cur ? ' current' : ''}`);
    b.type = 'button';
    b.style.setProperty('--sw', c);
    b.setAttribute('aria-label', `Colour ${c}`);
    b.title = c;
    b.addEventListener('click', (e) => { e.stopPropagation(); closeMenu(); pick(c); });
    grid.append(b);
  }
  if (none) {
    const b = make('button', `cp-sw none${!cur ? ' current' : ''}`);
    b.type = 'button';
    b.setAttribute('aria-label', 'No colour');
    b.title = 'No colour';
    b.addEventListener('click', (e) => { e.stopPropagation(); closeMenu(); pick(''); });
    grid.append(b);
  }
  const custom = make('form', 'cp-custom');
  const input = make('input');
  input.type = 'text';
  input.placeholder = 'Custom: #D9822B';
  input.value = current || '';
  input.setAttribute('aria-label', 'Custom colour (a hex like #D9822B)');
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => e.stopPropagation());
  const ok = make('button', 'ghost-btn', 'Use');
  ok.type = 'submit';
  custom.append(input, ok);
  custom.addEventListener('submit', (e) => {
    e.preventDefault();
    let v = input.value.trim();
    if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) v = `#${v}`;
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) { input.setCustomValidity('A colour like #D9822B'); input.reportValidity(); return; }
    closeMenu();
    pick(v.toUpperCase());
  });
  box.append(grid, custom);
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
