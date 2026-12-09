// Year (Dec 2026, replacing "twelve months from now"): the calendar year,
// January to December, in the planner's style, like a paper year calendar on
// the wall. Days are big and fill the screen. Three faces, a switch kept on
// this device: Twelve months (mini month grids, 6 a row on a wide screen, 4 on
// a middling one, 2 on a phone), Month rows (12 rows of 31 days) and Week rows
// (a row a week, each day's first line in words).
// A day shows its date and a dot a line in its area's colour (up to six);
// hover names the first lines. A step from the shelf drops onto a day (that
// day) or onto a month's name or box (sometime that month). A click on a day
// opens its week with the day flashing; a month's name opens Month; a week's
// number opens Week. "Sometime this year" waits in a slim row under it.
// On a phone, a step lifted from the shelf turns the year into twelve month
// strips to drop it on.
// No new data: day, span month and span later, as Plan writes them.
import { make } from './dom.js';
import { yearBand, sayDates } from './dayblocks.js';
import { addDays, dateOf, isoOf, isRepeat, spanOf, weekOf, weekNumber } from './tasks.js';

const ym = (iso) => String(iso || '').slice(0, 7);
const long = (iso, o) => dateOf(iso).toLocaleDateString('en-US', o);
const clip = (t, n = 60) => { const s = String(t || 'Untitled').replace(/\s+/g, ' ').trim() || 'Untitled'; return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const pad = (n) => String(n).padStart(2, '0');
export const FACES = [['months', 'Twelve months'], ['rows', 'Month rows'], ['weeks', 'Week rows']];

export function yearFace() {
  try { const f = localStorage.getItem('yearFace'); return FACES.some(([k]) => k === f) ? f : 'months'; } catch { return 'months'; }
}
export function setYearFace(f) { try { localStorage.setItem('yearFace', f); } catch { /* no storage */ } }

// The year a place shows (plan.week holds a date in it; none: this year).
export const yearOf = (plan) => Number(String(plan.week || plan.today).slice(0, 4));

// What the year holds. → { days: Map(iso → [items]), months: Map(ym → [loose items]), later: [items] }
export function yearModel(items, y, today = isoOf()) {
  const days = new Map();
  const months = new Map();
  const later = [];
  const ys = String(y);
  for (const i of items) {
    if (!i.mine || i.ghost || i.occ || i.task.habit) continue;
    const t = i.task;
    const done = !!i.row.fields?.done;
    if (t.day) {
      if (t.day.slice(0, 4) !== ys) continue;
      if (!days.has(t.day)) days.set(t.day, []);
      days.get(t.day).push(i);
      continue;
    }
    if (done || isRepeat(t)) continue;
    const sp = spanOf(t);
    if (sp?.kind === 'month') {
      // A month gone by rolls on to this one.
      let m = ym(sp.start || today);
      if (m < ym(today)) m = ym(today);
      if (m.slice(0, 4) !== ys) continue;
      if (!months.has(m)) months.set(m, []);
      months.get(m).push(i);
    } else if (sp?.kind === 'later' && ys === today.slice(0, 4)) later.push(i);
  }
  const order = (a, b) => (!!a.row.fields?.done - !!b.row.fields?.done) || (a.task.order || 0) - (b.task.order || 0);
  for (const l of days.values()) l.sort(order);
  return { days, months, later };
}

// plan: the Plan whose sheet this draws into.
export function drawYear(plan) {
  const today = plan.today;
  const y = yearOf(plan);
  const thisYear = y === Number(today.slice(0, 4));
  const { days, months, later } = yearModel(plan.items || [], y, today);
  const face = yearFace();
  const held = plan.held?.(plan.sheet);
  const one = plan.oneColumn();

  const head = plan.planTop({ title: String(y), month: thisYear ? today.slice(0, 7) : `${y}-01`, thisWeek: thisYear, prev: 'year-prev', next: 'year-next', now: 'year-now', nowLabel: 'This year' });
  const title = head.querySelector('.pw-month');
  if (title) { title.removeAttribute('data-act'); title.removeAttribute('title'); title.classList.add('yr-title'); }
  head.querySelector('[data-act="year-prev"]')?.setAttribute('aria-label', 'The year before');
  head.querySelector('[data-act="year-next"]')?.setAttribute('aria-label', 'The year after');
  // The three faces, a small switch in the bar.
  const seg = make('div', 'yr-faces');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'How the year looks');
  for (const [k, label] of FACES) {
    const b = make('button', 'yr-face', label);
    b.type = 'button';
    b.dataset.act = 'yr-face';
    b.dataset.face = k;
    b.setAttribute('aria-pressed', String(k === face));
    seg.append(b);
  }
  const bar = make('div', 'yr-bar');
  bar.append(seg);
  // Blocked-out days (Part 2): the button (touch, or one day) and a pill a block.
  const bb = make('button', 'yr-blockb ghost-btn', 'Block out days');
  bb.type = 'button';
  bb.dataset.act = 'yr-blockb';
  bb.title = 'Pick the first day, then the last (on a computer you can also press on a day and drag across)';
  bb.setAttribute('aria-pressed', 'false');
  bar.append(bb);
  const legend = make('div', 'yr-legend');
  for (const b of (plan.blocks || []).filter((x) => x.from <= `${y}-12-31` && x.to >= `${y}-01-01`)) {
    const k = make('button', 'bk-pill');
    k.type = 'button';
    k.dataset.act = 'block';
    k.dataset.block = b.id;
    k.style.setProperty('--bc', b.color);
    k.append(make('i'), b.label, make('small', '', sayDates(b)));
    legend.append(k);
  }
  bar.append(legend);
  head.querySelector('.pw-titles')?.append(bar);

  // A day's cell. rs/re: where its row starts and ends (for the blocks, Part 2).
  const blocks = (plan.blocks || []).filter((b) => b.from <= `${y}-12-31` && b.to >= `${y}-01-01`);
  const cell = (iso, rs = iso, re = iso) => {
    const l = days.get(iso) || [];
    const d = dateOf(iso);
    const we = d.getDay() === 0 || d.getDay() === 6;
    const c = make('div', `yd${we ? ' we' : ''}${iso === today ? ' today' : ''}${iso < today ? ' past' : ''}`);
    c.dataset.day = iso;
    c.dataset.drop = `day:${iso}`;
    c.dataset.act = 'yr-day';
    c.tabIndex = -1;
    const open = l.filter((i) => !i.row.fields?.done);
    c.title = `${long(iso, { weekday: 'short', month: 'short', day: 'numeric' })}${l.length ? ` · ${open.length ? `${open.length} to do` : 'all done'}: ${l.slice(0, 4).map((i) => clip(i.row.text, 40)).join(', ')}${l.length > 4 ? '…' : ''}` : ''}`;
    if (face === 'weeks') {
      c.append(make('span', 'yd-n', d.getDate() === 1 ? long(iso, { month: 'short', day: 'numeric' }) : String(d.getDate())));
      if (l[0]) {
        const w = make('span', `yd-w${l[0].row.fields?.done ? ' done' : ''}`, clip(l[0].row.text, 40));
        const ac = plan.areaColour?.(l[0]);
        if (ac) w.style.setProperty('--ac', ac);
        c.append(w);
      }
      if (l.length > 1) c.append(make('span', 'yd-more', `+${l.length - 1} more`));
    } else {
      c.append(make('span', 'yd-n', String(d.getDate())));
      if (l.length) {
        const pips = make('span', 'yd-pips');
        for (const i of l.slice(0, 6)) {
          const p = make('b', i.row.fields?.done ? 'done' : '');
          const ac = plan.areaColour?.(i);
          if (ac) p.style.setProperty('--pc', ac);
          pips.append(p);
        }
        c.append(pips);
      }
    }
    if (blocks.length) yearBand(blocks, iso, rs, re, c);
    return c;
  };
  const blank = () => make('div', 'yd blank');
  const monthName = (m, cls, short = false) => {
    const b = make('button', cls, long(`${m}-15`, { month: short ? 'short' : 'long' }));
    b.type = 'button';
    b.dataset.act = 'to-month';
    b.dataset.month = m;
    b.title = `Open ${long(`${m}-15`, { month: 'long', year: 'numeric' })}`;
    return b;
  };
  const looseWord = (m) => { const n = (months.get(m) || []).length; return n ? `${n} sometime` : ''; };

  let body;
  if (face === 'rows') {
    body = make('div', 'yr-rows');
    for (let mi = 1; mi <= 12; mi++) {
      const m = `${y}-${pad(mi)}`;
      const name = monthName(m, 'yr-ml', true);
      name.dataset.drop = `month:${m}`;
      if (looseWord(m)) name.append(make('small', '', looseWord(m)));
      body.append(name);
      const last = new Date(y, mi, 0).getDate();
      for (let dd = 1; dd <= 31; dd++) body.append(dd <= last ? cell(`${m}-${pad(dd)}`, `${m}-01`, `${m}-${pad(last)}`) : blank());
    }
  } else if (face === 'weeks') {
    body = make('div', 'yr-weeks');
    body.append(make('span', ''));
    for (const d of weekOf(`${y}-01-01`)) body.append(make('span', 'yr-dn', long(d, { weekday: 'short' })));
    for (let w = weekOf(`${y}-01-01`)[0]; w <= `${y}-12-31`; w = addDays(w, 7)) {
      const ds = weekOf(w);
      const lab = make('div', 'yr-wl');
      const first = ds.find((d) => d.endsWith('-01') && d.slice(0, 4) === String(y));
      if (first || w === weekOf(`${y}-01-01`)[0]) lab.append(monthName(ym(first || `${y}-01-01`), 'yr-wm', true));
      const no = make('button', 'yr-wk', `W${weekNumber(w)}`);
      no.type = 'button';
      no.dataset.act = 'to-week';
      no.dataset.week = w;
      no.title = 'Open this week';
      lab.append(no);
      body.append(lab);
      const rs = ds[0] < `${y}-01-01` ? `${y}-01-01` : ds[0];
      const re = ds[6] > `${y}-12-31` ? `${y}-12-31` : ds[6];
      for (const d of ds) body.append(d.slice(0, 4) === String(y) ? cell(d, rs, re) : blank());
    }
  } else {
    body = make('div', 'yr-wall');
    const names = weekOf(`${y}-01-01`).map((d) => long(d, { weekday: 'narrow' }));
    for (let mi = 1; mi <= 12; mi++) {
      const m = `${y}-${pad(mi)}`;
      const box = make('section', `yr-mm${m === ym(today) ? ' yr-cur' : ''}`);
      box.dataset.month = m;
      box.dataset.drop = `month:${m}`;
      const h = make('h2', 'yr-mh');
      h.append(monthName(m, 'yr-name'));
      h.append(make('span', 'yr-cnt', looseWord(m)));
      const g = make('div', 'yr-g');
      for (const n of names) g.append(make('span', 'yr-dn', n));
      const end = weekOf(`${m}-${pad(new Date(y, mi, 0).getDate())}`)[6];
      const mEnd = `${m}-${pad(new Date(y, mi, 0).getDate())}`;
      for (let d = weekOf(`${m}-01`)[0]; d <= end; d = addDays(d, 1)) {
        const wk = weekOf(d);
        g.append(ym(d) === m ? cell(d, wk[0] < `${m}-01` ? `${m}-01` : wk[0], wk[6] > mEnd ? mEnd : wk[6]) : blank());
      }
      box.append(h, g);
      body.append(box);
    }
  }
  body.classList.add('yr-body');

  // Sometime this year: a slim row under it, a place to drop too.
  const some = make('section', 'pm-any yr-later');
  some.dataset.drop = 'year';
  some.append(make('h2', 'pl-label', thisYear ? 'Sometime this year' : `Sometime in ${y}`));
  const chips = make('div', 'pw-list pw-chips');
  chips.dataset.day = '';
  for (const i of later) chips.append(plan.chip(i));
  if (thisYear) chips.append(plan.addRow('year', 'Add'));
  some.append(chips);

  // While a step comes up from the shelf on a phone: twelve big month strips.
  const strips = make('div', 'yr-strips');
  for (let mi = 1; mi <= 12; mi++) {
    const m = `${y}-${pad(mi)}`;
    if (thisYear && m < ym(today)) continue;
    const s = make('div', 'yr-strip');
    s.dataset.drop = `month:${m}`;
    s.append(make('b', '', long(`${m}-15`, { month: 'long', year: 'numeric' })), make('span', '', ' · sometime this month'));
    strips.append(s);
  }

  const top = make('div', 'pw-main yr-main');
  top.append(body, some, strips);
  const wrap = make('div', `pw-wrap pw-planner yr-planner yr-f-${face}${one ? ' one' : ''}`);
  wrap.append(top, plan.shelfEl());
  plan.sheet.replaceChildren(head, wrap);
  plan.restore?.(plan.sheet, held);
  plan.just = null;
}
