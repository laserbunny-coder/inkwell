// Month: a calendar grid (Dec 2026, replacing the four-week rows). Seven
// columns from the day the week starts on, five or six rows. A cell shows its
// date, up to three of its lines and "+N more"; the days of the months either
// side are faint, today's date is in the accent. Lines drop onto a cell, at a
// place among its lines, and move from cell to cell. Under the grid, one slim
// "Any day this month" row holds the month's loose lines (and the weeks'
// loose ones), and under that the same steps shelf as on Week. On a phone a
// cell shows dots, and a tap goes into that day.
// No new data: day, span week and span month, as Plan writes them.
import { make } from './dom.js';
import { topStrips, laneMap, rowLanes } from './dayblocks.js';
import { media } from './device.js';
import { addDays, dateOf, isoOf, spanOf, weekOf, weekPlan } from './tasks.js';

const hover = media('mouse');
const ym = (iso) => String(iso || '').slice(0, 7);
const long = (iso, o) => dateOf(iso).toLocaleDateString('en-US', o);
const SHOW = 3; // lines a cell shows before "+N more"

// The month (YYYY-MM) n months from the one a date is in.
export function monthStep(iso, n) {
  const d = dateOf(`${ym(iso)}-15`);
  d.setMonth(d.getMonth() + n);
  return isoOf(d).slice(0, 7);
}

// The weeks a month's grid shows: from the week the 1st is in to the week
// the last day is in. → [first day of each week]
export function monthWeeks(m) {
  const last = addDays(`${monthStep(`${m}-01`, 1)}-01`, -1);
  const out = [];
  for (let w = weekOf(`${m}-01`)[0]; w <= last; w = addDays(w, 7)) out.push(w);
  return out;
}

// What the grid shows. → { weeks: [{ w, days: [{ iso, open, done }] }], loose }
export function monthModel(items, m, today = isoOf()) {
  const weeks = monthWeeks(m).map((w) => {
    const p = weekPlan(items, w, today);
    return { w, days: p.days.map((d) => ({ iso: d.iso, today: d.today, open: d.open.filter((i) => !i.ghost && !i.task.habit), done: d.done.filter((i) => !i.occ && i.task.day === d.iso) })), tray: p.tray };
  });
  const thisMonth = m === ym(today);
  const mine = items.filter((i) => i.mine && !i.ghost && !i.row.fields?.done);
  const month = mine.filter((i) => {
    const s = spanOf(i.task);
    if (!s || s.kind !== 'month') return false;
    const sm = ym(s.start || today);
    return sm === m || (thisMonth && sm < m);
  });
  // A week's loose lines show in the month most of the week is in.
  const week = weeks.filter((x) => ym(weekOf(x.w)[3]) === m).flatMap((x) => x.tray);
  return { weeks, loose: [...month, ...week.filter((i) => !month.includes(i))] };
}

// plan: the Plan whose sheet this draws into.
export function drawMonth(plan) {
  const today = plan.today;
  const m = ym(plan.week || today);
  const thisMonth = m === ym(today);
  const { weeks, loose } = monthModel(plan.items || [], m, today);
  const held = plan.held?.(plan.sheet);
  const one = plan.oneColumn();
  const head = plan.planTop({ title: long(`${m}-15`, { month: 'long', year: 'numeric' }), month: m, thisWeek: thisMonth, prev: 'month-prev', next: 'month-next', now: 'month-now', nowLabel: 'This month' });

  const grid = make('div', `pm-grid${hover.matches && !one ? '' : ' dots'}`);
  const names = make('div', 'pm-names');
  for (const d of weekOf(weeks[0].w)) names.append(make('span', '', long(d, { weekday: 'short' })));
  grid.append(names);
  const blocks = plan.blocks || [];
  const lanes = laneMap(blocks);
  for (const wk of weeks) {
    const row = make('div', 'pm-row');
    const rs = wk.days[0].iso;
    const re = wk.days[6].iso;
    const nl = blocks.length ? rowLanes(blocks, rs, re, lanes) : 0;
    const no = make('button', 'pm-wk');
    no.type = 'button';
    no.dataset.act = 'to-week';
    no.dataset.week = wk.w;
    no.title = 'Open this week';
    no.setAttribute('aria-label', `Open the week of ${long(wk.w, { month: 'long', day: 'numeric' })}`);
    row.append(no);
    for (const d of wk.days) {
      const other = ym(d.iso) !== m;
      const cell = make('section', `pm-cell${d.today ? ' today' : ''}${other ? ' other' : ''}${d.iso < today ? ' past' : ''}`);
      cell.dataset.day = d.iso;
      const h = make('button', 'pm-h');
      h.type = 'button';
      h.dataset.act = 'open-day';
      h.title = `Open ${long(d.iso, { weekday: 'long', month: 'long', day: 'numeric' })}`;
      h.append(make('b', '', String(dateOf(d.iso).getDate())));
      // Blocked-out days: a strip with the name across the top of the days.
      const strips = nl ? topStrips(blocks, d.iso, rs, re, 0) : null;
      if (strips) cell.append(strips);
      cell.append(h);
      const lines = [...d.open, ...d.done];
      const l = make('div', 'pw-list');
      l.dataset.day = d.iso;
      if (grid.classList.contains('dots')) {
        // A phone: a dot a line (filled when done); a tap goes into the day.
        const dots = make('span', 'pm-dots');
        for (const i of lines.slice(0, 6)) { const dt = make('i', i.row.fields?.done ? 'on' : ''); const c = plan.areaColour(i); if (c) dt.style.setProperty('--ac', c); dots.append(dt); }
        if (lines.length > 6) dots.append(make('em', '', `+${lines.length - 6}`));
        l.append(dots);
        for (const i of lines) { const c = plan.chip(i, { small: true }); c.classList.add('pm-hid'); l.append(c); }
        cell.dataset.act = 'open-day';
      } else {
        const show = Math.max(1, SHOW - nl); // a chip fewer a lane of blocks
        lines.forEach((i, k) => { const c = plan.chip(i, { small: true }); if (k >= show) c.classList.add('pm-hid'); l.append(c); });
        if (lines.length > show) {
          const more = make('button', 'pm-more', `+${lines.length - show} more`);
          more.type = 'button';
          more.dataset.act = 'open-day';
          more.title = 'Open this day';
          l.append(more);
        }
      }
      cell.append(l);
      row.append(cell);
    }
    grid.append(row);
  }

  // Any day this month: a slim row under the grid, a place to drop too.
  const any = make('section', 'pm-any');
  any.dataset.drop = `month:${m}`;
  any.append(make('h2', 'pl-label', thisMonth ? 'Any day this month' : `Any day in ${long(`${m}-15`, { month: 'long' })}`));
  const chips = make('div', 'pw-list pw-chips');
  chips.dataset.day = '';
  for (const i of loose) chips.append(plan.chip(i));
  chips.append(plan.addRow(`month:${m}`, 'Add'));
  any.append(chips);

  const top = make('div', 'pw-main pm-main');
  top.append(grid, any);
  const wrap = make('div', `pw-wrap pw-planner pm-planner${one ? ' one' : ''}`);
  wrap.append(top, plan.shelfEl());
  plan.sheet.replaceChildren(head, wrap);
  plan.restore?.(plan.sheet, held);
  plan.just = null;
}
