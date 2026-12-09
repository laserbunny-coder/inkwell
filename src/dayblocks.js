// Blocked-out days (Dec 2026, Year Part 2): a stretch of days with a name and
// a colour (Christmas break, Hawaii, shoot week), like a band drawn across a
// paper year calendar. Each block is its own synced entry, kind 'dayblock',
// fields { from, to, label, color }, so two devices changing different blocks
// never undo each other. Blocks may overlap.
// Year: one continuous band; the shorter block fills a day, a longer one
// stays as a thin bar of its colour along the top. Month and Week: a strip
// with the name across the top of the days, in lanes. Made by pressing on a
// day and dragging to another (or the "Block out days" button: the first day,
// then the last), changed by dragging an end or in its box, removed to the
// Trash with Undo.
import { byKind, putEntries, getEntry } from './db.js';
import { entry } from './model.js';
import { trash, restore } from './trash.js';
import { make } from './dom.js';
import { addDays, dateOf } from './tasks.js';
import { PALETTE } from './library.js';
import { swatches } from './colourpick.js';

const long = (iso, o) => dateOf(iso).toLocaleDateString('en-US', o);
export const EXTRA = ['#C9774F', '#E0A030', '#7A5BA8', '#2E7D9A'];

export async function loadBlocks() {
  const rows = await byKind('dayblock');
  return rows.filter((r) => r.fields?.from && r.fields?.to).map((r) => ({ id: r.id, from: r.fields.from, to: r.fields.to, label: r.fields.label || r.title || 'Blocked', color: r.fields.color || EXTRA[0] }))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

export async function saveBlock(b) {
  const label = String(b.label || '').trim() || 'Blocked';
  let [from, to] = [b.from, b.to];
  if (to < from) [from, to] = [to, from];
  const fields = { from, to, label, color: b.color || EXTRA[0] };
  if (b.id) {
    const r = await getEntry(b.id);
    if (!r) return null;
    const row = { ...r, title: label, fields: { ...r.fields, ...fields }, updated_at: Date.now() };
    await putEntries([row]);
    return row;
  }
  const row = entry('dayblock', { title: label, fields });
  await putEntries([row]);
  return row;
}

export async function removeBlock(id) {
  const r = await getEntry(id);
  if (!r) return false;
  await trash(r);
  return true;
}
export const bringBack = (id) => restore(id);

export const span = (b) => (dateOf(b.to) - dateOf(b.from)) / 864e5;
// Blocks on a day, longest first (so the last is the one that fills it).
export function blocksOn(list, iso) {
  return list.filter((b) => iso >= b.from && iso <= b.to).sort((a, b) => span(b) - span(a) || (a.from < b.from ? -1 : 1));
}
const topOn = (list, iso) => { const l = blocksOn(list, iso); return l[l.length - 1] || null; };
export const sayDates = (b) => `${long(b.from, { month: 'short', day: 'numeric' })} – ${long(b.to, { month: 'short', day: 'numeric' })}`;

// Year: a day cell's band. rs/re: where its row starts and ends.
export function yearBand(list, iso, rs, re, cellEl) {
  const all = blocksOn(list, iso);
  const b = all[all.length - 1];
  if (!b) return;
  const start = iso === rs || topOn(list, addDays(iso, -1)) !== b;
  const end = iso === re || topOn(list, addDays(iso, 1)) !== b;
  cellEl.classList.add('bkd');
  if (start) cellEl.classList.add('bs');
  if (end) cellEl.classList.add('be');
  cellEl.style.setProperty('--bc', b.color);
  cellEl.dataset.block = b.id;
  cellEl.title = `${cellEl.title} · ${b.label}`;
  if (start) {
    // The name runs across the band, to the end of its row.
    let w = 1;
    for (let d = addDays(iso, 1); d <= re && topOn(list, d) === b; d = addDays(d, 1)) w += 1;
    const l = make('span', 'bl', b.label);
    l.style.width = `calc(${w * 100}% + ${(w - 1) * 2 - 8}px)`;
    cellEl.append(l);
  }
  // A longer block under it: a thin bar of its colour along the top.
  all.slice(0, -1).forEach((o, k) => {
    const u = make('i', `ub${iso === o.to || iso === re ? ' e' : ''}${iso === o.from || iso === rs ? ' s' : ''}`);
    u.style.setProperty('--uc', o.color);
    u.style.top = `${k * 4}px`;
    u.title = o.label;
    cellEl.append(u);
  });
  if (iso === b.from) { const h = make('i', 'bh l'); h.dataset.bh = `${b.id}:from`; h.title = 'Drag to change the start'; cellEl.append(h); }
  if (iso === b.to) { const h = make('i', 'bh r'); h.dataset.bh = `${b.id}:to`; h.title = 'Drag to change the end'; cellEl.append(h); }
}

// Month and Week: lanes, the longer or earlier block on top, the same lane
// for the whole block.
export function laneMap(list) {
  const m = {};
  const ends = [];
  [...list].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : span(b) - span(a))).forEach((b) => {
    let k = 0;
    while (ends[k] && ends[k] >= b.from) k += 1;
    ends[k] = b.to;
    m[b.id] = k;
  });
  return m;
}
export function rowLanes(list, rs, re, lanes = laneMap(list)) {
  let n = 0;
  for (const b of list) if (b.from <= re && b.to >= rs) n = Math.max(n, lanes[b.id] + 1);
  return n;
}
// The strips across the top of a day in Month or Week. gap: the space between
// days the strip spans (so the name runs on across it).
export function topStrips(list, iso, rs, re, gap) {
  const lanes = laneMap(list);
  const n = rowLanes(list, rs, re, lanes);
  if (!n) return null;
  const box = make('div', 'tbs');
  for (let k = 0; k < n; k++) {
    const b = list.find((q) => lanes[q.id] === k && iso >= q.from && iso <= q.to);
    if (!b) { box.append(make('div', 'tb-sp')); continue; }
    const start = iso === b.from || iso === rs;
    const end = iso === b.to || iso === re;
    const s = make('button', `tb${start ? ' bs' : ''}${end ? ' be' : ''}`);
    s.type = 'button';
    s.dataset.act = 'block';
    s.dataset.block = b.id;
    s.style.setProperty('--bc', b.color);
    s.title = `${b.label}: ${sayDates(b)}`;
    if (start) {
      const last = b.to < re ? b.to : re;
      const w = Math.round((dateOf(last) - dateOf(iso)) / 864e5) + 1;
      const l = make('span', '', b.label);
      l.style.width = `calc(${w * 100}% + ${(w - 1) * gap - 12}px)`;
      s.append(l);
    }
    box.append(s);
  }
  return box;
}

// The block's box: its name, From/To, a colour, Save / Remove / Cancel.
// at: { x, y } on screen. done(result): 'saved' | 'removed' | null.
export function blockBox(plan, b, at, done = () => {}) {
  document.querySelector('.bk-pop')?.remove();
  const areaCols = (plan.areaList || []).map((a) => a.fields?.color).filter(Boolean);
  const cols = [...new Set([...areaCols, ...EXTRA, ...PALETTE])].slice(0, 10);
  let c = b.color || cols.find((x) => !(plan.blocks || []).some((o) => o.color === x)) || cols[0];
  const p = make('div', 'bk-pop');
  p.setAttribute('role', 'dialog');
  p.setAttribute('aria-label', b.id ? `Change “${b.label}”` : 'Block out days');
  const when = make('small', 'bk-when', sayDates(b));
  const name = make('input', 'bk-name');
  name.type = 'text';
  name.placeholder = 'What is it? Shoot week, trip…';
  name.value = b.label || '';
  const dt = make('div', 'bk-dt');
  const from = make('input');
  from.type = 'date';
  from.value = b.from;
  from.dataset.d = 'from';
  const to = make('input');
  to.type = 'date';
  to.value = b.to;
  to.dataset.d = 'to';
  dt.append('From', from, 'to', to);
  const cl = make('div', 'bk-cols');
  for (const k of cols) {
    const s = make('button', 'bk-c');
    s.type = 'button';
    s.style.setProperty('--c', k);
    s.dataset.c = k;
    s.setAttribute('aria-label', `Colour ${k}`);
    s.setAttribute('aria-pressed', String(k === c));
    cl.append(s);
  }
  // Any colour (Dec 9, Michael): the same picker as an area's Colour menu, in the box.
  const more = make('button', 'bk-c bk-more', '+');
  more.type = 'button';
  more.title = 'More colours';
  more.setAttribute('aria-label', 'More colours');
  more.setAttribute('aria-expanded', 'false');
  if (!cols.includes(c)) { more.style.setProperty('--c', c); more.classList.add('on'); more.setAttribute('aria-pressed', 'true'); }
  cl.append(more);
  let picker = null;
  more.addEventListener('click', (e) => {
    e.stopPropagation();
    if (picker) { picker.remove(); picker = null; more.setAttribute('aria-expanded', 'false'); return; }
    picker = swatches(c, (k) => {
      c = k;
      p.querySelectorAll('[data-c]').forEach((q) => q.setAttribute('aria-pressed', String(q.dataset.c === k)));
      const own = !cols.includes(k);
      more.classList.toggle('on', own);
      more.setAttribute('aria-pressed', String(own));
      if (own) more.style.setProperty('--c', k); else more.style.removeProperty('--c');
    }, { keep: true, base: false });
    picker.classList.add('bk-pick');
    cl.after(picker);
    more.setAttribute('aria-expanded', 'true');
    p.style.top = `${Math.max(8, Math.min(parseFloat(p.style.top) || 8, innerHeight - p.offsetHeight - 8))}px`;
  });
  const bt = make('div', 'bk-bt');
  const btn = (v, label, cls = '') => { const x = make('button', cls, label); x.type = 'button'; x.dataset.b = v; return x; };
  if (b.id) bt.append(btn('del', 'Remove', 'bk-del'));
  bt.append(btn('x', 'Cancel'), btn('ok', 'Save', 'bk-ok'));
  p.append(when, name, dt, cl, bt);
  document.body.append(p);
  p.style.left = `${Math.max(8, Math.min(at.x, innerWidth - p.offsetWidth - 8))}px`;
  p.style.top = `${Math.max(8, Math.min(at.y, innerHeight - p.offsetHeight - 8))}px`;
  name.focus();
  const close = (r) => { p.remove(); document.removeEventListener('pointerdown', outside, true); done(r); };
  const outside = (e) => { if (!p.contains(e.target)) close(null); };
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  const dates = () => { const f = from.value || b.from; const t = to.value || b.to; when.textContent = sayDates({ from: f < t ? f : t, to: f < t ? t : f }); };
  from.addEventListener('change', dates);
  to.addEventListener('change', dates);
  p.addEventListener('click', async (e) => {
    const k = e.target.closest('[data-c]');
    if (k) { c = k.dataset.c; p.querySelectorAll('[data-c]').forEach((q) => q.setAttribute('aria-pressed', String(q === k))); more.classList.remove('on'); more.setAttribute('aria-pressed', 'false'); more.style.removeProperty('--c'); return; }
    const a = e.target.closest('[data-b]');
    if (!a) return;
    const v = a.dataset.b;
    if (v === 'x') return close(null);
    if (v === 'ok') {
      const was = b.id ? { ...b } : null;
      const row = await saveBlock({ id: b.id, label: name.value, from: from.value || b.from, to: to.value || b.to, color: c });
      close('saved');
      await plan.refresh();
      if (row) plan.hooks.toast?.(`${row.fields.label}: ${sayDates(row.fields)}`, { label: 'Undo', run: async () => { if (was) await saveBlock(was); else await removeBlock(row.id); plan.refresh(); } });
      return;
    }
    if (v === 'del') {
      await removeBlock(b.id);
      close('removed');
      await plan.refresh();
      plan.hooks.toast?.(`Removed “${b.label}”`, { label: 'Undo', run: async () => { await bringBack(b.id); plan.refresh(); } });
    }
  });
  p.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); p.querySelector('[data-b="ok"]').click(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
  });
  return p;
}

// The gestures on the Year: press on a day and drag to another (a mouse),
// the "Block out days" button (touch, or one day), and dragging a band's end.
export class BlockGestures {
  constructor(plan) {
    this.plan = plan;
    this.mode = false; // the button is on
    this.sel = null; // [from, to] being picked
    this.press = null; // the day a mouse pressed on, while picking
    this.down = null; // a mouse pressed on a day (not yet dragging)
    this.res = null; // an end being dragged
    this.swallow = false; // the click after a gesture opens nothing
    const on = (t, f) => document.addEventListener(t, f, true);
    on('pointerdown', (e) => this.pdown(e));
    on('pointermove', (e) => this.pmove(e));
    on('pointerup', (e) => this.pup(e));
    on('click', (e) => { if (this.swallow && e.target.closest?.('#plan-sheet')) { e.preventDefault(); e.stopPropagation(); this.swallow = false; } });
  }
  active() { return this.plan.pageShown && this.plan.tab === 'year'; }
  dayAt(e) { return document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#plan-sheet .yd[data-day]') || null; }
  paint() {
    this.plan.sheet.querySelectorAll('.yd.sel').forEach((x) => x.classList.remove('sel'));
    if (this.sel) for (const c of this.plan.sheet.querySelectorAll('.yd[data-day]')) if (c.dataset.day >= this.sel[0] && c.dataset.day <= this.sel[1]) c.classList.add('sel');
    const b = this.plan.sheet.querySelector('.yr-blockb');
    if (b) { b.setAttribute('aria-pressed', String(this.mode)); b.textContent = this.mode ? (this.sel ? 'Now pick the last day' : 'Pick the first day') : 'Block out days'; }
  }
  toggle() { this.mode = !this.mode; this.sel = null; this.press = null; this.paint(); }
  stop() { this.mode = false; this.sel = null; this.press = null; this.paint(); }
  open(at) {
    const [from, to] = this.sel;
    blockBox(this.plan, { from, to, label: '' }, at, () => this.stop());
  }
  pdown(e) {
    if (!this.active()) return;
    const h = e.target.closest?.('[data-bh]');
    if (h) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const [id, end] = h.dataset.bh.split(':');
      const b = (this.plan.blocks || []).find((q) => q.id === id);
      if (!b) return;
      this.res = { b: { ...b }, end, orig: { ...b } };
      document.documentElement.classList.add('bk-resizing');
      return;
    }
    const c = e.target.closest?.('#plan-sheet .yd[data-day]');
    if (!this.mode) {
      if (c && e.pointerType === 'mouse' && e.button === 0) this.down = { s: c.dataset.day };
      return;
    }
    if (!c) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const s = c.dataset.day;
    if (e.pointerType === 'mouse') { this.press = s; this.sel = [s, s]; this.paint(); return; }
    // Touch: the first day, then the last.
    if (!this.sel || this.press === 'done') { this.sel = [s, s]; this.press = 'first'; this.swallow = true; this.paint(); return; }
    const a = this.sel[0];
    this.sel = a <= s ? [a, s] : [s, a];
    this.press = 'done';
    this.paint();
    this.swallow = true;
    this.open({ x: e.clientX, y: e.clientY });
  }
  pmove(e) {
    if (this.res) {
      e.preventDefault();
      const el = this.dayAt(e);
      if (!el) return;
      const s = el.dataset.day;
      const b = this.res.b;
      if (this.res.end === 'from') { if (s > b.to) { b.from = b.to; b.to = s; this.res.end = 'to'; } else b.from = s; } else if (s < b.from) { b.to = b.from; b.from = s; this.res.end = 'from'; } else b.to = s;
      this.sel = [b.from, b.to];
      this.paint();
      return;
    }
    if (!this.mode && this.down && e.pointerType === 'mouse') {
      const el = this.dayAt(e);
      if (el && el.dataset.day !== this.down.s) { this.mode = true; this.press = this.down.s; this.down = null; this.sel = [this.press, this.press]; }
    }
    if (!this.mode || !this.press || this.press === 'done' || this.press === 'first' || e.pointerType !== 'mouse') return;
    const el = this.dayAt(e);
    if (!el) return;
    const s = el.dataset.day;
    const nb = this.press <= s ? [this.press, s] : [s, this.press];
    if (nb[0] !== this.sel[0] || nb[1] !== this.sel[1]) { this.sel = nb; this.paint(); }
  }
  async pup(e) {
    this.down = null;
    if (this.res) {
      const { b, orig } = this.res;
      this.res = null;
      this.sel = null;
      document.documentElement.classList.remove('bk-resizing');
      this.swallow = true;
      setTimeout(() => { this.swallow = false; }, 0);
      this.paint();
      if (b.from === orig.from && b.to === orig.to) return;
      await saveBlock(b);
      await this.plan.refresh();
      this.plan.hooks.toast?.(`${b.label}: ${sayDates(b)}`, { label: 'Undo', run: async () => { await saveBlock(orig); this.plan.refresh(); } });
      return;
    }
    if (!this.mode || !this.press || this.press === 'done' || this.press === 'first' || e.pointerType !== 'mouse') return;
    this.press = 'done';
    this.swallow = true;
    setTimeout(() => { this.swallow = false; }, 0);
    this.open({ x: e.clientX, y: e.clientY });
  }
}
