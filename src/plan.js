// The plan. Today is one room in three words: Page (the day's page, with its
// plan beside or on top), Plan (one outline from today outward) and Calendar
// (Day, Week, Six weeks: ahead.js, and Pace: what you planned against what it
// really took). Tasks are
// ordinary lines with a day (see tasks.js), gathered here from wherever they
// live. Plain text on hairlines; nothing is copied.

import { doubleTaps } from './doubletap.js';
import { popMenu, askText } from './menu.js';
import { trash, restore } from './trash.js';
import { groupWord, loadTasks, dayPlan, weekPlan, planSettings, savePlanSettings, setTask, unTask, tickTask, tookTask, startTimer, stopTimer, addTask, renameTask, arrange, arrangeCarried, weave, plainLine, timed, span, hours, isoOf, addDays, dateOf, weekOf, dayWord, TASKS_PAGE, ensureHome, tasksHome, boardTheirs, ownerOf, stepsPage, stepsHome, moveTask, isStretch, stretchWord, isRepeat, repeatWord, readDays, parseAdd, history, occItem, setRepeat, skipTask, rollTicked, dow, setWhen, whenSnap, whenBack, rankAll, horizon, whenHeadings, whenOf, whenWord, spanOf, taskOf, weekNumber, weekStart, setWeekStart } from './tasks.js';
import { pickWhen, currentChoice } from './when.js';
import { areas, liveWorlds } from './library.js';
import { moveEntry } from './move.js';
import { clockWord } from './calendar.js';
import { drawCalendar } from './plancal.js';
import { children, getEntry, isTrashed } from './db.js';
import { media, isTouch } from './device.js';
import { make } from './dom.js';
import { Now } from './now.js';
import { drawYear, setYearFace } from './year.js';
import { loadBlocks, blockBox, BlockGestures, topStrips } from './dayblocks.js';
import { drawMonth, monthStep } from './month.js';
import { isLight, lineName } from './firstlight.js';
import { isTraining } from './training.js';
import { PlanLines } from './planlines.js';
import { zoomTo } from './nowpage.js';
import { inPane } from './panes.js';
import { byProjectGroup, shelfOpen, setShelfOpen } from './steps.js';
import { Pick, Shelf, unplannedOf, timeOf, parseKey, moveTo, stopKey, rulerDrops } from './zoomtime.js';
import { StepShelf, wireEditing } from './stepshelf.js';

const ICON = {
  play: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M4 2.5v11l9-5.500z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor"/></svg>',
  check: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M3 8.500l3.200 3.200L13 4.800" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
// Today in three words, each with one job: Page (where you write today),
// Plan (where you decide what's when: one list from today outward) and
// Calendar (where you look: the same plan drawn on time, with a zoom of Day,
// Week and Six weeks, and Pace while time estimates are on). On a computer
// the first is "Today": the page and the plan together. Keys: Alt + 1, 2, 3.
const CAL = new Set(['calday', 'week', 'ahead']);
export const isCal = (tab) => CAL.has(tab);
// A remembered place or an old link: What's when is Plan now.
// Plan's own list and Pace went with the old layout (Nov 17 2026): they open Today and Week.
export const tabFor = (tab) => (tab === 'when' || tab === 'plan' ? 'day' : ['now', 'day', 'year', ...CAL].includes(tab) ? tab : 'week');
// Today's three faces on the zoom (Nov 2026): the list, the day's page, the hours.
// Page on the left, then the two task faces side by side (Nov 28 2026, his ask).
export const FACES = [['page', 'Page', 'Today’s page'], ['list', 'List', 'Today’s list, with the events of the day'], ['hours', 'Hours', 'Today by the hour']];
export function todayFace() { try { const f = localStorage.getItem('todayFace'); return FACES.some((x) => x[0] === f) ? f : 'list'; } catch { return 'list'; } }
export function faceTo(face) { try { localStorage.setItem('todayFace', face); } catch { /* no storage here */ } }
// Any day's face (Nov 26 2026): the list, the page and the hours of the day shown, not only today.
export const facePlace = (face, day, today = day) => (face === 'page' ? { view: 'notebook', pageId: `day-${day}` } : { view: 'plan', tab: face === 'hours' ? 'calday' : 'day', ...(day !== today ? { day } : {}) });
const clip = (t, n = 40) => { const s = String(t || 'Untitled').replace(/\s+/g, ' ').trim() || 'Untitled'; return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const hover = media('mouse');
const long = (iso, opts) => dateOf(iso).toLocaleDateString('en-US', opts);
// "12:04" while a timer runs.
const clock = (task, now) => {
  const s = Math.floor(((task.log || []).reduce((a, [x, y]) => a + Math.max(0, y - x), 0) + (task.run ? Math.max(0, now - task.run) : 0)) / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
};

// hooks: view() → the view showing, changed(rows) (rows this wrote, for the
// page that may have them open), openEntry(id), go(place), toast(text),
// off(name) → is that part switched off under Look, beside(id) → a way to
// open that entry beside (null when there's none), ahead() → the lanes and
// dates for Weeks ahead, talk() → a way to open Claude beside (or null).
// steps is where a project's own tasks show on its page.
// Your order on a day's list (the same as tasks.js keeps it).
const orderOf = (a, b) => (a.task.order || 0) - (b.task.order || 0) || (a.row.created_at || 0) - (b.row.created_at || 0) || (a.row.id < b.row.id ? -1 : 1);

export class Plan {
  constructor({ box, sheet, steps = null, hooks }) {
    this.box = box;
    this.sheet = sheet;
    this.steps = steps;
    this.hooks = hooks;
    this.day = null; // the day whose plan sits on the day page
    this.world = null; // the project whose steps show on its page
    this.allDone = false;
    this.tab = 'week';
    this.week = null; // any day of the week shown (null: this week)
    this.items = [];
    this.free = 45;
    this.dayEnd = 22; // the hour the day ends, for "left today"
    this.cal = []; // calendar events for the days showing
    this.calKey = '';
    this.took = null; // the task just ticked, asked how long it took
    this.just = null;
    for (const el of [box, sheet, steps].filter(Boolean)) {
      el.addEventListener('click', (e) => { if (el === sheet && e.target.closest?.('[data-now]')) { this.now.click(e); return; } this.click(e); });
      el.addEventListener('keydown', (e) => this.key(e));
      el.addEventListener('dblclick', (e) => this.dblclick(e));
      el.addEventListener('contextmenu', (e) => {
        const row = e.target.closest('[data-task]');
        if (!row || e.target.closest('input')) return;
        e.preventDefault();
        this.menu(this.item(row.dataset.task), row, { left: e.clientX, top: e.clientY });
      });
      if (el !== steps) this.drags(el);
      // With a mouse, a Today line held still and let go brings up its menu (a phone's hold does too).
      if (el !== steps) this.mouseHold(el);
      // On a phone: a tap types in a task's words, a double tap zooms into it.
      if (el !== steps) doubleTaps(el, (t) => {
        const row = t.closest?.('.pl-task.pl-ol[data-task]');
        // Anywhere on the line counts, but the tick box, the buttons and the lines under it.
        return row && !this.picking && !t.closest('.pl-check, .pl-kids, .pl-play, a, button:not(.pl-grip, .pl-words)') ? row.dataset.task : null;
      }, (id) => {
        const i = this.item(id);
        if (!i) return;
        if (document.activeElement?.classList?.contains('pl-rename')) document.activeElement.blur(); // keeps what was typed
        this.open(i);
      });
    }
    wireEditing(sheet);
    // A line's words on the Week, typed in place: saved when you leave them
    // (Enter or Esc leaves); the week isn't redrawn under the caret meanwhile.
    sheet.addEventListener('focusin', (e) => {
      const w = e.target.closest?.('[data-wed]');
      if (!w) return;
      this.renaming = true;
      w.dataset.was = w.textContent;
      const row = w.closest('[draggable]');
      if (row) row.draggable = false;
    });
    sheet.addEventListener('focusout', async (e) => {
      const w = e.target.closest?.('[data-wed]');
      if (!w) return;
      const row = w.closest('[data-move]');
      if (row && hover.matches) row.draggable = true;
      const text = w.textContent.replace(/\s+/g, ' ').trim();
      this.renaming = false;
      if (text && text !== (w.dataset.was || '').trim()) { const r = await renameTask(w.dataset.wed, text); if (r) return this.wrote([r]); }
      else if (!text) w.textContent = w.dataset.was || '';
      setTimeout(() => this.caughtUp(), 0);
    });
    sheet.addEventListener('keydown', (e) => {
      const w = e.target.closest?.('[data-wed]');
      if (!w) return;
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') w.textContent = w.dataset.was || w.textContent; w.blur(); return; }
      if (e.altKey && !e.ctrlKey && !e.shiftKey && /^Digit[0-7]$/.test(e.code)) { e.preventDefault(); e.stopPropagation(); w.blur(); this.dayKey(w.dataset.wed, Number(e.code.slice(5))); }
    }, true);
    // Ctrl + Z on Week and Month (out of text): the last change made here goes back.
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || !this.undos.length) return;
      if (!this.pageShown || !['week', 'ahead', 'year'].includes(this.tab)) return;
      const a = document.activeElement;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      if (document.querySelector('.pop-menu, .ask-backdrop')) return;
      e.preventDefault();
      this.undos.pop()();
    });
    // Every Undo offered on a toast is also Ctrl + Z's, newest first, back
    // through the last 50 (twenty deletes, twenty Ctrl + Z's).
    const said = hooks.toast;
    if (said) hooks.toast = (text, act, ...rest) => said(text, act?.label === 'Undo' && act.run ? { ...act, run: this.addUndo(act.run) } : act, ...rest);
    // On a phone: Page, Plan, When, Week, Ahead, in one row above the day.
    this.phoneSw = make('nav', 'tp-switch');
    this.phoneSw.hidden = true;
    box.before(this.phoneSw);
    this.now = new Now(this);
    this.zpick = new Pick(this);
    this.blockGestures = new BlockGestures(this);
    this.shelf = new Shelf(this);
    rulerDrops(this, Plan);
  }

  item(id) { return this.items.find((i) => i.row.id === id) || null; }
  get today() { return isoOf(); }
  // The day's page never shows the plan (Nov 28 2026, his note): List is the
  // day's tasks, Page is the journal and what was saved through the day.
  get dayShown() { return false; }
  get pageShown() { return this.hooks.view() === 'plan'; }
  get stepsShown() { return !!this.world && !!this.steps && this.hooks.view() === 'world'; }

  // The end of a day's list (or of the tray): where something new goes.
  lastOrder(day) {
    return Math.max(0, ...this.items.filter((i) => (i.task.day || null) === (day || null)).map((i) => i.task.order || 0)) + 1;
  }

  // ---------- showing ----------

  // The day page calls this whenever it opens a page: a day gets its plan.
  async showDay(page) {
    this.day = page?.kind === 'day' ? page.title : null;
    this.took = this.just = null;
    this.box.hidden = true;
    this.box.replaceChildren();
    this.phoneShow(!!this.day && !hover.matches);
  }

  // A project's page calls this when it opens: its own tasks, wherever in
  // the project they're written.
  async showSteps(world) {
    if (this.world?.id !== world?.id) { this.allDone = false; this.peekDone = false; }
    this.world = world || null;
    if (this.world) await this.refresh();
    else this.steps?.replaceChildren();
  }

  async showPage(place) {
    // 'day' is today's plan on its own: what "Plan" shows beside another page.
    // What's when is Plan now; Week, Weeks ahead and Pace are zooms of Calendar.
    this.tab = tabFor(place.tab);
    this.week = place.week || null;
    // The zoom (Part 2): a line opened on the Now stop without moving it.
    this.lineId = this.tab === 'now' ? place.line || null : null;
    // The zoom (Part 3): another day, gone into from the Week (Today's stop).
    // Any day's list or hours (Nov 26 2026: the arrows step through the days).
    this.dayAt = (this.tab === 'day' || this.tab === 'calday') && place.day && place.day !== this.today ? place.day : null;
    this.sheet.dataset.tab = this.tab;
    await this.refresh();
  }

  // Something changed that the plan may show: look again, once things settle.
  soon() {
    if (this.writing) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 150);
  }

  async refresh() {
    // A repeating task ticked in its words on a page moves on to its next day.
    if (!this.rolling) {
      this.rolling = true;
      try { const rolled = await rollTicked(); if (rolled.length) await this.hooks.changed?.(rolled); } catch (e) { console.warn(e); } finally { this.rolling = false; }
    }
    if (!this.dayShown && !this.pageShown && !this.stepsShown) return;
    const turn = (this.turn = (this.turn || 0) + 1);
    const cal3 = this.pageShown && ['week', 'ahead', 'year'].includes(this.tab);
    const [items, settings, areaList, blocks] = await Promise.all([loadTasks(undefined, { withAway: this.stepsShown && !this.dayShown && !this.pageShown }), planSettings(), cal3 ? areas() : null, cal3 ? loadBlocks() : null]);
    if (turn !== this.turn) return;
    // Lines that come by themselves each day (Training, Part 6): once made, look again.
    if (this.hooks.daily && !this.dailying) {
      this.dailying = true;
      let made = [];
      try { made = (await this.hooks.daily(items, this.today)) || []; } catch (e) { console.warn(e); } finally { this.dailying = false; }
      if (made.length) { await this.hooks.changed?.(made); return this.refresh(); }
    }
    if (this.pageShown && this.tab === 'now') { await this.now.load(); if (turn !== this.turn) return; }
    this.items = items;
    this.free = settings.free;
    this.dayEnd = settings.dayEnd;
    this.targets = settings.areas;
    this.parts = settings.parts;
    if (areaList) this.areaList = areaList;
    if (blocks) this.blocks = blocks;
    // The steps shelf under Week and Month reads its areas and outlines.
    if (this.pageShown && ['week', 'ahead', 'year'].includes(this.tab)) {
      this.stepShelf ||= new StepShelf(this);
      await this.stepShelf.load();
      if (turn !== this.turn) return;
    }
    if (Number.isFinite(settings.weekStart) && settings.weekStart !== weekStart()) setWeekStart(settings.weekStart);
    this.looseColour = settings.looseColour || '';
    this.loadCalendar(turn);
    this.redraw();
    this.tickClock();
  }

  redraw() {
    if (this.renaming) { this.missed = true; return; }
    if (this.dayShown) this.drawDay();
    if (this.stepsShown) this.drawSteps();
    if (this.pageShown) {
      if (this.tab === 'now') this.now.draw();
      else if (this.tab === 'ahead') drawMonth(this);
      else if (this.tab === 'day') { this.drawDay(this.sheet, this.dayAt || this.today); this.sheet.prepend(this.zoomTop()); }
      else if (this.tab === 'year') drawYear(this);
      else if (this.tab === 'calday') this.drawCalDay();
      else this.drawWeek();
    }
    // A day asked for from elsewhere (a day pill, a day on the Year) flashes once it's drawn.
    const f = this.flashNext;
    if (f && this.pageShown && ['week', 'ahead'].includes(this.tab) && this.sheet.querySelector(`.pw-day[data-day="${f.day}"], .pm-cell[data-day="${f.day}"]:not(.other)`)) {
      this.flashNext = null;
      requestAnimationFrame(() => this.jumpTo(f.day, f.id));
    }
    if (this.tab === 'year') this.blockGestures?.paint();
    this.zpick?.paint();
    this.shelf?.draw();
    this.lines?.sweep();
    this.hooks.redrawn?.();
  }

  // Calendar events for the days showing: what's kept draws at once, and the
  // latest follows when it differs.
  loadCalendar(turn) {
    const week = this.pageShown && this.tab === 'week' ? weekOf(this.week || this.today) : null;
    const range = this.dayShown ? [this.day, this.day] : week ? [week[0], week[6]] : this.pageShown && ['day', 'calday'].includes(this.tab) ? [this.dayAt || this.today, this.dayAt || this.today] : this.pageShown && ['now', 'plan'].includes(this.tab) ? [this.today, this.today] : null;
    if (!range || !this.hooks.calendar) { this.cal = []; this.calKey = ''; return; }
    const key = range.join('|');
    const got = this.hooks.calendar(range[0], range[1]);
    if (got.now) this.cal = got.now;
    else if (key !== this.calKey) this.cal = [];
    this.calKey = key;
    got.fresh.then((list) => {
      if (turn !== this.turn || !list || JSON.stringify(list) === JSON.stringify(this.cal)) return;
      this.cal = list;
      this.redraw();
    });
  }

  // One calendar event, said quietly.
  eventLine(e, cls) {
    const el = make('div', `${cls}${!e.allDay && e.end < Date.now() ? ' past' : ''}`);
    el.dataset.event = e.id;
    const dot = make('i');
    if (e.color) dot.style.background = e.color;
    const mins = e.allDay ? 0 : Math.round((e.end - e.start) / 6e4);
    el.append(dot, make('span', 'ev-t', e.allDay ? 'All day' : clockWord(e.start)), make('span', 'ev-w', e.title));
    if (mins && cls === 'pl-ev') el.append(make('span', 'ev-d', span(mins)));
    el.title = `${e.title}${e.allDay ? '' : ` · ${clockWord(e.start)} to ${clockWord(e.end)}`}${e.calendar ? ` · ${e.calendar}` : ''}`;
    return el;
  }

  // An event in a woven plan: fixed at its place; tasks go above or below it.
  wovenEvent(e, at) {
    const el = this.eventLine(e, 'pl-ev');
    el.classList.add('pl-wev');
    el.dataset.at = String(at);
    return el;
  }


  // After the plan writes: the open page hears about it, and the plan redraws.
  async wrote(rows) {
    const list = [rows].flat().filter(Boolean);
    this.writing = true;
    try { if (list.length) await this.hooks.changed?.(list); } finally { this.writing = false; }
    await this.refresh();
  }

  // What's typed in an "add" box, and where the caret is, survive a redraw.
  // Words left in a box you've stepped out of survive too (a sync or the
  // calendar arriving redraws the list; the words mustn't go with it).
  held(root) {
    const el = document.activeElement;
    const focused = el && root.contains(el) && el.matches('input[data-add]') ? el.dataset.add : null;
    const words = [...root.querySelectorAll('input[data-add]')].filter((i) => i.value).map((i) => [i.dataset.add, i.value]);
    return focused || words.length ? { key: focused, value: focused ? el.value : '', words } : null;
  }
  restore(root, held) {
    if (!held) return;
    const boxes = [...root.querySelectorAll('input[data-add]')];
    for (const [key, value] of held.words) { const i = boxes.find((x) => x.dataset.add === key); if (i && !i.value) i.value = value; }
    const el = held.key && boxes.find((i) => i.dataset.add === held.key);
    if (!el) return;
    el.value = held.value;
    el.focus({ preventScroll: true });
  }
  // The add box being typed in, if it's in this list: kept in place through a
  // redraw rather than drawn anew, because a phone's keyboard closes when the
  // box it types into is taken away (and focusing a new one doesn't reopen it).
  typingIn(box, key) {
    const el = document.activeElement;
    if (!el?.matches?.('input[data-add]') || el.dataset.add !== key || !box.contains(el)) return null;
    const row = el.closest('.pl-add');
    const list = row?.parentElement;
    return list?.classList.contains('pl-list') ? { row, list } : null;
  }
  // Fills a list around its add row: `before` above it, `after` below. The
  // row itself never leaves the page, so the caret and the keyboard stay.
  fillAround(list, row, before, after) {
    for (const el of [...list.children]) if (el !== row) el.remove();
    row.before(...before);
    row.after(...after);
  }

  // The zoom's quiet strip under Today's date: the list, the day's page and the
  // hours. Anything that isn't one of Today's faces has no strip: the ruler at
  // the bottom says where you are.
  facesRow(current, day = this.dayAt || this.today) {
    const here = current === 'page' ? 'page' : current === 'calday' ? 'hours' : current === 'day' ? 'list' : null;
    if (!here) { const none = make('span', 'zm-nofaces'); none.hidden = true; return none; }
    const row = make('nav', 'zm-faces');
    row.setAttribute('aria-label', 'Today as');
    for (const [id, label, title] of FACES) {
      const b = make('button', '', label);
      b.type = 'button';
      b.dataset.face = id;
      b.title = title;
      if (id === here) b.setAttribute('aria-current', 'page');
      b.addEventListener('click', () => { faceTo(id); if (id !== here) this.hooks.go(facePlace(id, day, this.today)); });
      row.append(b);
    }
    return row;
  }
  // The top of a day's list or hours: the same head as the day's page (Nov 28
  // 2026, his note: "as long as the controls are the same place up top"),
  // so List, Page and Hours switch without anything moving: "Today" (or
  // "Daily page") over the date, the arrows to the days on either side
  // (Shift + Left and Right) at the right, and the faces under the title.
  // Today's list then has the two ends of the day, below the faces.
  zoomTop(face = 'day') {
    const day = this.dayAt || this.today;
    const isToday = day === this.today;
    const head = make('header', 'zm-head zm-today-top');
    head.append(make('div', 'panel-label zm-kind', isToday ? 'Today' : 'Daily page'));
    const row = make('div', 'nb-head zm-headrow');
    const title = make('h1', 'zm-title', isTouch() ? long(day, { weekday: 'short', month: 'short', day: 'numeric' }) : long(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }));
    if (isTouch()) title.title = long(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const btn = (act, label, aria) => { const b = make('button', 'ghost-btn', label); b.type = 'button'; b.dataset.act = act; b.setAttribute('aria-label', aria); b.title = aria; return b; };
    const date = make('label', 'ghost-btn nb-date zm-date');
    date.setAttribute('aria-label', 'Go to a date');
    date.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg><input type="date">';
    // The picker opens on the day shown.
    date.querySelector('input').value = day;
    date.querySelector('input').addEventListener('change', (e) => {
      const to = e.target.value;
      if (to) zoomTo({ place: to === this.today ? { view: 'plan', tab: face } : { view: 'plan', tab: face, day: to }, way: to < day ? 'prev' : 'next' });
    });
    row.append(title, make('span', 'spacer'), btn('day-prev', '‹', 'The day before (Shift + Left)'));
    if (!isToday) row.append(btn('day-today', 'Today', 'Back to today'));
    row.append(btn('day-next', '›', 'The day after (Shift + Right)'), date);
    const faces = make('nav', 'tp-switch');
    faces.append(this.facesRow(face, day));
    head.append(row, faces);
    if (isToday && face === 'day') {
      // The two ends of the day live here (and in Ctrl + K), under the faces.
      const ends = make('div', 'zm-ends');
      const n = this.now;
      if (n.morning({ dp: dayPlan(this.items || [], this.today, this.today) })) ends.append(n.btn('talkday', 'Talk the day through', 'link', 'T'));
      if (n.evening()) ends.append(n.btn('closeday', 'Close the day', 'link', 'C'));
      if (ends.childElementCount) head.append(ends);
    }
    return head;
  }
  // Into a day from the Week (the zoom): today is the Today stop; another day
  // is its list on that stop.
  intoDay(day) {
    if (!day) return null;
    return zoomTo({ place: day === this.today ? { view: 'plan', tab: 'day' } : { view: 'plan', tab: 'day', day }, way: 'in' });
  }
  dayStep(n) {
    const d = addDays(this.dayAt || this.today, n);
    const tab = this.tab === 'calday' ? 'calday' : 'day';
    return zoomTo({ place: d === this.today ? { view: 'plan', tab } : { view: 'plan', tab, day: d }, way: n < 0 ? 'prev' : 'next' });
  }

  switchRow(current) { return this.facesRow(current); }
  // A day's page: Today's faces under its title, on both devices.
  phoneShow(on) {
    const nb = this.box.closest('.notebook');
    const sw = this.phoneSw;
    if (!nb) return;
    // The zoom: the day's page is one of Today's faces, so it shows the page (its
    // plan is the List face), with the faces under the title on both devices.
    nb.classList.toggle('tp-on', !!on);
    if (on) nb.dataset.tp = 'page'; else delete nb.dataset.tp;
    // Every day's page has its faces (Nov 26 2026), not only today's.
    if (sw) { sw.hidden = !this.day; if (this.day) sw.replaceChildren(this.facesRow('page', this.day)); }
  }
  // Open one of Today's faces: Now, the day's page, its list, or by the hour.
  goTab(id) {
    if (id === 'now') return this.hooks.go({ view: 'plan', tab: 'now' });
    if (id === 'page') return this.hooks.go({ view: 'notebook', pageId: `day-${this.today}` });
    if (id === 'cal') return this.hooks.go({ view: 'plan', tab: 'calday' });
    return this.hooks.go({ view: 'plan', tab: id === 'plan' ? 'day' : id });
  }

  // "From a project": a project's lines open next to the plan (beside it on
  // a computer, in the bottom half on a phone), to drag onto it.
  pullButton() {
    if (!this.hooks.pull) return null;
    const b = make('button', 'ghost-btn pl-pull', 'From a project');
    b.dataset.act = 'pull';
    b.title = 'Open a project next to the plan and drag its steps in';
    b.setAttribute('aria-pressed', String(!!this.hooks.pulling?.()));
    return b;
  }

  // ---------- Day ----------

  // A day's list, as the plan on its page and as Today in the outline: the
  // tasks from earlier days (folded past three), today's own in your order
  // with events woven in, Add a task, then what's done.
  dayBits(day) {
    const today = this.today;
    const p = dayPlan(this.items, day, today);
    const evs = this.cal.filter((e) => e.day === day);
    // A repeat's missed day stays in sight on top: it isn't stuck, it comes
    // round again by itself, so it never hides in the fold.
    const missed = p.carried.filter((i) => isRepeat(i.task));
    const old = p.carried.filter((i) => !isRepeat(i.task));
    const early = day === today ? this.earlyLine(old) : null;
    const showOld = !early || early.open;
    // Woven: timed events sit among the tasks, at their place in the day; all-day
    // ones (and every event, with "Events among the tasks" off) stay on top.
    const woven = true;
    const timed = woven ? evs.filter((e) => !e.allDay) : [];
    const top = woven ? evs.filter((e) => e.allDay) : evs;
    const cal = make('div', 'pl-cal');
    cal.setAttribute('aria-label', 'On your calendar');
    for (const e of top) cal.append(this.eventLine(e, 'pl-ev'));
    cal.hidden = !top.length;
    // The Morning label below carries the line under the all-day events.
    if (this.partsShown()) cal.classList.add('parted');
    const row = (i) => this.taskRow(i, { next: day === today && i === p.next, inplace: !!i.row.fields?.done, outline: true });
    // Done tasks stay where they were in your order; with "Done tasks in the
    // list" off they're out of sight, under one faint "3 done" line.
    const { list: open, hid } = this.withDone(p.open, p.done, (i) => i.task.day === day || (i.ghost && i.occ === day));
    const above = [
      ...missed.flatMap((i) => this.taskRow(i, { carried: true, next: day === today && i === p.next, outline: true })),
      ...(early ? [early.el] : []),
      ...(showOld ? old.flatMap((i) => this.taskRow(i, { carried: true, next: day === today && i === p.next, outline: true })) : []),
      ...(timed.length ? weave(open, timed, day, Date.now(), today).flatMap((x) => (x.event ? [this.wovenEvent(x.event, x.at)] : row(x.item))) : open.flatMap(row))
    ];
    const below = hid ? [this.doneLine(hid)] : [];
    return { p, evs, cal, above: this.withParts(above, day), below };
  }

  // The zoom's two quiet dividers, Afternoon and Evening (Part 3). They are
  // places in the day's order, never clock times: settings-plan fields.parts
  // { day: { aft, eve } } holds each as an order value (a task whose order is
  // above it comes after it). Never set: both sit at the end.
  partsOf(day) {
    const p = this.parts?.[day] || {};
    const aft = Number.isFinite(p.aft) ? p.aft : Infinity;
    const eve = Number.isFinite(p.eve) ? Math.max(p.eve, aft) : Infinity;
    return { aft, eve };
  }
  partsShown() { return true; }
  withParts(above, day) {
    if (!this.partsShown()) return above;
    const at = this.partsOf(day);
    // Morning is simply the top of the day, so its label never moves: a plain
    // heading like the other two, but not a place you drag.
    const morn = make('div', 'pl-morn');
    morn.append(make('span', 'pl-part-l', 'Morning'));
    const out = [morn];
    const put = { aft: false, eve: false };
    const divider = (k) => {
      const d = make('div', 'pl-part');
      d.dataset.task = `part:${k}`;
      d.dataset.part = k;
      d.dataset.move = '1';
      if (hover.matches) { d.draggable = true; d.title = 'A place in the order, not a time: drag it, or drag a line past it'; }
      d.append(make('span', 'pl-part-l', k === 'aft' ? 'Afternoon' : 'Evening'));
      put[k] = true;
      return d;
    };
    for (const el of above) {
      const id = el.classList?.contains('pl-task') && !el.classList.contains('carried') && !el.dataset.ghost ? el.dataset.task : null;
      const o = id ? this.item(id)?.task.order || 0 : null;
      if (o !== null) for (const k of ['aft', 'eve']) if (!put[k] && o > at[k]) out.push(divider(k));
      out.push(el);
    }
    for (const k of ['aft', 'eve']) if (!put[k]) out.push(divider(k));
    return out;
  }
  // A new order with the dividers in it: each takes the place just after the
  // line above it (k + 0.5), and today's order is written as before.
  async settleParts(day, seq) {
    const parts = {};
    let n = 0;
    // Only tasks are numbered (arrange gives them 1, 2, 3): an event woven in
    // between takes no number, or every divider after it lands one task early
    // and a task dropped under Afternoon springs back into the morning (Dec 17 2026).
    for (const x of seq) {
      if (x.classList?.contains('pl-wev')) continue;
      const id = x.dataset?.task || x.id;
      if (id?.startsWith('part:')) parts[id.slice(5)] = n + 0.5;
      else n += 1;
    }
    if (parts.aft !== undefined && parts.eve !== undefined && parts.eve < parts.aft) parts.eve = parts.aft;
    const all = { ...(this.parts || {}) };
    all[day] = { ...(all[day] || {}), ...parts };
    // Only this week's days and later are kept.
    const keep = addDays(this.today, -7);
    for (const d of Object.keys(all)) if (d < keep) delete all[d];
    this.parts = all;
    const row = await savePlanSettings({ parts: all });
    return [row];
  }

  // Open tasks with the done ones among them, each at its place in your order
  // (`here`: done ones that belong to this list's order; the rest go after, in
  // the order they were done). Hidden: only the open ones, and how many are done
  // (a just-ticked one stays in sight for its Undo and "How long?").
  withDone(open, done, here = () => true, by = orderOf) {
    const hide = this.hooks.off?.('donetasks') && !this.peekDone;
    const keep = hide ? done.filter((i) => i.row.id === this.just || i.row.id === this.took) : done;
    const inOrder = keep.filter(here);
    const after = keep.filter((i) => !here(i));
    const list = [...open, ...inOrder].sort(by).concat(after);
    const hid = this.hooks.off?.('donetasks') ? done.length - keep.length || (this.peekDone ? done.length : 0) : 0;
    return { list, hid };
  }

  // "3 done": tap to see them for a moment (until you leave), again to put them away.
  doneLine(n) {
    const b = make('button', `pl-doneline${this.peekDone ? ' open' : ''}`, this.peekDone ? `Hide the ${n} done` : `${n} done`);
    b.dataset.act = 'peek-done';
    b.title = this.peekDone ? 'Put the done tasks out of sight again' : 'Show the done tasks for now (Look: “Done tasks in the list” shows them always)';
    b.setAttribute('aria-expanded', String(!!this.peekDone));
    return b;
  }

  // The list itself, kept in place while something is being typed into it.
  dayListIn(box, day, bits, cls = 'pl-list') {
    const typing = this.typingIn(box, day);
    if (typing) {
      typing.list.dataset.day = day;
      this.fillAround(typing.list, typing.row, bits.above, bits.below);
      return { list: typing.list, typing: true };
    }
    const list = make('div', cls);
    list.dataset.day = day;
    list.append(...bits.above, this.addRow(day, 'Add a task', { pull: true }), ...bits.below);
    return { list, typing: false };
  }

  drawDay(box = this.box, day = this.day) {
    const today = this.today;
    const bits = this.dayBits(day);
    const { p, evs } = bits;
    const held = this.held(box);
    const head = make('div', 'pl-head');
    head.append(make('h2', 'pl-label', 'Plan'));
    const said = [];
    // Order only, never time (Nov 2026): how many, not how long.
    if (p.todo.length) said.push(`${p.todo.length} to do`);
    if (p.done.length) said.push(`${p.done.length} done`);
    head.append(make('span', 'pl-sum', said.join(' · ')));
    const { list, typing } = this.dayListIn(box, day, bits);
    // Today: "Tomorrow and later" folded under the day (open, Tomorrow and This week
    // take a dropped task to push it out), then the rest of the plan as one.
    const more = box === this.box && day === today ? this.furtherLines() : [];
    if (typing) {
      for (const el of [...box.children]) if (el !== list) el.remove();
      box.prepend(head, bits.cal);
      list.after(...more);
    } else {
      box.replaceChildren(head, bits.cal, list, ...more);
      this.restore(box, held);
    }
    box.dataset.n = String(p.todo.length + p.done.length);
    this.just = null;
    if (box === this.box) this.backAgain();
  }


  // Under today's list: one clean thin line, as in Plan, its words ("Tomorrow
  // and later") showing only on hover (a tap opens it on a phone). Opened
  // (kept per device), it shows "Tomorrow · 2", "This week · 4" and
  // "Further out · 127". Each opens Plan; the first two take a dropped task.
  todayRestOpen() { try { return localStorage.getItem('todayRest') === '1'; } catch { return false; } }
  furtherLines() {
    const { heads } = this.whenModel();
    const n = (id) => heads.find((x) => x.id === id)?.items.length || 0;
    const far = ['next', 'month', 'later'].reduce((a, id) => a + n(id), 0) + this.unplanned().length;
    const open = this.todayRestOpen();
    const all = n('tomorrow') + n('week') + far;
    const toggle = this.restLine(all, open, false);
    toggle.dataset.act = 'today-restline';
    toggle.classList.add('pl-today-rest');
    const box = make('div', 'pl-further');
    box.hidden = !open;
    const line = (id, label, count) => {
      const sec = make('section', 'ww-sec folded pl-fline');
      if (id) sec.dataset.bucket = id;
      const hd = make('h2', 'ww-h');
      const b = make('button', 'ww-fold');
      b.dataset.act = 'open-plan';
      if (id) b.dataset.bucket = id;
      b.title = id ? `Open Plan at ${label} (or drop a task here to move it there)` : 'Open Plan: the whole list, from today outward (Alt + 2)';
      b.append(make('span', 'ww-tri', '▸'), make('span', 'ww-name', label), make('span', 'ww-n', count ? String(count) : ''));
      if (!id) b.append(make('span', 'pl-fline-go', 'Open Plan'));
      hd.append(b);
      sec.append(hd);
      if (id) {
        const list = make('div', 'pl-list ww-list');
        list.dataset.bucket = id;
        list.hidden = true;
        sec.append(list);
      }
      box.append(sec);
    };
    line('tomorrow', 'Tomorrow', n('tomorrow'));
    line('week', 'This week', n('week'));
    line(null, 'Further out', far);
    return [toggle, box];
  }

  // A calendar's Day: today's hours, with the tasks placed on them by hand.
  drawCalDay() {
    const day = this.dayAt || this.today;
    const p = dayPlan(this.items, day, this.today);
    const evs = this.cal.filter((e) => e.day === day);
    const woven = true;
    const top = woven ? evs.filter((e) => e.allDay) : evs;
    const cal = make('div', 'pl-cal');
    for (const e of top) cal.append(this.eventLine(e, 'pl-ev'));
    cal.hidden = !top.length;
    this.sheet.replaceChildren(this.zoomTop('calday'), cal, drawCalendar(this, day, [...p.carried, ...p.open], evs));
    this.just = null;
  }
  // The top of a calendar zoom (and of Plan): its name, then From a project and the switch.
  calHead(tab, eyebrow) {
    const head = make('header', 'pl-top');
    const left = make('div');
    left.append(make('div', 'pl-eyebrow', eyebrow), make('h1', '', tab === 'plan' ? 'Plan' : tab === 'calday' ? 'Today' : 'Calendar'));
    const side = make('div', 'pl-side');
    side.append(...[tab === 'plan' || tab === 'week' ? this.pullButton() : null].filter(Boolean), this.switchRow(tab));
    head.append(left, side);
    return head;
  }

  // ---------- earlier days: one line, never a place tasks get stuck ----------

  // Open (unfolded) for the rest of today, once tapped.
  get earlyOpen() { try { return localStorage.getItem('earlyOpen') === this.today; } catch { return false; } }
  set earlyOpen(on) { try { if (on) localStorage.setItem('earlyOpen', this.today); else localStorage.removeItem('earlyOpen'); } catch { /* no storage here */ } }

  // The ones the line's actions move: not a repeat's missed day (it comes
  // round again by itself), and never Nate's.
  earlyIds(carried = dayPlan(this.items, this.today, this.today).carried) {
    return carried.filter((i) => !i.ghost && !i.occ && !isRepeat(i.task) && this.canRemove(i)).map((i) => i.row.id);
  }

  // The line: "▸ 8 from earlier days", To today, Go through, ⋯. Three or fewer
  // never fold; with "Fold earlier days" off under Look they're always open.
  earlyLine(carried, { fold = true } = {}) {
    if (fold && carried.length) return this.earlyQuiet(carried);
    if (carried.length <= 3) return null;
    const foldable = fold && !this.hooks.off?.('foldearlier');
    const open = !foldable || this.earlyOpen;
    const el = make('div', `pl-early${open ? ' open' : ''}`);
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'From earlier days');
    const n = make('button', 'pl-early-n');
    n.dataset.act = 'early-fold';
    n.append(make('span', 'pl-early-tri', foldable ? (open ? '▾' : '▸') : ''), make('span', '', `${carried.length} from earlier days`));
    if (foldable) { n.setAttribute('aria-expanded', String(open)); n.title = open ? 'Fold them into this line' : 'Show them here'; } else if (fold) n.disabled = true;
    else { n.dataset.act = 'open-today'; n.title = 'They wait at the top of today’s plan: open it'; }
    const acts = make('span', 'pl-early-acts');
    const btn = (act, label, title) => { const b = make('button', 'pl-early-b', label); b.dataset.act = act; b.title = title; acts.append(b); return b; };
    btn('early-today', 'To today', `Every one onto today, at the top${hover.matches ? ' (Alt + Shift + T)' : ''}`);
    if (this.hooks.goThrough) btn('thru-carried', 'Go through', 'One at a time: keep it for today, take it off the day, check it off or delete it');
    const more = btn('early-more', '⋯', 'More for these');
    more.classList.add('pl-early-more');
    more.setAttribute('aria-label', 'More for the tasks from earlier days');
    more.setAttribute('aria-haspopup', 'menu');
    el.append(n, acts);
    return { el, open };
  }

  // The zoom (Part 3): one quiet line on top of Today, "3 left from earlier
  // days". It opens the go-through; the small triangle shows them here.
  earlyQuiet(carried) {
    const open = !!this.earlyOpen;
    const el = make('div', `pl-early quiet${open ? ' open' : ''}`);
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'From earlier days');
    const tri = make('button', 'pl-early-tri', open ? '▾' : '▸');
    tri.dataset.act = 'early-fold';
    tri.setAttribute('aria-expanded', String(open));
    tri.setAttribute('aria-label', open ? 'Fold them away' : 'Show them here');
    const n = make('button', 'pl-early-n', `${carried.length} left from earlier days`);
    n.dataset.act = this.hooks.goThrough ? 'thru-carried' : 'early-fold';
    n.title = this.hooks.goThrough ? 'Go through them one at a time: keep it for today, take it off the day, tick it or delete it' : 'Show them here';
    el.append(tri, n);
    return { el, open };
  }

  earlyMenu(anchor) {
    const ids = this.earlyIds();
    if (!ids.length) return;
    popMenu(anchor, [
      { label: `All to today${hover.matches ? '  (Alt + Shift + T)' : ''}`, run: () => this.bringToday() },
      { label: 'All to another day…', run: () => this.pickWhenFor(ids, { anchor }) },
      { label: 'All off the day (they wait under Not planned)', run: () => this.applyWhen(ids, null, '') },
      'sep',
      { label: 'Pick several', run: () => this.startPicking() },
      { label: 'Always show them open', current: !!this.hooks.off?.('foldearlier'), run: () => this.hooks.show?.('foldearlier', !!this.hooks.off?.('foldearlier')) }
    ]);
  }

  // To today: every one from earlier days (or just `ids`) onto today, at the
  // top of today's list in the order they had. Undo puts each one back.
  async bringToday(ids = null) {
    if (!this.items?.length) await this.refresh();
    const today = this.today;
    const p = dayPlan(this.items, today, today);
    const moving = ids || this.earlyIds(p.carried);
    if (!moving.length) { this.hooks.toast?.('Nothing left from earlier days'); return; }
    const rest = p.open.filter((i) => !i.ghost && !moving.includes(i.row.id)).map((i) => i.row.id);
    const seq = [...moving, ...rest];
    const snaps = (await Promise.all(seq.map((id) => whenSnap(id)))).filter(Boolean);
    await this.wrote(await arrange(seq, today));
    this.unselect();
    const words = moving.length === 1 ? `“${clip((await getEntry(moving[0]))?.text)}” moved to today` : `${moving.length} moved to today`;
    this.hooks.toast?.(words, { label: 'Undo', run: async () => {
      const back = [];
      for (const x of snaps) back.push(await whenBack(x));
      await this.wrote(back.filter(Boolean));
      this.hooks.toast?.('Put back as they were');
    } });
  }

  // ---------- picking several ----------

  // On a phone, "Pick several" turns the circles into tick boxes; on a
  // computer Shift + click picks. Either way a bar offers what to do with them.
  startPicking() {
    this.picking = true;
    if (this.dayShown && this.box.querySelector('.pl-early') && !this.earlyOpen && !this.hooks.off?.('foldearlier')) this.earlyOpen = true;
    this.redraw();
    this.pickBar();
  }
  stopPicking() {
    this.picking = false;
    this.unselect();
    this.redraw();
  }

  pickBar() {
    const n = this.sel?.size || 0;
    let bar = document.querySelector('.pl-pickbar');
    for (const el of [this.box, this.sheet, this.steps].filter(Boolean)) el.classList.toggle('picking', !!this.picking);
    if (!n && !this.picking) { bar?.remove(); return; }
    if (!bar) {
      bar = make('div', 'pl-pickbar');
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'The tasks picked');
      bar.addEventListener('click', (e) => this.pickAct(e));
      document.body.append(bar);
    }
    const said = make('b', 'pl-pick-n', n ? `${n} picked` : 'Tap tasks to pick them');
    const b = (act, label, title = '') => { const x = make('button', `pl-pick-b${act === 'del' ? ' danger' : ''}`, label); x.dataset.pick = act; if (title) x.title = title; x.disabled = !n && act !== 'stop'; return x; };
    bar.replaceChildren(said,
      b('today', 'Today'), b('tomorrow', 'Tomorrow'), b('when', 'When…', 'Alt + W'), b('off', 'Off the day', 'Not planned: they wait under Not planned in Plan'),
      b('done', 'Done'), b('del', 'Delete', 'Delete'), b('stop', this.picking ? 'Done picking' : '✕', hover.matches ? 'Let go (Esc)' : 'Stop picking'));
  }

  async pickAct(e) {
    const el = e.target.closest('[data-pick]');
    if (!el) return;
    const act = el.dataset.pick;
    const ids = [...(this.sel || [])];
    const today = this.today;
    if (act === 'stop') return this.stopPicking();
    if (!ids.length) return;
    const done = () => { this.picking = false; this.pickBar(); };
    if (act === 'today') {
      // Ones from earlier days land on top of today, the rest at the end.
      await this.applyWhen(ids, { day: today }, 'Today');
    } else if (act === 'tomorrow') await this.applyWhen(ids, { day: addDays(today, 1) }, 'Tomorrow');
    else if (act === 'when') return this.pickWhenFor(ids, { anchor: el });
    else if (act === 'off') await this.applyWhen(ids, null, '');
    else if (act === 'done') {
      const list = ids.map((x) => this.item(x)).filter((i) => i && !i.ghost && !i.occ && !boardTheirs(i.row, i.task));
      const rows = [];
      for (const i of list) rows.push(await tickTask(i.row.id, true, Date.now()));
      this.unselect();
      await this.wrote(rows.filter(Boolean));
      this.hooks.toast?.(list.length === 1 ? `“${clip(list[0].row.text)}” done` : `${list.length} done`, { label: 'Undo', run: async () => {
        const back = [];
        for (const i of list) back.push(await tickTask(i.row.id, false, Date.now()));
        await this.wrote(back.filter(Boolean));
      } });
    } else if (act === 'del') await this.remove(ids.map((x) => this.item(x)).filter(Boolean));
    done();
  }

  // Back out of a task zoomed into from here: the page is where it was.
  backAgain() {
    const b = this.leftAt;
    if (!b || Date.now() - b.at > 30 * 60000 || !this.box.querySelector(`[data-task="${CSS.escape(b.id)}"]`)) return;
    this.leftAt = null;
    const put = () => { const el = document.scrollingElement; if (el && Math.abs(el.scrollTop - b.y) > 4) el.scrollTop = b.y; };
    requestAnimationFrame(put);
    setTimeout(put, 250);
  }

  // ---------- Steps: a project's tasks on its page ----------

  drawSteps() {
    const box = this.steps;
    const w = this.world;
    const today = this.today;
    const mine = this.items.filter((i) => i.world?.id === w.id);
    const at = (i) => i.task.day || spanOf(i.task)?.start || (spanOf(i.task) ? '9998' : '9999');
    const by = (a, b) => at(a).localeCompare(at(b)) || (a.task.order || 0) - (b.task.order || 0) || (a.row.created_at || 0) - (b.row.created_at || 0);
    const done = mine.filter((i) => i.row.fields?.done);
    // Done steps stay where they were among the rest (or out of sight, under "N done").
    const { list: open, hid } = this.withDone(mine.filter((i) => !i.row.fields?.done), done, () => true, by);
    const held = this.held(box);
    const head = make('h2', 'wp-sec', 'Steps');
    if (mine.length) head.append(make('span', 'wp-more', `${done.length} of ${mine.length} done`));
    // Where a step is written, unless it's the project's own Steps page.
    const place = (i) => (i.root.id === stepsPage(w.id) ? '' : i.root.title || 'Untitled');
    const above = open.flatMap((i) => this.taskRow(i, { when: true, drag: false, place: place(i) }));
    const below = hid ? [this.doneLine(hid)] : [];
    const typing = this.typingIn(box, 'steps');
    if (typing) {
      for (const el of [...box.children]) if (el !== typing.list) el.remove();
      box.prepend(head);
      this.fillAround(typing.list, typing.row, above, below);
    } else {
      const list = make('div', 'pl-list');
      // A life project suggests a first step that fits it ("Book the campsite…").
      const add = this.addRow(null, (w.fields?.life && this.hooks.stepHint?.(w)) || 'Add a step');
      add.querySelector('input').dataset.add = 'steps';
      add.querySelector('input').setAttribute('aria-label', `Add a step to ${w.title || 'this project'}`);
      list.append(...above, add, ...below);
      box.replaceChildren(head, list);
    }
    box.dataset.n = String(mine.length);
    box.dataset.today = today;
    this.restore(box, held);
    this.just = null;
    this.hooks.steps?.();
  }

  addRow(day, placeholder, { pull = false } = {}) {
    // A form, so a phone keyboard's Enter (or Go) sends it like a desktop Enter does.
    const row = make('form', 'pl-add');
    row.noValidate = true;
    row.addEventListener('submit', (e) => { e.preventDefault(); this.add(input); });
    // A click anywhere on the row goes into the box, as it did when the row was a label.
    row.addEventListener('click', (e) => { if (e.target !== input && !e.target.closest('.pl-from-project')) input.focus(); });
    const ring = make('span', 'pl-check ghost');
    ring.setAttribute('aria-hidden', 'true');
    const input = make('input');
    input.type = 'text';
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    // "Enter", not "Done": the keyboard stays up for the next one.
    input.setAttribute('enterkeyhint', 'enter');
    input.setAttribute('aria-label', day ? `Add a task for ${dayWord(day, this.today)}` : 'Add a task for any day this week');
    input.dataset.add = day || 'tray';
    row.append(ring, input);
    // "From a project", where you'd add a task: a project's lines open next
    // to the plan, to drag in.
    if (pull && this.hooks.pull) {
      const b = make('button', 'pl-from-project', 'From a project');
      b.dataset.act = 'pull';
      b.title = 'Open a project next to the plan and drag its lines in';
      b.setAttribute('aria-pressed', String(!!this.hooks.pulling?.()));
      row.classList.add('with-pull');
      row.append(b);
    }
    return row;
  }

  taskRow(i, { carried = false, next = false, when = false, drag = true, place = null, tag = '', inplace = false, outline = false }) {
    const t = i.task;
    const id = i.row.id;
    const done = !!i.row.fields?.done;
    const rep = isRepeat(t);
    const ghost = !!i.ghost;
    const row = make('div', `pl-task${done ? ' done' : ''}${next ? ' next' : ''}${t.run ? ' timing' : ''}${carried ? ' carried' : ''}${this.just === id && !ghost ? ' justdone' : ''}${ghost ? ' ghost' : ''}${t.habit ? ' habit' : ''}`);
    row.dataset.task = id;
    if (inplace) row.classList.add('inplace');
    // Today as an outline (Nov 25 2026): the words take the cursor, the dots zoom in.
    const ol = outline && !ghost && !i.occ;
    if (ol) row.classList.add('pl-ol');
    if (this.sel?.has(id)) row.classList.add('sel');
    if (i.occ) row.dataset.occ = i.occ;
    if (ghost) row.dataset.ghost = i.ghost;
    // Done ones move like open ones (Michael, Nov 27 2026); one time a repeat was done stays put.
    if (!ghost && !i.occ && drag) {
      row.dataset.move = '1';
      if (hover.matches) row.draggable = true;
      // The six dots say it can be moved: drag it, or press and hold on a phone.
      const grip = make('span', 'pl-grip', '⠿');
      grip.setAttribute('aria-hidden', 'true');
      grip.title = hover.matches ? 'Drag to move it (or Alt + Up / Alt + Down)' : 'Press and hold, then slide to move it';
      if (ol) {
        grip.dataset.act = 'zoom';
        grip.title = hover.matches ? 'Click to zoom in (Alt + Right) · drag to move it · right-click for its menu' : 'Tap to zoom in; slide to move it; hold for its menu';
      }
      row.append(grip);
    }
    const check = make('button', 'pl-check');
    check.innerHTML = ICON.check;
    check.dataset.act = 'tick';
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', String(done));
    check.setAttribute('aria-label', done ? 'Done; click to untick' : ghost ? 'It comes round on this day' : 'Tick when done');
    if (ghost) check.setAttribute('aria-disabled', 'true');
    const title = make('div', 'pl-title');
    // On a phone the words of a plain line are a box to type in, so a tap
    // lands the phone's own cursor and keyboard there; a button that turns
    // into a box only after the tap left Android without a keyboard
    // (Michael, Nov 25 2026). A double tap still zooms in (doubletap.js).
    const typeIn = ol && !t.habit && !this.picking && !hover.matches && plainLine(i.row);
    const words = make(typeIn ? 'textarea' : 'button', `pl-words${typeIn ? ' pl-words-in' : ''}`, typeIn ? i.row.text || '' : lineName(i.row));
    if (typeIn) {
      words.rows = 1;
      words.placeholder = 'Untitled';
      words.enterKeyHint = 'done';
      words.setAttribute('aria-label', 'The task’s words');
      words.addEventListener('focus', () => this.rename(i, words, { outline: true }));
      if (!CSS.supports?.('field-sizing', 'content')) {
        const fit = () => { words.style.height = 'auto'; words.style.height = `${words.scrollHeight}px`; };
        words.addEventListener('input', fit);
        requestAnimationFrame(fit);
      }
    }
    words.dataset.act = t.habit ? 'history' : 'words';
    words.title = t.habit ? 'A habit: click for how it’s going' : ol && plainLine(i.row) ? 'Click to write in it; the dots zoom in' : hover.matches && plainLine(i.row) ? 'Click to open it, double-click to change the words' : 'Open it';
    title.append(words);
    // Lines written under a task are its notes. As in an outliner, a small
    // triangle shows them right here, under the task, and hides them again.
    const open = (!!i.notes || (ol && this.startUnder === id)) && !ghost && this.unfolded(id);
    let foldBtn = null;
    if (i.notes) {
      const n = make('button', `pl-fold${open ? ' open' : ''}`, open ? '▾' : '▸');
      n.dataset.act = 'fold';
      n.title = `${open ? 'Hide' : 'Show'} ${i.notes === 1 ? 'the line' : `the ${i.notes} lines`} under it`;
      n.setAttribute('aria-label', n.title);
      n.setAttribute('aria-expanded', String(open));
      // On a phone it sits at the far right of the line, clear of the tick
      // box, as on every outline line there (Michael, Nov 25 2026).
      if (isTouch() || ol) n.classList.add('at-end'); else title.append(n);
      foldBtn = n;
    }
    if (rep) {
      const mark = make('button', 'pl-rep', '↻');
      mark.dataset.act = 'history';
      mark.title = `${repeatWord(t.repeat)}${t.habit ? ' · a habit' : ''}`;
      mark.setAttribute('aria-label', `${repeatWord(t.repeat)}${t.habit ? ', a habit' : ''}: how it’s going`);
      title.append(mark);
    }
    if (tag) title.append(make('span', 'pl-from ww-date', tag));
    // Its details in two parts: what it is (where it's written, whose, the day
    // it was planned for), which a phone puts on a small line under the words
    // only when there's something to say; and what to do with it, at the end
    // of the first row.
    const meta = make('div', 'pl-meta');
    const sub = make('span', 'pl-sub');
    const acts = make('span', 'pl-acts');
    if (carried) sub.append(make('span', 'pl-from', `from ${long(t.day, { weekday: 'short', month: 'short', day: 'numeric' })}`));
    const where = place ?? this.placeOf(i);
    if (where) {
      const a = make('button', 'pl-place', where);
      a.dataset.act = 'open';
      a.title = 'Open it where it’s written';
      sub.append(a);
    }
    // A task kept in step with the Acro HQ board: whose it is (when it isn't
    // yours), and a way to its card there.
    if (t.owner && t.owner !== 'me') sub.append(make('span', 'pl-owner', String(t.owner)));
    const hq = i.row.fields?.hq;
    if (hq?.link && /^https:\/\//.test(hq.link)) {
      const a = make('a', 'pl-hq', 'HQ');
      a.href = hq.link;
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = 'Open it on the Acro HQ board';
      sub.append(a);
    }
    // On a project's page a step says its day; click to move it.
    if (when && !done) {
      const stretch = isStretch(t);
      const late = stretch ? t.until < this.today : t.day && t.day < this.today;
      const loose = !stretch && spanOf(t);
      const word = stretch ? stretchWord(t) : loose ? whenWord(t, this.today) : t.day ? `${t.mark ? '◆ ' : ''}${dayWord(t.day, this.today)}` : 'When?';
      if (rep) row.dataset.repeat = repeatWord(t.repeat);
      const d = make('button', `pl-when${t.day || loose ? (late ? ' late' : '') : ' unset'}${loose ? ' loose' : ''}${t.mark === 'hard' ? ' hard' : ''}`, word);
      d.dataset.act = 'day';
      d.setAttribute('aria-label', stretch ? `From ${word}; click to move it` : loose ? `${word}; click to change when (Alt + W)` : t.day ? `${t.mark ? 'A date to hit: ' : 'Planned for '}${dayWord(t.day, this.today)}${t.mark === 'hard' ? ', and it can’t move' : ''}; click to change when (Alt + W)` : 'Not planned; click to say when (Alt + W)');
      sub.append(d);
    }
    // From an earlier day: one tap puts it on today.
    if (carried && !ghost && !rep) {
      const b = make('button', 'pl-today', 'Today');
      b.dataset.act = 'one-today';
      b.title = 'Put it on today, at the top';
      b.setAttribute('aria-label', `Put “${i.row.text || 'Untitled'}” on today`);
      acts.append(b);
    }
    // The timer goes with time estimates: with them off it isn't there at all.
    if (!done && !ghost && !t.habit && t.run) {
      const play = make('button', 'pl-play');
      play.innerHTML = t.run ? ICON.pause : ICON.play;
      play.dataset.act = 'timer';
      play.setAttribute('aria-label', t.run ? 'Stop the timer' : 'Start the timer');
      acts.append(play);
    }
    const est = make('button', 'pl-est');
    est.dataset.act = 'est';
    if (t.run) { est.textContent = clock(t, Date.now()); est.dataset.timer = id; est.classList.add('live'); est.setAttribute('aria-label', 'Time on the clock'); }
    // Order only: a row never says how long a task takes or took (time estimates went on Nov 17 2026).
    else est.hidden = true;
    const more = make('button', 'pl-more', '⋯');
    more.dataset.act = 'more';
    more.setAttribute('aria-label', 'More for this task');
    more.setAttribute('aria-haspopup', 'menu');
    acts.append(est, more);
    if (foldBtn?.classList.contains('at-end')) acts.append(foldBtn);
    meta.append(sub, acts);
    if (!sub.childElementCount) row.classList.add('one-row');
    // Plain rows (Look: "Details on plan rows" off): the grip, the tick and the
    // words. The rest shows once the row is opened (its ▸) or in ⋯.
    if (open) row.classList.add('opened');
    row.append(check, title, meta);
    const out = [row];
    if (open) out.push(ol ? this.linesBox(id) : this.kidsBox(id));
    return out;
  }

  // ---------- a task's lines, shown under it ----------

  unfolded(id) { return this.folds().includes(id); }
  folds() { try { return JSON.parse(localStorage.getItem('planOpen') || '[]'); } catch { return []; } }
  fold(id, open) {
    const all = this.folds().filter((x) => x !== id);
    if (open) all.push(id);
    try { localStorage.setItem('planOpen', JSON.stringify(all.slice(-200))); } catch { /* no storage here */ }
  }

  // The lines under a task, nested as they're written. A click on one opens
  // the task as a page with the cursor on that line, to write there; a link
  // in one opens as a link does anywhere.
  kidsBox(id) {
    const box = make('div', 'pl-kids');
    box.dataset.kidsOf = id;
    const fill = async (parent, ul, depth, left) => {
      for (const r of await children(parent)) {
        if (r.kind !== 'line' || left.n <= 0) continue;
        left.n -= 1;
        const li = make('li', `pl-kid${r.fields?.done ? ' done' : ''}`);
        const p = make('div', 'pl-kid-text');
        p.dataset.act = 'kid';
        p.dataset.line = r.id;
        p.append(...lineBits(r));
        if (!p.textContent.trim()) continue;
        li.append(p);
        ul.append(li);
        if (depth < 4) {
          const sub = make('ul');
          await fill(r.id, sub, depth + 1, left);
          if (sub.childElementCount) li.append(sub);
        }
      }
    };
    const ul = make('ul');
    box.append(ul);
    fill(id, ul, 1, { n: 80 }).catch((e) => console.error(e));
    return box;
  }


  focusWords(id) {
    const root = this.pageShown ? this.sheet : this.box;
    root?.querySelector(`.pl-ol[data-task="${CSS.escape(id)}"] .pl-words`)?.focus({ preventScroll: true });
  }

  // Today as an outline (Nov 25 2026): the lines under a task, opened in
  // place, are written right here, as on any page (Enter, Tab, [] , fold).
  // The same small editor the plan under a scene line uses (planlines.js).
  linesBox(id) {
    this.lines ||= new PlanLines({ openRef: (rid) => this.hooks.openEntry?.(rid), onFocus: (ed) => this.hooks.onLines?.(ed, this.lines) });
    const start = this.startUnder === id;
    if (start) this.startUnder = null;
    const words = () => (this.sheet.isConnected && this.pageShown ? this.sheet : this.box)?.querySelector(`.pl-ol[data-task="${CSS.escape(id)}"] .pl-words`);
    const { sub } = this.lines.mount(id, { start, folds: false, top: () => words(), leave: () => words()?.focus() });
    const box = make('div', 'pl-kids pl-lines');
    box.dataset.kidsOf = id;
    box.append(sub);
    return box;
  }

  // Where a task lives, said short. Nothing for the Tasks page, or for the
  // very day page the plan sits on.
  placeOf(i) {
    // A step in a group says so after its project: "The Ninja Bunch › Story".
    if (i.world) return [i.world.title || 'Untitled', groupWord(i)].filter(Boolean).join(' › ');
    if (i.root.id === TASKS_PAGE) return '';
    if (i.root.kind === 'day') return i.root.title === (this.pageShown ? this.today : this.day) && (this.dayShown || this.tab === 'day') ? '' : long(i.root.title, { month: 'short', day: 'numeric' });
    return i.root.title || 'Untitled';
  }

  // ---------- What's when ----------

  // The six headings and what's under each: Today and Tomorrow as on their
  // day's plan, the rest in the order you put them.
  whenModel() {
    const today = this.today;
    const h = horizon(today);
    const heads = whenHeadings(h).map((x) => ({ ...x, items: [] }));
    const by = new Map(heads.map((x) => [x.id, x]));
    for (const i of this.items) {
      if (!i.mine || i.row.fields?.done || isStretch(i.task)) continue;
      const w = whenOf(i.task, h);
      if (w && w !== 'today' && w !== 'tomorrow') by.get(w).items.push(i);
    }
    const p = dayPlan(this.items, today, today);
    by.get('today').items = [...p.carried, ...p.open.filter((i) => !i.ghost)];
    by.get('tomorrow').items = dayPlan(this.items, h.tomorrow, today).open.filter((i) => !i.ghost);
    const at = (i) => i.task.day || spanOf(i.task)?.start || '';
    for (const x of heads.slice(2)) {
      const n = (i) => (i.task.rank?.h === x.key && Number.isFinite(i.task.rank?.n) ? i.task.rank.n : Infinity);
      x.items.sort((a, b) => n(a) - n(b) || at(a).localeCompare(at(b)) || (a.task.order || 0) - (b.task.order || 0) || (a.row.created_at || 0) - (b.row.created_at || 0));
    }
    return { h, heads };
  }

  // Which headings of Plan are open on this device: Today, until you open more.
  planOpen() {
    try { const v = JSON.parse(localStorage.getItem('planOpen') || 'null'); if (Array.isArray(v)) return new Set(v); } catch { /* no storage here */ }
    return new Set(['today']);
  }
  planFold(id, open) {
    const all = this.planOpen();
    if (open) all.add(id); else all.delete(id);
    try { localStorage.setItem('planOpen', JSON.stringify([...all])); } catch { /* no storage here */ }
  }

  // Tomorrow, the weeks, later and Not planned: shown or not, on this device.
  restOpen() { try { return localStorage.getItem('planRest') === '1'; } catch { return false; } }
  restLine(n, open = this.restOpen(), count = true) {
    const b = make('button', `past-toggle pl-restline${open ? ' open' : ''}`);
    b.dataset.act = 'pl-restline';
    b.setAttribute('aria-expanded', String(open));
    b.setAttribute('aria-label', `${open ? 'Hide' : 'Show'} tomorrow, the weeks ahead, later and not planned${n ? ` (${n})` : ''}`);
    b.title = open ? 'Back to just today' : 'Tomorrow, this week, next week, this month, later, not planned';
    b.append(make('span', '', open ? 'Just today' : `Tomorrow and later${n && count ? ` · ${n}` : ''}`));
    return b;
  }

  // Every open task of yours with no day and no time.
  unplanned(h = horizon(this.today)) {
    return this.items.filter((i) => i.mine && !i.row.fields?.done && !isStretch(i.task) && !i.ghost && !whenOf(i.task, h));
  }



  // Every task under a heading, in its order, with these at the end: where a
  // drop on a folded heading (or one of the lines under today's list) lands.
  bucketSeq(bucket, ids) {
    if (bucket === 'none') return ids;
    const head = this.whenModel().heads.find((x) => x.id === bucket);
    return [...(head?.items || []).map((i) => i.row.id).filter((x) => !ids.includes(x)), ...ids];
  }

  // The ones a move carries: all that are picked, when the one moved is one of them.
  movingIds(id) { return this.sel?.size > 1 && this.sel.has(id) ? [...this.sel] : [id]; }

  // Lines put under a heading of What's when, in `seq` (every id under it, in
  // order). One already under it keeps its exact day; the rest get the
  // heading's time. A plain line becomes a task. Says so, with Undo.
  async placeIn(bucket, seq, moved) {
    // Onto Not planned: off its day and out of its time.
    if (bucket === 'none') return this.applyWhen(moved, null, '');
    const h = horizon(this.today);
    const head = whenHeadings(h).find((x) => x.id === bucket);
    if (!head) return;
    const snaps = (await Promise.all([...new Set([...moved, ...seq])].map((id) => whenSnap(id)))).filter(Boolean);
    const rows = [];
    let made = 0;
    let changed = 0;
    for (const id of moved) {
      const t = taskOf(await getEntry(id));
      if (!t) made += 1;
      if (t && whenOf(t, h) === bucket) continue;
      changed += 1;
      rows.push(await setWhen(id, head.when));
    }
    if (head.when.day) {
      // Ones still carried over from an earlier day keep their place among those.
      const day = head.when.day;
      const fresh = [];
      for (const id of seq) { const t = taskOf(await getEntry(id)); if (t?.day && t.day < day && !moved.includes(id)) continue; fresh.push(id); }
      rows.push(...(await arrange(fresh, day)));
    } else rows.push(...(await rankAll(seq, head.key)));
    await this.wrote(rows.filter(Boolean));
    this.unselect();
    const words = moved.length === 1 ? `“${clip((await getEntry(moved[0]))?.text)}”` : `${moved.length} lines`;
    this.saidWhen(snaps, changed || made ? `${words} → ${head.label}` : `${words} moved`, made, moved.length);
  }

  // When for some lines, from the picker (or a drop on a day or a week).
  // opts.extra(task) → more fields to write with it; opts.undo runs after Undo puts it back.
  async applyWhen(ids, when, label, opts = {}) {
    const list = [];
    const was = new Map();
    let theirs = 0;
    let dayOnly = 0;
    for (const id of ids) {
      const r = await getEntry(id);
      const t = taskOf(r);
      if (!r || r.deleted) continue;
      if (boardTheirs(r, t)) { theirs = ownerOf(t); continue; }
      // A done one shows on the day it was done, so it moves from day to day only.
      if (r.fields?.done && !when?.day) { dayOnly += 1; continue; }
      list.push(id);
      was.set(id, t);
    }
    if (!list.length) {
      if (theirs) this.hooks.toast?.(`That’s ${theirs}’s task on the HQ board: it stays as they have it`);
      else if (dayOnly) { this.hooks.toast?.('A done task stays on a day: move it to another day, or untick it first'); await this.refresh(); }
      return [];
    }
    const snaps = (await Promise.all(list.map((id) => whenSnap(id)))).filter(Boolean);
    const made = snaps.filter((x) => !x.task).length;
    const rows = [];
    const day = when?.day || null;
    let n = day ? this.lastOrder(day) : 0;
    for (const id of list) rows.push(await setWhen(id, when, { ...(day ? { order: n++ } : {}), ...(opts.extra ? opts.extra(was.get(id)) : {}) }));
    await this.wrote(rows.filter(Boolean));
    this.unselect();
    const words = list.length === 1 ? `“${clip((await getEntry(list[0]))?.text)}”` : `${list.length} lines`;
    this.saidWhen(snaps, when ? `${words} → ${label}` : `${words}: not planned`, made, snaps.length, opts.undo);
    return rows;
  }

  saidWhen(snaps, text, made, n = snaps.length, after = null) {
    const task = made ? (n === 1 ? ' · now a task' : made === n ? ' · now tasks' : ` · ${made} now tasks`) : '';
    this.hooks.toast?.(`${text}${task}`, { label: 'Undo', run: async () => {
      const back = [];
      for (const x of snaps) back.push(await whenBack(x));
      await this.wrote(back.filter(Boolean));
      await after?.();
      this.hooks.toast?.('Put back as it was');
    } });
  }

  // The When picker for some lines (Alt + W, the menu, the label on a step).
  async pickWhenFor(ids, { anchor = null, at = null } = {}) {
    ids = [...new Set(ids.filter(Boolean))];
    if (!ids.length) return;
    const t = taskOf(await getEntry(ids[0]));
    await pickWhen({
      anchor, at,
      title: ids.length > 1 ? `When · ${ids.length} lines` : 'When',
      current: ids.length === 1 ? currentChoice(t, this.today) : null,
      pick: (c) => this.applyWhen(ids, c.when, c.label)
    });
  }

  // Alt + W where the keyboard is: the tasks picked, or the one it's on.
  whenKey() {
    const row = document.activeElement?.closest?.('[data-task]');
    const ids = this.sel?.size ? [...this.sel] : row && (this.box.contains(row) || this.sheet.contains(row) || this.steps?.contains(row)) ? [row.dataset.task] : [];
    if (!ids.length) return false;
    this.pickWhenFor(ids, { anchor: row || null });
    return true;
  }

  // ---------- lines pulled in from a project ----------

  // Where a line dragged from the project pane would land, under (x, y).
  pullSpot(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const zone = el.closest?.('.pz');
    if (zone) return { pz: zone };
    const rowsOf = (list) => [...list.querySelectorAll('.pl-task:is(:not(.done), .inplace):not(.ghost)')].filter((r) => !list.hidden && r.getClientRects().length);
    const afterIn = (rows) => { let after = null; for (const r of rows) { const b = r.getBoundingClientRect(); if (y > b.top + b.height / 2) after = r; } return after; };
    // A heading of Plan (or one of the lines under today's list): open or folded.
    {
      const sec = el.closest?.('.ww-sec');
      if (sec && ((this.dayShown && this.box.contains(sec)) || (this.pageShown && this.sheet.contains(sec)))) {
        const list = sec.querySelector('.ww-list');
        const all = rowsOf(list);
        // Over the heading itself: at the end of it.
        const onHead = !!el.closest('.ww-h') || list.hidden;
        const rest = all.filter((r) => !r.classList.contains('carried'));
        const after = onHead ? all.at(-1) || null : afterIn(all);
        return { bucket: sec.dataset.bucket, list, rows: rest, after: after && after.classList.contains('carried') ? null : after, sec };
      }
    }
    if (this.pageShown && this.tab === 'week') {
      const zone2 = el.closest?.('.pw-day, .pw-tray');
      return zone2 && this.sheet.contains(zone2) ? { zone: zone2 } : null;
    }
    if (this.dayShown || (this.pageShown && this.tab === 'day')) {
      const box = this.dayShown ? this.box : this.sheet;
      const list = el.closest?.('.pl-list');
      if (list && box.contains(list)) {
        const all = rowsOf(list);
        const rest = all.filter((r) => !r.classList.contains('carried'));
        const after = afterIn(all);
        return { day: list.dataset.day, list, rows: rest, after: after && after.classList.contains('carried') ? null : after };
      }
      return el.closest?.('.pl-head') && box.contains(el) ? { day: box.querySelector('.pl-list')?.dataset.day || this.today, list: box.querySelector('.pl-list'), rows: [], after: null, top: true } : null;
    }
    return null;
  }

  pullShow(s) {
    for (const x of document.querySelectorAll('.pull-over, .drop-before, .drop-after, .drop-on')) x.classList.remove('pull-over', 'drop-before', 'drop-after', 'drop-on');
    if (!s) return false;
    if (s.pz) s.pz.classList.add('pull-over');
    else if (s.zone) s.zone.classList.add('drop-on');
    else if (s.col) s.col.classList.add('pull-over');
    else if (s.sec && (s.list.hidden || !s.rows.length)) s.sec.classList.add('pull-over');
    else if (s.after) s.after.classList.add('drop-after');
    else if (s.rows?.[0]) s.rows[0].classList.add('drop-before');
    else if (s.sec) s.sec.classList.add('pull-over');
    else if (s.list) (s.list.querySelector('.pl-add') || s.list).classList.add('drop-before');
    return true;
  }

  // Let go: the lines get their When there, and stay where they're written.
  async pullDrop(s, ids) {
    this.pullShow(null);
    if (!s || !ids.length) return false;
    const h = horizon(this.today);
    const seqWith = (rows, after) => {
      const seq = rows.map((r) => r.dataset.task).filter((x) => !ids.includes(x));
      seq.splice(after ? seq.indexOf(after.dataset.task) + 1 : 0, 0, ...ids);
      return seq;
    };
    if (s.pz) {
      const { kind, value } = s.pz.dataset;
      if (kind === 'bucket') {
        // A folded heading opens after the drop, so you see where it went.
        this.planFold(value, true);
        const head = this.whenModel().heads.find((x) => x.id === value);
        await this.placeIn(value, [...(head?.items || []).map((i) => i.row.id).filter((x) => !ids.includes(x)), ...ids], ids);
        return true;
      }
      if (kind === 'day') { await this.applyWhen(ids, { day: value }, long(value, { weekday: 'long' })); return true; }
      if (kind === 'week') { await this.applyWhen(ids, { span: { kind: 'week', start: value } }, value <= h.mon0 ? 'This week' : value === h.mon1 ? 'Next week' : `the week of ${long(value, { month: 'short', day: 'numeric' })}`); return true; }
      return false;
    }
    if (s.bucket) {
      if (!s.sec?.classList.contains('pl-fline')) this.planFold(s.bucket, true);
      await this.placeIn(s.bucket, s.list?.hidden ? this.bucketSeq(s.bucket, ids) : seqWith(s.rows, s.after), ids);
      return true;
    }
    if (s.zone) {
      const day = s.zone.dataset.day || null;
      const mon = weekOf(this.week || this.today)[0];
      await this.applyWhen(ids, day ? { day } : { span: { kind: 'week', start: mon } }, day ? long(day, { weekday: 'long' }) : mon <= h.mon0 ? 'Any day this week' : `Any day, week of ${long(mon, { month: 'short', day: 'numeric' })}`);
      return true;
    }
    if (s.week) { await this.applyWhen(ids, { span: { kind: 'week', start: s.week } }, s.week <= h.mon0 ? 'This week' : s.week === h.mon1 ? 'Next week' : `the week of ${long(s.week, { month: 'short', day: 'numeric' })}`); return true; }
    if (s.day) {
      if (s.day === h.today || s.day === h.tomorrow) await this.placeIn(s.day === h.today ? 'today' : 'tomorrow', seqWith(s.rows, s.after), ids);
      else await this.applyWhen(ids, { day: s.day }, long(s.day, { weekday: 'long' }));
      return true;
    }
    return false;
  }

  // On a phone, while a line slides up from the bottom half, the plan on top
  // folds into a few big places to drop it on: the six headings (the week's
  // days and "Any day" on Week, the six weeks on Weeks ahead).
  pullZones(on) {
    document.querySelector('.pull-zones')?.remove();
    document.documentElement.classList.toggle('pull-dropping', !!on);
    if (!on) return;
    const h = horizon(this.today);
    const box = make('div', 'pull-zones');
    box.setAttribute('aria-hidden', 'true');
    const zone = (kind, value, label, n) => {
      const z = make('div', 'pz');
      z.dataset.kind = kind;
      z.dataset.value = value;
      z.append(make('span', 'pz-l', label), make('span', 'pz-n', n ? String(n) : ''));
      box.append(z);
    };
    if (this.pageShown && this.tab === 'week') {
      const w = weekPlan(this.items, this.week || this.today, this.today);
      for (const d of w.days) zone('day', d.iso, `${long(d.iso, { weekday: 'long' })} ${dateOf(d.iso).getDate()}`, d.open.length);
      zone('week', w.days[0].iso, w.days[0].iso <= h.mon0 ? 'Any day this week' : 'Any day that week', w.tray.length);
    } else if (this.pageShown && this.tab === 'ahead') {
      for (let n = 0; n < 6; n++) { const iso = addDays(h.mon0, n * 7); zone('week', iso, n === 0 ? 'This week' : n === 1 ? 'Next week' : `Week of ${long(iso, { month: 'short', day: 'numeric' })}`, 0); }
    } else {
      for (const x of this.whenModel().heads) zone('bucket', x.id, x.label, x.items.length);
      zone('bucket', 'none', 'Not planned', this.unplanned(h).length);
    }
    document.body.append(box);
  }

  // ---------- Week ----------

  drawWeek() {
    const today = this.today;
    const w = weekPlan(this.items, this.week || today, today);
    const held = this.held(this.sheet);
    const first = w.days[0].iso;
    const thisWeek = w.days.some((d) => d.today);
    const one = this.oneColumn();
    const head = this.planTop({ title: long(first, { month: 'long', year: 'numeric' }), week: first, thisWeek, prev: 'week-prev', next: 'week-next', now: 'week-now', nowLabel: 'This week' });

    // The week (Dec 2026): seven equal columns, from the day the week starts
    // on (Sunday), with no ruled lines: each day's header, then its lines.
    // Everything on a day can be dragged to a place in it or in another day.
    // On a phone, and in One column, the days are a list on top and the
    // shelf of steps sits under them (a split screen).
    const list = (day) => { const l = make('div', 'pw-list'); l.dataset.day = day; return l; };
    const grid = make('div', 'pw-week');
    for (const d of w.days) {
      const col = make('section', `pw-day${d.today ? ' today' : ''}${d.iso < today ? ' past' : ''}`);
      col.dataset.day = d.iso;
      const h = make('button', 'pw-h');
      h.type = 'button';
      h.dataset.act = 'open-day';
      h.title = `Open ${long(d.iso, { weekday: 'long', month: 'long', day: 'numeric' })}`;
      const open = d.open.filter((i) => !i.ghost).length;
      h.append(make('b', '', `${dateOf(d.iso).getDate()} ${long(d.iso, { month: 'short' })}`), make('span', 'pw-dn', d.today ? 'Today' : long(d.iso, { weekday: 'short' })), make('small', 'pw-n', open ? String(open) : ''));
      col.append(h);
      // Blocked-out days: a strip with the name under the day's header.
      const strips = this.blocks?.length ? (one ? topStrips(this.blocks, d.iso, d.iso, d.iso, 0) : topStrips(this.blocks, d.iso, first, w.days[6].iso, 14)) : null;
      if (strips) col.append(strips);
      for (const e of this.cal.filter((x) => x.day === d.iso)) col.append(this.eventLine(e, 'pw-ev'));
      const l = list(d.iso);
      // Done ones sit at their place in the day's order, among the open ones.
      const mine = d.done.filter((i) => !i.occ && i.task.day === d.iso);
      const carried = d.open.filter((i) => i.carried);
      for (const i of carried) l.append(this.chip(i));
      for (const i of [...d.open.filter((x) => !x.carried), ...mine].sort(orderOf)) l.append(this.chip(i));
      for (const i of d.done.filter((x) => !mine.includes(x))) l.append(this.chip(i));
      if (one && !l.children.length) l.append(make('p', 'pw-none', 'Nothing yet'));
      l.append(this.addRow(d.iso, 'Add'));
      col.append(l);
      grid.append(col);
    }
    // Any day this week: one slim row under the days, a place to drop too.
    const tray = make('section', 'pw-tray');
    tray.dataset.day = '';
    tray.append(make('h2', 'pl-label', thisWeek ? 'Any day this week' : 'Any day that week'));
    const chips = list('');
    chips.classList.add('pw-chips');
    for (const i of w.tray) chips.append(this.chip(i));
    chips.append(this.addRow(null, 'Add'));
    tray.append(chips);
    const top = make('div', 'pw-main');
    top.append(grid, tray);
    if (w.late) top.append(make('p', 'pl-note', `${w.late} still open from before this week. ${w.late === 1 ? 'It waits' : 'They wait'} on today.`));
    const wrap = make('div', `pw-wrap pw-planner${one ? ' one' : ''}${one && this.stripsOn ? ' strips' : ''}`);
    wrap.append(top, this.shelfEl());
    this.sheet.replaceChildren(head, wrap);
    this.restore(this.sheet, held);
  }

  // A task's colour (Part 3): its project's area's, or the nearest area
  // above that has one; a task in no project wears the "Not in a project" one.
  areaColour(i) {
    const byId = new Map((this.areaList || []).map((a) => [a.id, a]));
    if (!i.world) return this.looseColour || '';
    for (let id = i.world.area_id, n = 0; id && n < 12; n += 1) {
      const a = byId.get(id);
      if (!a) break;
      if (a.fields?.color) return a.fields.color;
      id = a.parent_id;
    }
    return '';
  }

  // The top of Week and Month: the month's name (a way to Month), the week's
  // number (a way to that Week), the arrows, and One column on a computer.
  planTop({ title, week = null, thisWeek, prev, next, now, nowLabel, month = null }) {
    const head = make('header', 'pl-top pw-top');
    const left = make('div', 'pw-titles');
    const h1 = make('h1', '');
    const m = make('button', 'pw-month', title);
    m.type = 'button';
    m.dataset.act = 'to-month';
    m.dataset.month = month || (week ? weekOf(week)[3].slice(0, 7) : this.today.slice(0, 7));
    m.title = 'Open this month';
    h1.append(m);
    left.append(h1);
    if (week) {
      const wk = make('button', 'pw-wkno', `Week ${weekNumber(week)}`);
      wk.type = 'button';
      wk.dataset.act = 'to-week';
      wk.dataset.week = week;
      wk.title = 'Open this week';
      left.append(wk);
    }
    const nav = make('div', 'pl-nav');
    const p = make('button', 'ghost-btn', '‹');
    p.dataset.act = prev;
    p.setAttribute('aria-label', month ? 'The month before' : 'The week before');
    const n = make('button', 'ghost-btn', nowLabel);
    n.dataset.act = now;
    n.disabled = thisWeek;
    const x = make('button', 'ghost-btn', '›');
    x.dataset.act = next;
    x.setAttribute('aria-label', month ? 'The month after' : 'The week after');
    nav.append(p, n, x);
    left.append(nav);
    const side = make('div', 'pl-side');
    if (hover.matches) {
      const sw = make('button', 'ghost-btn pw-onecol', 'One column');
      sw.type = 'button';
      sw.dataset.act = 'one-column';
      sw.setAttribute('aria-pressed', String(this.oneColumn()));
      sw.title = 'The days as a list on top, the steps under them';
      side.append(sw);
    }
    side.append(this.switchRow(this.tab));
    head.append(left, side);
    return head;
  }

  // One column (a computer's switch, kept on this device), always on a phone.
  oneColumn() { return !hover.matches || isTouch() || localStorage.getItem('planOneCol') === '1'; }

  // The steps shelf, drawn from what it last read.
  shelfEl() {
    this.stepShelf ||= new StepShelf(this);
    return this.stepShelf.draw();
  }

  // A redraw that waited while words were being typed.
  caughtUp() { if (this.missed) { this.missed = false; this.redraw(); } }

  // A day pill in the shelf: the week (or month) shows that day, flashing.
  jumpTo(day, id = null) {
    const show = () => {
      const el = this.sheet.querySelector(`.pw-day[data-day="${day}"], .pm-cell[data-day="${day}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      el.classList.remove('pw-flash');
      void el.offsetWidth;
      el.classList.add('pw-flash');
      if (id) this.sheet.querySelector(`.pw-day [data-task="${CSS.escape(id)}"], .pm-cell [data-task="${CSS.escape(id)}"]`)?.classList.add('pw-flash');
    };
    const inView = this.sheet.querySelector(`.pw-day[data-day="${day}"], .pm-cell[data-day="${day}"]:not(.other)`);
    if (inView) return show();
    this.flashNext = { day, id };
    if (this.tab === 'ahead') return this.hooks.go({ view: 'plan', tab: 'ahead', ...(day.slice(0, 7) === this.today.slice(0, 7) ? {} : { week: `${day.slice(0, 7)}-01` }) });
    const w = weekOf(day)[0];
    return this.hooks.go({ view: 'plan', tab: 'week', ...(w === weekOf(this.today)[0] ? {} : { week: w }) });
  }

  // Alt + 1 to 7: onto that day of the week shown (Sunday first); Alt + 0: off its day.
  async dayKey(id, n) {
    if (!this.item(id)) {
      const r = await getEntry(id);
      if (!r || r.kind !== 'line') return;
    }
    if (n === 0) return this.applyWhen([id], null, '');
    const day = weekOf(this.tab === 'ahead' ? this.today : this.week || this.today)[n - 1];
    const rows = await this.applyWhen([id], { day }, long(day, { weekday: 'long', month: 'short', day: 'numeric' }));
    if (rows.length && this.stepShelf) this.stepShelf.focusNext = { id, at: 'end' };
    return rows;
  }

  // "Put on a day…": the days of the week shown, and off its day.
  dayMenu(id, anchor, at) {
    const days = weekOf(this.week || this.today);
    const i = this.item(id);
    const items = days.map((d, n) => ({ label: `${long(d, { weekday: 'short', day: 'numeric', month: 'short' })}${d === this.today ? ' · Today' : ''}`, keys: `Alt + ${n + 1}`, run: () => this.dayKey(id, n + 1) }));
    if (i?.task?.day || spanOf(i?.task)) items.push('sep', { label: 'Not on a day', keys: 'Alt + 0', run: () => this.dayKey(id, 0) });
    items.push('sep', { label: 'Another time…', run: () => this.pickWhenFor([id], { anchor, at }) });
    popMenu(anchor, items, at);
  }

  // Open a shelf line's real place: an area in the Library, a project's
  // home, a line where it's written (zoomed in on the Steps page).
  openShelf(n) {
    if (!n) return;
    if (n.kind === 'area') return zoomTo({ place: { view: 'library', area: n.id }, way: 'in' });
    if (n.kind === 'world') return zoomTo({ place: { view: 'world', id: n.id }, way: 'in' });
    if (n.kind === 'line') return this.hooks.openEntry(n.id);
  }

  // Not planned, beside the week: every open line with no day and no time,
  // by project, newest first within each. A drop here takes a line off the plan.
  weekShelf() {
    const box = make('section', 'pw-np');
    box.dataset.day = 'none';
    const all = unplannedOf(this);
    box.append(make('h2', 'pl-label', `Not planned${all.length ? ` · ${all.length}` : ''}`));
    const l = make('div', 'pw-list pw-np-list');
    l.dataset.day = 'none';
    // By project, then its groups folded with how many are open (Dec 2026).
    const open = shelfOpen();
    for (const p of byProjectGroup(all)) {
      l.append(make('div', 'pw-np-g', p.title));
      for (const i of p.loose) l.append(this.chip(i));
      for (const g of p.groups) {
        const on = open.has(g.key);
        const f = make('button', `pw-np-fold${on ? ' open' : ''}`);
        f.type = 'button';
        f.setAttribute('aria-expanded', String(on));
        f.title = on ? 'Fold this group' : 'Show the steps in this group';
        f.append(make('span', 'pw-np-tri', on ? '▾' : '▸'), make('span', 'pw-np-gn', g.name), make('span', 'pw-np-n', String(g.items.length)));
        f.addEventListener('click', (e) => { e.stopPropagation(); setShelfOpen(g.key, !on); this.redraw(); });
        l.append(f);
        if (on) for (const i of g.items) { const c = this.chip(i); c.classList.add('in-group'); l.append(c); }
      }
    }
    if (!all.length) l.append(make('p', 'pw-np-empty', 'Nothing is waiting here.'));
    box.append(l);
    return box;
  }

  // A line on a day (Week, and Month's chips): its circle, its words
  // (typed in place), a faint crumb under it (the project and group, or the
  // page), "from Wed 2" when it was carried, ↻ when it repeats, and ↓ (on
  // hover; faint all the time on a phone) to take it off its day.
  chip(i, { small = false } = {}) {
    const done = !!i.row.fields?.done;
    const theirs = boardTheirs(i.row, i.task);
    const b = make('div', `pw-task${done ? ' done' : ''}${i.task.run ? ' timing' : ''}${i.ghost ? ' ghost' : ''}${i.task.habit ? ' habit' : ''}${i.carried ? ' carried' : ''}${theirs ? ' theirs' : ''}`);
    b.dataset.task = i.row.id;
    b.tabIndex = 0;
    if (i.occ) b.dataset.occ = i.occ;
    if (i.ghost) { b.dataset.ghost = i.ghost; b.title = `${repeatWord(i.task.repeat)}: it comes round on this day`; }
    if (!i.ghost && !i.occ) { b.dataset.move = '1'; if (hover.matches) b.draggable = true; }
    const c = this.areaColour?.(i);
    if (c) b.style.setProperty('--ac', c);
    const ring = make('button', 'pw-ring');
    ring.type = 'button';
    ring.dataset.act = 'tick';
    ring.setAttribute('aria-label', done ? 'Not done after all' : 'Done');
    ring.setAttribute('aria-pressed', String(done));
    if (theirs || i.ghost) ring.disabled = true;
    const tx = make('span', 'pw-tx');
    const words = make('span', 'pw-t', lineName(i.row));
    if (!small && !theirs && !i.ghost && !i.occ && plainLine(i.row)) words.dataset.wed = i.row.id;
    tx.append(words);
    if (isRepeat(i.task) && !done) tx.append(make('small', 'pw-rep', ' ↻'));
    if (!small) {
      const where = i.world ? [i.world.title || 'Untitled', groupWord(i)].filter(Boolean).join(' › ') : i.root?.kind === 'day' ? '' : i.root?.title ? `${i.root.title} page` : '';
      const from = i.carried && i.task.day ? `from ${long(i.task.day, { weekday: 'short' })} ${dateOf(i.task.day).getDate()}` : '';
      if (where || from) tx.append(make('span', 'pw-cr', [where, from].filter(Boolean).join(' · ')));
    }
    b.append(ring, tx);
    if (!small && !i.ghost && !i.occ && !done && !theirs) {
      const off = make('button', 'pw-off', '↓');
      off.type = 'button';
      off.dataset.act = 'off-day';
      off.title = 'Take it off its day';
      off.setAttribute('aria-label', 'Take it off its day');
      b.append(off);
    }
    return b;
  }

  async askTarget(areaId) {
    const a = (this.areaList || []).find((x) => x.id === areaId);
    if (!a) return;
    const now = Number(this.targets?.[areaId]) || 0;
    const v = await askText({ title: `Hours a week for ${a.title || 'this area'}`, value: now ? String(now) : '', type: 'number', placeholder: '10', ok: 'Save', body: 'The week shows the hours you worked in it against this. 0 takes the target away.' });
    if (v === null || v === undefined || v === false) return;
    const n = Number(v);
    if (!String(v).trim() || !(n >= 0) || n > 168) return;
    const next = { ...(this.targets || {}) };
    if (n > 0) next[areaId] = n; else delete next[areaId];
    await this.wrote(await savePlanSettings({ areas: next }));
  }

  // This week's hours against the hours you have.
  meter(value, of) {
    const m = make('div', 'pl-meter');
    const track = make('span', 'pl-track');
    const fill = make('i', value > of ? 'over' : '');
    fill.style.width = `${Math.min(100, of ? (value / of) * 100 : 0)}%`;
    track.append(fill);
    const say = make('button', 'pl-meter-v', `${hours(value)} h of ${hours(of)} h`);
    say.dataset.act = 'free';
    say.title = 'Your free hours in a week: click to change';
    m.append(track, say);
    return m;
  }

  // ---------- Pace ----------


  // ---------- doing ----------

  click(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const row = el.closest('[data-task], [data-took]');
    let i = row ? this.item(row.dataset.task || row.dataset.took) : null;
    // One time a repeating task was done, or a later day it comes round on.
    if (i && row.dataset.occ) i = occItem(i, row.dataset.occ);
    if (i && row.dataset.ghost) i = { ...i, ghost: row.dataset.ghost };
    if (act === 'week-prev' || act === 'week-next') return this.hooks.go({ view: 'plan', tab: 'week', week: addDays(weekOf(this.week || this.today)[0], act === 'week-prev' ? -7 : 7) });
    if (act === 'week-now') return this.hooks.go({ view: 'plan', tab: 'week' });
    if (act === 'month-prev' || act === 'month-next') { const m = monthStep(this.week || this.today, act === 'month-prev' ? -1 : 1); return this.hooks.go({ view: 'plan', tab: 'ahead', ...(m === this.today.slice(0, 7) ? {} : { week: `${m}-01` }) }); }
    if (act === 'month-now') return this.hooks.go({ view: 'plan', tab: 'ahead' });
    // Year (Dec 2026): the calendar year, its faces, a day into its week.
    if (act === 'year-prev' || act === 'year-next') { const y = Number(String(this.week || this.today).slice(0, 4)) + (act === 'year-prev' ? -1 : 1); return this.hooks.go({ view: 'plan', tab: 'year', ...(String(y) === this.today.slice(0, 4) ? {} : { week: `${y}-01-01` }) }); }
    if (act === 'year-now') return this.hooks.go({ view: 'plan', tab: 'year' });
    if (act === 'yr-face') { setYearFace(el.dataset.face); return this.redraw(); }
    if (act === 'yr-day') return this.jumpTo(el.dataset.day);
    // Blocked-out days (Year Part 2): a strip or a legend pill opens its box; the button picks days.
    if (act === 'block') { const b = (this.blocks || []).find((x) => x.id === el.dataset.block); if (b) { const r = el.getBoundingClientRect(); blockBox(this, b, { x: r.left, y: r.bottom + 6 }); } return; }
    if (act === 'yr-blockb') { this.blockGestures?.toggle(); return; }
    if (act === 'one-column') { try { localStorage.setItem('planOneCol', this.oneColumn() ? '0' : '1'); } catch { /* no storage */ } return this.redraw(); }
    // Everything zooms (Part 4): the month's name opens Month, the week's number that Week.
    if (act === 'to-month') { const m = el.dataset.month; return zoomTo({ place: { view: 'plan', tab: 'ahead', ...(m === this.today.slice(0, 7) ? {} : { week: `${m}-01` }) }, way: this.tab === 'year' ? 'in' : 'out' }); }
    if (act === 'to-week') { const w = weekOf(el.dataset.week)[0]; return zoomTo({ place: { view: 'plan', tab: 'week', ...(w === weekOf(this.today)[0] ? {} : { week: w }) }, way: this.tab === 'week' ? 'prev' : 'in' }); }
    if (act === 'open-day') return this.intoDay(el.closest('[data-day]').dataset.day);
    if (act === 'day-prev') return this.dayStep(-1);
    if (act === 'day-next') return this.dayStep(1);
    // Back to today on the same face (the ruler's Today stop is already lit, so it wouldn't move).
    if (act === 'day-today') return zoomTo({ place: { view: 'plan', tab: this.tab === 'calday' ? 'calday' : 'day' }, way: (this.dayAt || this.today) < this.today ? 'next' : 'prev' });
    if (act === 'open-plan') { if (el.dataset.bucket) this.planFold(el.dataset.bucket, true); return this.hooks.go({ view: 'plan', tab: 'day' }); }
    if (act === 'thru-carried') return this.hooks.goThrough?.();
    if (act === 'open-today') return this.hooks.go({ view: 'notebook', pageId: `day-${this.today}` });
    if (act === 'early-fold') { this.earlyOpen = !this.earlyOpen; return this.redraw(); }
    if (act === 'early-today') return this.bringToday();
    if (act === 'early-more') return this.earlyMenu(el);
    if (act === 'free') return this.askFree();
    if (act === 'dayend') return this.askDayEnd();
    if (act === 'area-target') return this.askTarget(el.closest('[data-area]').dataset.area);
    if (act === 'area-pick') {
      const shown = new Set([...this.sheet.querySelectorAll('.pa-row')].map((r) => r.dataset.area));
      return popMenu(el, (this.areaList || []).filter((a) => !shown.has(a.id)).map((a) => ({ label: a.title || 'Untitled', run: () => this.askTarget(a.id) })));
    }
    if (act === 'all-done') { this.allDone = !this.allDone; return this.drawSteps(); }
    if (act === 'pull') return this.hooks.pull?.();
    if (act === 'ww-group') { this.groupsOpen ||= new Set(); const k = el.dataset.group; if (this.groupsOpen.has(k)) this.groupsOpen.delete(k); else this.groupsOpen.add(k); return this.redraw(); }
    if (act === 'peek-done') { this.peekDone = !this.peekDone; return this.redraw(); }
    if (act === 'today-restline') { try { localStorage.setItem('todayRest', this.todayRestOpen() ? '0' : '1'); } catch { /* no storage here */ } return this.redraw(); }
    if (act === 'pl-restline') { try { localStorage.setItem('planRest', this.restOpen() ? '0' : '1'); } catch { /* no storage here */ } return this.redraw(); }
    if (act === 'ww-fold') { const sec = el.closest('.ww-sec'); this.planFold(sec.dataset.bucket, sec.classList.contains('folded')); return this.redraw(); }
    if (act === 'kid') {
      if (e.target.closest('a[href]')) return;
      const of = el.closest('[data-kids-of]')?.dataset.kidsOf;
      if (of) this.left(of);
      return of && this.hooks.openTask?.(of, el.dataset.line);
    }
    if (!i) return;
    // Picking several: a tap on the box or the words picks it.
    if (this.picking && (act === 'tick' || act === 'words') && !i.ghost && !i.occ) return this.select(i.row.id, row);
    if (act === 'one-today') return this.bringToday([i.row.id]);
    if (act === 'day') return this.pickWhenFor(this.movingIds(i.row.id), { anchor: el });
    if (act === 'history') return popMenu(el, this.historyItems(i));
    if (act === 'tick' && i.ghost) return this.hooks.toast?.(`It comes round on ${long(i.ghost, { weekday: 'long' })}. Tick it then, or tick the one that’s due.`);
    if (act === 'tick') return this.tick(i, !i.row.fields?.done);
    if (act === 'off-day') return this.applyWhen([i.row.id], null, '');
    if (act === 'timer') return this.timerFor(i);
    // The zoom: a line in the week opens (its menu is a right-click or a hold away).
    if (act === 'more' && !inPane && el.classList.contains('pw-task') && !i.ghost && !e.ctrlKey && !e.metaKey) return this.open(i);
    if (act === 'more') return this.menu(i, el);
    if (act === 'open') return this.hooks.openEntry(i.row.id);
    if (act === 'fold') { this.fold(i.row.id, !this.unfolded(i.row.id)); return this.redraw(); }
    if (act === 'zoom') return this.open(i);
    // Today as an outline: a click on the words puts the cursor in them (the dots zoom in).
    if (act === 'words' && el.tagName === 'TEXTAREA') return; // already the cursor, from the tap itself
    if (act === 'words' && row?.classList.contains('pl-ol') && plainLine(i.row) && !this.picking && !e.shiftKey && !e.ctrlKey && !e.metaKey && !el.closest('.now-list')) {
      clearTimeout(this.opening);
      return this.rename(i, el, { at: e.clientX ? { x: e.clientX, y: e.clientY } : null, outline: true });
    }
    if (act === 'words' && e.shiftKey && !i.ghost && !i.occ) { clearTimeout(this.opening); return this.select(i.row.id, row); }
    // In Now's list: make it the one thing, or open it.
    if (act === 'words' && !e.ctrlKey && !e.metaKey && el.closest('.now-list') && !i.row.fields?.done) return this.now.rowMenu(i, el);
    if (act === 'words') {
      // Ctrl + click: beside, as before.
      if ((e.ctrlKey || e.metaKey) && this.hooks.beside?.(i.row.id)) { clearTimeout(this.opening); return this.hooks.openTask(i.row.id, null, { beside: true }); }
      // A double-click changes the words, so wait a moment before opening.
      if (!hover.matches || !plainLine(i.row)) return this.open(i);
      clearTimeout(this.opening);
      this.opening = setTimeout(() => this.open(i), 260);
      return;
    }
  }

  // Open a task the way an outliner zooms into a line: it becomes the page,
  // its lines under it, and Back (Alt + Left) comes out to the plan again.
  open(i) {
    clearTimeout(this.opening);
    this.left(i.row.id);
    if (!inPane) return this.openLine(i);
    return (this.hooks.openTask || this.hooks.openEntry)(i.row.id);
  }

  // The zoom (Part 2): whatever he clicks opens on the Now stop. A line on
  // today becomes the one thing; any other only opens, and nothing moves.
  async openLine(iOrId, { begin = true, still = null } = {}) {
    const find = () => (typeof iOrId === 'string' ? (this.items || []).find((x) => x.row.id === iOrId && !x.ghost && !x.occ) : iOrId);
    let i = find();
    // Not drawn yet (the plan loads when a time stop first opens): load it.
    if (!i && typeof iOrId === 'string') { this.items = await loadTasks(); i = find(); }
    if (!i) return typeof iOrId === 'string' ? this.hooks.openEntry(iOrId) : null;
    const today = this.today;
    const onToday = !i.row.fields?.done && !!i.task.day && i.task.day <= today && !i.ghost;
    // Today and Now as one (Nov 25 2026): a line opens zoomed in, the same
    // zoom as anywhere (its words, its lines, every key). A task on today
    // zoomed into is Now: it becomes the one thing, and Next sits at the foot
    // (nowzoom.js). First light and Training keep their own page.
    const own = isLight(i.row) || isTraining(i.row);
    const place = !own && !i.ghost ? await this.hooks.taskPlace?.(i.row.id) : null;
    if (still && !still()) return undefined; // he moved on while it looked
    if (place) {
      // Now, from anywhere, shows the one thing without starting it (the morning talk stays offered).
      if (onToday && begin) { await this.now.load(); await this.now.begin(i.row.id); }
      return zoomTo({ place, way: 'in' });
    }
    if (onToday) {
      await this.now.load();
      await this.now.begin(i.row.id);
      return zoomTo({ place: { view: 'plan', tab: 'now' }, way: 'in' });
    }
    return zoomTo({ place: { view: 'plan', tab: 'now', line: i.row.id }, way: 'in' });
  }

  // ---------- Go through what's left from earlier days ----------

  async carriedList() {
    if (!this.items) await this.refresh();
    const p = dayPlan(this.items || [], this.today, this.today);
    return p.carried.filter((i) => !i.ghost && !i.occ && !isRepeat(i.task)).map((i) => ({
      id: i.row.id, text: (i.row.text || 'Untitled').trim(), day: i.task.day, hq: !!i.row.fields?.hq,
      where: i.world?.title || (i.root?.kind === 'page' ? i.root.title : ''), canDelete: this.canRemove(i)
    }));
  }

  // One answer from Go through; gives back how to take it back.
  async carriedAnswer(it, how) {
    const was = (await getEntry(it.id))?.fields?.task?.day ?? it.day;
    if (how === 'keep' || how === 'notoday') {
      await this.wrote(await setTask(it.id, { day: how === 'keep' ? this.today : null }));
      return async () => this.wrote(await setTask(it.id, { day: was }));
    }
    if (how === 'done') {
      await this.wrote(await tickTask(it.id, true, Date.now()));
      return async () => this.wrote(await tickTask(it.id, false, Date.now()));
    }
    if (how === 'delete') {
      const row = await getEntry(it.id);
      if (!row || isTrashed(row)) return null;
      await trash(hqGoes(row));
      await this.wrote([await getEntry(it.id)]);
      return async () => { await restore(it.id); await this.wrote([await getEntry(it.id)]); };
    }
    return null;
  }

  // ---------- picking several, and deleting ----------

  select(id, row, on = !this.sel?.has(id)) {
    this.sel ||= new Set();
    if (on) this.sel.add(id); else this.sel.delete(id);
    for (const r of document.querySelectorAll(`.pl-task[data-task="${CSS.escape(id)}"]`)) {
      r.classList.toggle('sel', on);
      r.querySelector('.pl-check')?.setAttribute('aria-pressed', String(on));
    }
    row?.classList.toggle('sel', on);
    this.pickBar();
  }
  unselect() {
    for (const id of this.sel || []) for (const r of document.querySelectorAll(`[data-task="${CSS.escape(id)}"]`)) r.classList.remove('sel');
    this.sel = new Set();
    this.pickBar();
  }

  // The Undo stack: each change made here can be taken back, newest first.
  // A way back runs once (from the toast or Ctrl + Z, whichever comes first).
  get undos() { return (this._undos ||= []); }
  addUndo(run) {
    const top = this.undos.at(-1);
    if (top?.inner === run) return top;
    let ran = false;
    const f = async () => {
      if (ran) return;
      ran = true;
      const at = this.undos.indexOf(f);
      if (at >= 0) this.undos.splice(at, 1);
      return run();
    };
    f.inner = run;
    this.undos.push(f);
    if (this.undos.length > 50) this.undos.shift();
    return f;
  }
  get lastUndo() { return this.undos.at(-1) || null; }
  set lastUndo(run) { if (run) this.addUndo(run); }

  // Nate's tasks are his to finish or remove on the board; a repeat's single day isn't a line.
  canRemove(i) { return !!i && !i.ghost && !i.occ && !boardTheirs(i.row, i.task); }

  // Delete: the real line and everything under it go to the Trash, wherever
  // it's written, with Undo (the toast, or Ctrl + Z here). Only a task kept in
  // step with the Acro HQ board asks first, since the board keeps its own.
  async remove(items) {
    const theirs = items.filter((i) => i && boardTheirs(i.row, i.task));
    const list = items.filter((i) => this.canRemove(i));
    if (theirs.length && !list.length) { this.hooks.toast?.(`That’s ${ownerOf(theirs[0].task)}’s task: it stays on the HQ board for them`); return false; }
    if (!list.length) return false;
    // A task on the Acro HQ board comes off the board too (a minute or so later, so Undo still has time).
    const onBoard = list.filter((i) => i.row.fields?.hq).length;
    const gone = [];
    let lines = 0;
    for (const i of list) {
      const row = await getEntry(i.row.id);
      if (!row || row.deleted || isTrashed(row)) continue;
      const n = await trash(hqGoes(row));
      lines += n - 1;
      gone.push({ id: row.id, text: row.text || 'Untitled', from: i.world?.title || (i.root?.kind === 'page' ? i.root.title : '') });
    }
    if (!gone.length) return false;
    this.unselect();
    this.lastGone = gone.map((g) => g.id);
    await this.wrote(await Promise.all(this.lastGone.map((id) => getEntry(id))));
    const one = gone[0];
    const under = lines ? ` and ${lines === 1 ? 'the line' : `${lines} lines`} under it` : '';
    const board = onBoard ? (gone.length === 1 ? ', and from the HQ board' : ` (${onBoard === gone.length ? 'from the HQ board too' : `${onBoard} from the HQ board too`})`) : '';
    const said = gone.length === 1 ? `Deleted “${one.text}”${under}${one.from ? `, from ${one.from}` : ''}${board}` : `Deleted ${gone.length} tasks${board}${theirs.length ? ` (Nate’s ${theirs.length === 1 ? 'one stays' : 'stay'})` : ''}`;
    const ids = this.lastGone;
    this.hooks.toast?.(said, { label: 'Undo', run: () => this.undoRemove(ids) });
    return true;
  }

  async undoRemove(ids = this.lastGone) {
    if (!ids?.length) return;
    if (ids === this.lastGone) this.lastGone = null;
    for (const id of ids) await restore(id);
    await this.wrote(await Promise.all(ids.map((id) => getEntry(id))));
    this.hooks.toast?.(ids.length === 1 ? 'It’s back' : `${ids.length} tasks are back`);
  }

  left(id) { if (this.box?.contains(document.activeElement) || this.box?.querySelector(`[data-task="${CSS.escape(id)}"]`)) this.leftAt = { id, y: document.scrollingElement?.scrollTop || 0, at: Date.now() }; }

  dblclick(e) {
    // A line on the Week or Month: a double-click (not in its words) zooms into it.
    const wk = e.target.closest?.('.pw-task[data-task]');
    if (wk && !e.target.closest('button, [contenteditable="true"]')) {
      const it = this.item(wk.dataset.task);
      if (it && !wk.dataset.ghost) { e.preventDefault(); getSelection()?.removeAllRanges?.(); return this.open(it); }
    }
    // Today as an outline: a double-click anywhere on the line zooms in, as a
    // double tap does (one way everywhere, Nov 25 2026).
    const ol = e.target.closest?.('.pl-task.pl-ol[data-task]');
    if (ol && !this.picking && !e.target.closest('.pl-check, .pl-kids, .pl-play, a, button:not(.pl-grip, .pl-words)')) {
      const it = this.item(ol.dataset.task);
      if (!it) return;
      e.preventDefault();
      clearTimeout(this.opening);
      if (document.activeElement?.classList?.contains('pl-rename')) document.activeElement.blur(); // keeps what was typed
      getSelection()?.removeAllRanges?.();
      return this.open(it);
    }
    const el = e.target.closest('.pl-words[data-act="words"]');
    const row = el?.closest('[data-task]');
    const i = row && this.item(row.dataset.task);
    if (!i || !plainLine(i.row) || row.dataset.occ || row.dataset.ghost) return;
    clearTimeout(this.opening);
    e.preventDefault();
    this.rename(i, el);
  }

  // A day's list in its new order, tasks and (woven) events, with `moved` in
  // its new place: the tasks' order is saved, and in a woven plan the moved
  // one remembers which event it now follows.
  async settle(list, seq, moved) {
    const hasParts = seq.some((x) => (x.dataset?.task || x.id || '').startsWith('part:'));
    const partRows = hasParts && list.dataset.day ? await this.settleParts(list.dataset.day, seq) : [];
    seq = seq.filter((x) => !(x.dataset?.task || x.id || '').startsWith('part:'));
    const woven = seq.some((x) => x.classList?.contains('pl-wev'));
    let ev = -1;
    let pin = null;
    const ids = [];
    for (const x of seq) {
      if (x.classList?.contains('pl-wev')) { ev = Number(x.dataset.at); continue; }
      const id = x.dataset?.task || x.id;
      ids.push(id);
      if (id === moved && woven) pin = { id, after: ev };
      // (A divider moved: today's lines are numbered 1, 2, 3 so its place holds.)
    }
    return this.wrote([...partRows, ...(await arrange(ids, list.dataset.day, pin))]);
  }

  // Moves a task to the start or the end of its day's list (past any events).
  toEnd(list, id, top) {
    // One from an earlier day goes to the top or bottom of those.
    if (list.querySelector(`.pl-task.carried[data-task="${CSS.escape(id)}"]`)) {
      const ids = [...list.querySelectorAll('.pl-task.carried[data-move]')].map((x) => x.dataset.task).filter((x) => x !== id);
      if (top) ids.unshift(id); else ids.push(id);
      return arrangeCarried(ids).then((rows) => this.wrote(rows));
    }
    const seq = [...list.querySelectorAll('.pl-task:is([data-move], .inplace):not(.carried):not(.ghost), .pl-wev')].filter((x) => x.dataset.task !== id);
    if (top) seq.unshift({ id }); else seq.push({ id });
    return this.settle(list, seq, id);
  }

  // Alt + Up / Alt + Down on a task moves it one place in its day (past an
  // event, in a woven plan).
  nudge(e) {
    const row = e.target.closest?.('.pl-list [data-task][data-move]');
    if (!row) return false;
    const list = row.closest('.pl-list');
    const old = row.classList.contains('carried');
    const seq = [...list.querySelectorAll(old ? '.pl-task.carried[data-move]' : '.pl-task:is([data-move], .inplace):not(.carried):not(.ghost), .pl-wev')];
    const at = seq.indexOf(row);
    // One press, one place: done ones count as places, and move the same way.
    const dir = e.key === 'ArrowUp' ? -1 : 1;
    const to = Math.max(0, Math.min(seq.length - 1, at + dir));
    e.preventDefault();
    if (at < 0 || to === at) return true;
    seq.splice(to, 0, ...seq.splice(at, 1));
    const id = row.dataset.task;
    const which = e.target.dataset.act || 'words';
    (old ? arrangeCarried(seq.map((x) => x.dataset.task)).then((rows) => this.wrote(rows)) : this.settle(list, seq, id)).then(() => {
      // Keep the keyboard on the task that moved, so it can go on moving.
      const box = list.isConnected ? list : document;
      (box.querySelector(`[data-task="${id}"] [data-act="${which}"]`) || box.querySelector(`[data-task="${id}"] .pl-words`))?.focus();
    });
    return true;
  }

  key(e) {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && this.nudge(e)) return;
    const onTask = !e.target.closest?.('input, textarea, [contenteditable="true"]') && e.target.closest?.('[data-task]');
    // Ctrl + Shift + Backspace, as in the outline: the task (or the ones picked) to the Trash.
    // Delete on its own does the same, out of text (Michael, Dec 8 2026).
    const plainDel = e.key === 'Delete' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.target.closest?.('input, textarea, [contenteditable="true"]');
    if ((plainDel || ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete'))) && (onTask || this.sel?.size)) {
      e.preventDefault();
      const ids = this.sel?.size ? [...this.sel] : [onTask.dataset.task];
      this.remove(ids.map((x) => this.item(x)).filter(Boolean));
      return;
    }
    // Shift + Down / Up on a task picks it and the next one, for a group delete.
    if (onTask && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const rows = [...onTask.closest('.pl-list, .pl-steps, .pl-sheet, #plan')?.querySelectorAll('.pl-task[data-move]') || []];
      const at = rows.indexOf(onTask);
      const next = rows[at + (e.key === 'ArrowDown' ? 1 : -1)];
      if (at < 0 || !next) return;
      e.preventDefault();
      if (!this.sel?.has(onTask.dataset.task)) this.select(onTask.dataset.task, onTask);
      this.select(next.dataset.task, next, true);
      next.querySelector('.pl-words')?.focus();
      return;
    }
    // Today as an outline: on a task, Ctrl + Down / Up opens or closes its lines in place, Alt + Right zooms in.
    if (onTask && onTask.classList.contains('pl-ol') && !e.shiftKey && !e.metaKey) {
      const id = onTask.dataset.task;
      const it = this.item(id);
      if (it && e.ctrlKey && !e.altKey && !this.zpick?.id && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        this.fold(id, e.key === 'ArrowDown');
        // Its lines as they are now (written here a moment ago, perhaps), and the keyboard stays on it.
        this.refresh().then(() => this.focusWords(id));
        return;
      }
      if (it && e.altKey && !e.ctrlKey && e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); this.open(it); return; }
    }
    if (e.key === 'Escape' && (this.sel?.size || this.picking) && !e.target.closest?.('input')) { if (this.picking) this.stopPicking(); else this.unselect(); return; }
    // Ctrl + Z right after a delete here brings it back.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && this.undos.length && !['week', 'ahead', 'year'].includes(this.tab) && !e.target.closest?.('input, textarea, [contenteditable="true"]')) {
      e.preventDefault();
      this.undos.pop()();
      return;
    }
    const input = e.target.closest?.('input[data-add]');
    if (!input) return;
    if (e.key === 'Escape') { input.value = ''; input.blur(); return; }
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    this.add(input);
  }

  // What's in an add box becomes a task; the box empties and keeps the caret.
  add(input) {
    if (!input.value.trim()) return;
    const { title, est, repeat } = parseAdd(input.value);
    const steps = input.dataset.add === 'steps' && this.world;
    // Added under "Any day this week": loose in that week. From Month
    // ("week:<monday>") or Year ("month:<yyyy-mm>"): loose in that week or month.
    const [kind, at] = String(input.dataset.add).split(':');
    const loose = input.dataset.add === 'tray' ? { kind: 'week', start: weekOf(this.week || this.today)[0] }
      : kind === 'week' ? { kind: 'week', start: at } : kind === 'month' ? { kind: 'month', start: `${at}-01` } : kind === 'year' ? { kind: 'later', start: null } : null;
    const day = steps || loose ? null : input.dataset.add;
    input.value = '';
    addTask({ text: title, day, est, repeat, span: loose, order: this.lastOrder(day), home: steps ? stepsHome(this.world) : null }).then(async (rows) => {
      await this.wrote(rows);
      // Added straight to a plan, it's on the Tasks page: one tap puts it in a project.
      const line = rows.find((r) => r.kind === 'line' && r.fields?.task);
      if (!steps && line && !repeat) this.hooks.toast?.(`Added “${clip(title)}” (not in a project)`, { label: 'Project…', run: () => this.projectMenu([line.id], this.sheet.querySelector(`[data-task="${CSS.escape(line.id)}"]`) || input) });
      // One that repeats starts on the first day it lands on: say so when that isn't here.
      const made = rows.at(-1)?.fields?.task;
      if (repeat && made && made.day !== (day || this.today)) this.hooks.toast?.(`${repeatWord(made.repeat)}: the first one is ${dayWord(made.day, this.today) === 'Tomorrow' ? 'tomorrow' : `on ${long(made.day, { weekday: 'long', month: 'short', day: 'numeric' })}`}`);
    });
  }

  async tick(i, done) {
    // First light ticked anywhere counts as read: the places move on.
    if (done && isLight(i.row) && i.task.day === this.today) { await this.now.light.load(); return this.now.light.read(); }
    const row = await tickTask(i.row.id, done, Date.now(), i.occ || null);
    const id = i.row.id;
    this.just = done ? id : null;
    this.took = null;
    if (done && row && !row.fields.task.habit) {
      // With the question switched off, a timed task still keeps its time.
      const on = timed(row.fields.task);
      if (on) await tookTask(id, on);
    }
    await this.wrote(row);
    // Out of sight once ticked: Undo is right there, in case it was the wrong one.
    if (done && row && this.hooks.off?.('donetasks')) {
      this.hooks.toast?.(`“${clip(i.row.text)}” done, and out of sight`, { label: 'Undo', run: async () => { this.just = null; await this.wrote(await tickTask(id, false, Date.now(), i.occ || null)); } });
    }
  }



  async timerFor(i) {
    await this.wrote(i.task.run ? await stopTimer(i.row.id) : await startTimer(i.row.id));
  }

  // A stretch of work keeps its length when its first day moves.
  async move(i, day) {
    await this.wrote(await moveTask(i.row.id, day, this.lastOrder(day)));
  }

  async est(i, minutes) {
    await this.wrote(await setTask(i.row.id, { est: minutes }));
  }


  async askFree() {
    const v = await askText({ title: 'Free hours in a week', value: String(this.free), type: 'number', ok: 'Save', body: 'The hours you really have for tasks in a week. Each week’s plan is weighed against it.' });
    const n = Number(v);
    if (!v || !(n > 0) || n > 168) return;
    await this.wrote(await savePlanSettings({ free: n }));
  }

  async askDayEnd() {
    const pad = (n) => String(n).padStart(2, '0');
    const v = await askText({ title: 'When does your day end?', type: 'time', value: `${pad(Math.floor(this.dayEnd) % 24)}:${pad(Math.round((this.dayEnd % 1) * 60))}`, ok: 'Save', body: '“Left today” counts from now to then, less what’s on your calendar.' });
    const m = /^(\d{1,2}):(\d\d)/.exec(String(v || ''));
    if (!m) return;
    const hour = Number(m[1]) + Number(m[2]) / 60;
    if (!(hour > 0)) return;
    await this.wrote(await savePlanSettings({ dayEnd: hour }));
  }


  // The menu for a task, the same wherever the task shows (the plan, a week,
  // the label after its words on a page).
  menu(i, anchor, at) {
    if (!i) return;
    const t = i.task;
    const done = !!i.row.fields?.done;
    const items = [];
    const rep = isRepeat(t);
    // One time a repeating task was done: take it back.
    if (i.occ) {
      items.push({ label: 'Not done after all', run: () => this.tick(i, false) });
      items.push('sep', { label: 'How it’s going', sub: this.historyItems(i) }, { label: 'Open it where it’s written', run: () => this.hooks.openEntry(i.row.id) });
      return popMenu(anchor, items, at);
    }
    // Zoom in first (Today as an outline: the menu the dots and a hold bring up).
    if (!i.ghost) items.push({ label: 'Zoom in', run: () => this.open(i) });
    if (done) items.push({ label: 'Not done after all', run: () => this.tick(i, false) });
    else {
      items.push({ label: 'Done', run: () => this.tick(i, true) });
      if (t.run) items.push({ label: 'Stop the timer', run: () => this.timerFor(i) });
    }
    // On a phone, a quick way to the ends of the day without sliding past everything.
    // With plain rows, what the row no longer says is said here.
    {
      const bits = [];
      const where = this.placeOf(i);
      if (where) bits.push(`In ${where}`);
      if (!done && t.day && t.day < this.today) bits.push(`From ${long(t.day, { weekday: 'short', month: 'short', day: 'numeric' })}`);
      else if (!done && t.day && t.day !== this.today) bits.push(dayWord(t.day, this.today));
      else if (!done && !t.day && spanOf(t)) bits.push(whenWord(t, this.today));
      if (t.owner && t.owner !== 'me') bits.push(String(t.owner));
      if (Array.isArray(t.worked) && t.worked.length) bits.push(`Worked on ${t.worked.length === 1 ? 'once' : `${t.worked.length} times`}`);
      if (bits.length) items.push({ note: bits.join(' · ') });
      if (!done && t.day && t.day < this.today && !rep && !i.ghost) items.push({ label: 'Put it on today', run: () => this.bringToday([i.row.id]) });
      const hq = i.row.fields?.hq;
      if (hq?.link && /^https:\/\//.test(hq.link)) items.push({ label: 'Open it on the Acro HQ board', run: () => window.open(hq.link, '_blank', 'noopener') });
      if (items.length) items.push('sep');
    }
    const list = anchor?.dataset?.move && anchor.closest?.('.pl-list');
    if (list) items.push('sep', { label: 'Move to the top', run: () => this.toEnd(list, i.row.id, true) }, { label: 'Move to the bottom', run: () => this.toEnd(list, i.row.id, false) });
    items.push('sep', { label: `When…${hover.matches ? '  (Alt + W)' : ''}`, run: () => this.pickWhenFor(this.movingIds(i.row.id), { anchor, at }) }, 'sep',
      // It can come round again; one that does can be a habit, with no hours.
      ...(!done && !isStretch(t) && !t.mark ? [{ label: rep ? repeatWord(t.repeat) : 'Repeat', sub: this.repeatItems(i) }] : []),
      ...(!done && rep ? [
        { label: 'A habit', current: !!t.habit, run: async () => { await this.wrote(await setTask(i.row.id, { habit: !t.habit })); if (!t.habit) this.hooks.toast?.('A habit now: no hours, and a click on it shows how it’s going'); } },
        { label: 'Skip this one', run: async () => this.wrote(await skipTask(i.row.id)) },
        { label: 'How it’s going', sub: this.historyItems(i) },
      ] : []),
      ...(plainLine(i.row) ? [{ label: 'Change the words…', run: async () => { const v = await askText({ title: 'Its words', value: i.row.text || '', ok: 'Save' }); if (v && String(v).trim() && String(v).trim() !== i.row.text) await this.wrote(await renameTask(i.row.id, String(v))); } }] : []),
      // With a day, it can be a date to hit: a diamond in Weeks ahead.
      ...(!done && t.day && !isStretch(t) && !rep ? [
        { label: 'A date to hit', current: !!t.mark, run: async () => this.wrote(await setTask(i.row.id, { mark: t.mark ? null : 'date' })) },
        ...(t.mark ? [{ label: 'This date can’t move', current: t.mark === 'hard', run: async () => this.wrote(await setTask(i.row.id, { mark: t.mark === 'hard' ? 'date' : 'hard' })) }] : [])
      ] : []),
      // On the Acro HQ board: hand it to Nate (it leaves your day, stays on the plan) or take it back.
      ...(i.row.fields?.hq && !done ? [t.owner && t.owner !== 'me'
        ? { label: 'Make it mine', run: async () => { await this.wrote(await setTask(i.row.id, { owner: null })); this.hooks.toast?.('Yours again: it’s on your day, and on the board as yours'); } }
        : { label: 'Hand to Nate', run: async () => { await this.wrote(await setTask(i.row.id, { owner: 'Nate' })); this.hooks.toast?.('Handed to Nate: it goes on the board as his and leaves your day'); } }] : []),
      'sep',
      ...(!boardTheirs(i.row, t) && !i.ghost && !i.occ ? [{ label: i.world ? 'Move to another project…' : 'Move to a project…', run: () => this.projectMenu(this.movingIds(i.row.id), anchor, at) }] : []),
      { label: 'Open it where it’s written', run: () => this.hooks.openEntry(i.row.id) },
      ...(this.hooks.beside?.(i.row.id) ? [{ label: 'Open it beside', run: this.hooks.beside(i.row.id) }] : []),
      { label: 'Not a task any more', run: async () => { await this.wrote(await unTask(i.row.id)); this.hooks.toast?.('It’s a plain line again, still where it was written'); } },
      ...(this.canRemove(i) ? ['sep', { label: this.sel?.size > 1 && this.sel.has(i.row.id) ? `Delete ${this.sel.size} tasks` : 'Delete', danger: true, run: () => this.remove(this.sel?.size > 1 && this.sel.has(i.row.id) ? [...this.sel].map((x) => this.item(x)).filter(Boolean) : [i]) }] : [])
    );
    popMenu(anchor, items, at);
  }

  // Move to a project… (Dec 10, Michael: a task added on the Week had no easy
  // way into an area or a project). The projects by area, then the Tasks page.
  async projectMenu(ids, anchor, at) {
    ids = ids.filter(Boolean);
    if (!ids.length) return;
    const [as, ws] = await Promise.all([areas(), liveWorlds()]);
    const here = ids.length === 1 ? this.item(ids[0])?.world?.id || null : undefined;
    const items = [{ note: ids.length === 1 ? 'Move it to a project' : `Move ${ids.length} tasks to a project`, plain: true }];
    const byArea = new Map();
    for (const w of ws) { const k = w.area_id || ''; if (!byArea.has(k)) byArea.set(k, []); byArea.get(k).push(w); }
    const put = (list) => list.sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.title).localeCompare(b.title)).forEach((w) => items.push({ label: w.title || 'Untitled', current: w.id === here, run: () => this.intoProject(ids, w) }));
    for (const a of as) { const list = byArea.get(a.id); if (!list?.length) continue; items.push({ note: a.title || 'Untitled' }); put(list); byArea.delete(a.id); }
    const rest = [...byArea.values()].flat();
    if (rest.length) { items.push({ note: 'No area' }); put(rest); }
    items.push('sep', { label: 'Not in a project (the Tasks page)', current: here === null, run: () => this.intoProject(ids, null) });
    popMenu(anchor || document.body, items, at);
  }

  // Moves lines (and what's under them) to the end of a project's Steps, with Undo.
  async intoProject(ids, w) {
    const home = w ? stepsHome(w) : tasksHome();
    await ensureHome(home);
    const back = [];
    for (const id of ids) {
      let r = await getEntry(id);
      if (!r) continue;
      // Where it was: its page or day (a nested line comes back to the end of it).
      let root = r;
      for (let n = 0; root && n < 60 && !['page', 'day', 'chapter'].includes(root.kind); n++) root = root.parent_id ? await getEntry(root.parent_id) : null;
      if (root?.id === home.id) continue;
      if (await moveEntry(id, home.id)) back.push({ id, to: root?.id });
    }
    if (!back.length) return;
    await this.wrote(await Promise.all(back.map((b) => getEntry(b.id))));
    const first = await getEntry(back[0].id);
    const words = back.length === 1 ? `“${clip(first?.text)}”` : `${back.length} tasks`;
    this.hooks.toast?.(`${words} → ${w ? w.title || 'Untitled' : 'the Tasks page'}`, { label: 'Undo', run: async () => {
      for (const b of back) if (b.to) await moveEntry(b.id, b.to);
      await this.wrote(await Promise.all(back.map((b) => getEntry(b.id))));
      this.hooks.toast?.('Put back where it was');
    } });
  }

  // How often it comes round. It starts from the day it's on (or today).
  repeatItems(i) {
    const t = i.task;
    const r = t.repeat || null;
    const base = t.day && t.day > this.today ? t.day : this.today;
    const day = long(base, { weekday: 'long' });
    const d = dow(base);
    const n = dateOf(base).getDate();
    const is = (every, k = 1, days = null) => !!r && r.every === every && (r.n || 1) === k && (!days || JSON.stringify(r.days?.length ? r.days : [dow(r.from)]) === JSON.stringify(days));
    const set = (rule) => async () => this.wrote(await setRepeat(i.row.id, rule));
    return [
      { label: 'Doesn’t repeat', current: !r, run: set(null) },
      { label: 'Every day', current: is('day'), run: set({ every: 'day' }) },
      { label: 'Weekdays', current: is('weekdays'), run: set({ every: 'weekdays' }) },
      { label: `Every ${day}`, current: is('week', 1, [d]), run: set({ every: 'week', days: [d] }) },
      { label: `Every other ${day}`, current: is('week', 2, [d]), run: set({ every: 'week', n: 2, days: [d] }) },
      { label: `Every month on the ${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`, current: is('month'), run: set({ every: 'month' }) },
      { label: 'Pick the days…', run: async () => {
        const v = await askText({ title: 'Which days of the week?', value: r?.every === 'week' && r.days?.length ? r.days.map((x) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][x - 1]).join(', ') : '', placeholder: 'Mon, Wed, Fri', ok: 'Save' });
        if (v === null || v === undefined || v === false || !String(v).trim()) return;
        const days = readDays(String(v));
        if (!days) { this.hooks.toast?.('Didn’t catch that. Try Mon, Wed, Fri.'); return; }
        await set({ every: 'week', days })();
      } }
    ];
  }

  // How a repeating task is going: in a row, and the last four weeks.
  historyItems(i) {
    const t = i.task;
    const h = history(this.item(i.row.id)?.row.fields.task || t, this.today);
    const grid = make('div', 'hb');
    grid.setAttribute('role', 'img');
    const head = make('div', 'hb-row hb-head');
    for (const d of ['M', 'T', 'W', 'T', 'F', 'S', 'S']) head.append(make('span', '', d));
    grid.append(head);
    for (const week of h.weeks) {
      const row = make('div', 'hb-row');
      for (const d of week) {
        const c = make('i', `hb-${d.state}${d.iso === this.today ? ' today' : ''}`);
        c.title = `${long(d.iso, { weekday: 'short', month: 'short', day: 'numeric' })}${d.state === 'done' ? ': done' : d.state === 'missed' ? ': missed' : d.state === 'open' ? ': still open' : ''}`;
        row.append(c);
      }
      grid.append(row);
    }
    const said = h.streak > 1 ? `${h.streak} in a row` : h.streak === 1 ? 'Done the last time' : h.done ? 'Not the last time' : 'Not done yet';
    const count = h.due ? ` · ${h.done} of the last ${h.due}` : '';
    grid.setAttribute('aria-label', `${said}${count}. The last four weeks, day by day.`);
    return [
      { note: `${repeatWord(t.repeat)}${t.habit ? ' · a habit' : ''}`, plain: true },
      { note: `${said}${count}`, plain: true },
      { el: grid }
    ];
  }

  // The label after a task's words on a page was clicked.
  async chipMenu(id, anchor) {
    this.items = await loadTasks();
    // Someone else's (Nate's) is on no day of yours, but its label still has a menu.
    const i = this.item(id) || (await loadTasks(undefined, { withAway: true })).find((x) => x.row.id === id);
    if (i) this.menu(i, anchor);
  }

  // New words for a task, right in the plan.
  rename(i, el, { at = null, outline = false } = {}) {
    // On a phone the words are already the box (taskRow): it's wired once, on focus.
    const own = el.tagName === 'TEXTAREA';
    if (own && el.classList.contains('pl-rename')) return;
    // Where the click landed in the words, for the cursor to go there.
    let caret = null;
    if (at) {
      const pos = document.caretPositionFromPoint?.(at.x, at.y);
      const r = !pos && document.caretRangeFromPoint?.(at.x, at.y);
      const node = pos?.offsetNode || r?.startContainer;
      if (node && el.contains(node)) caret = pos ? pos.offset : r.startOffset;
    }
    const input = own ? el : make('input', `pl-rename${outline ? ' pl-ol-in' : ''}`);
    if (own) input.classList.add('pl-rename', 'pl-ol-in');
    else { input.type = 'text'; input.value = i.row.text || ''; }
    input.setAttribute('aria-label', 'The task’s words');
    input.enterKeyHint = 'done';
    this.renaming = true;
    let over = false;
    const id = i.row.id;
    const finish = async (save, then = null) => {
      if (over) return;
      over = true;
      this.renaming = false;
      const text = input.value.trim();
      if (then) then();
      if (save && text && text !== i.row.text) await this.wrote(await renameTask(id, text));
      else if (then) await this.refresh();
      else await this.refresh();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      if (!outline) return;
      // The outline's keys, on the task's own line.
      const k = e.key;
      if (k === 'Tab' && !e.shiftKey) { e.preventDefault(); finish(true, () => { this.fold(id, true); this.startUnder = id; }); }
      else if (e.ctrlKey && !e.altKey && (k === 'ArrowDown' || k === 'ArrowUp')) { e.preventDefault(); finish(true, () => this.fold(id, k === 'ArrowDown')); }
      else if (e.altKey && !e.ctrlKey && k === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); finish(true).then(() => this.open(this.item(id) || i)); }
      else if (e.ctrlKey && k === 'Enter') { e.preventDefault(); finish(true).then(() => { const it = this.item(id); if (it) this.tick(it, !it.row.fields?.done); }); }
      else if (k === 'ArrowDown' && !e.ctrlKey && !e.altKey && !e.shiftKey && this.unfolded(id) && this.lines?.editorFor(id)) { e.preventDefault(); const ed = this.lines.editorFor(id); finish(true).then(() => ed.isDestroyed || ed.commands.focus('start')); }
    });
    input.addEventListener('blur', () => finish(true));
    if (own) {
      // One line of words: Enter (or a pasted line break) ends it, as in the box.
      input.addEventListener('beforeinput', (e) => { if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); finish(true); } });
      input.addEventListener('input', () => { if (/[\r\n]/.test(input.value)) input.value = input.value.replace(/\s*[\r\n]+\s*/g, ' '); });
      return;
    }
    el.replaceWith(input);
    input.focus();
    if (caret != null) input.setSelectionRange(caret, caret);
    else if (outline) input.setSelectionRange(input.value.length, input.value.length);
    else input.select();
  }

  // ---------- dragging ----------

  // Day: drag a task up or down to reorder. Week: drag it to another day, or
  // to the tray.
  drags(root) {
    let id = null;
    // Resting on a ruler stop with a line: the view under it zooms there.
    let rest = null;
    const restOn = (stop) => {
      if (rest?.stop === stop) return;
      clearTimeout(rest?.timer);
      rest = stop ? { stop, timer: setTimeout(() => zoomTo({ stop }), 700) } : null;
    };
    const clear = () => root.querySelectorAll('.drop-before, .drop-after, .drop-on').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'drop-on'));
    // A step lifted from the shelf on a phone (or in One column): the week
    // folds into seven big strips to drop it on (his favourite, Nov 13).
    const strips = (on) => {
      this.stripsOn = !!on;
      const w = this.sheet.querySelector('.pw-planner.one');
      if (!w || w.classList.contains('strips') === !!on) return;
      w.classList.toggle('strips', !!on);
      // The strips come into sight above the shelf, wherever the page was scrolled to.
      if (on) { const top = w.getBoundingClientRect().top; const bar = (document.querySelector('.zm-top, .topbar, #topbar')?.getBoundingClientRect().bottom || 56) + 6; if (top < bar) window.scrollBy(0, top - bar); }
    };
    const spot = (e, target = e.target) => {
      // The zoom (Part 3): a place that names its time (a week, a month, the
      // Not planned shelf) or a stop on the ruler.
      const dz = target?.closest?.('[data-drop], .zm-ruler .zm-stop[data-stop]');
      if (dz) { const drop = dz.dataset.drop || stopKey(dz.dataset.stop, this.today); if (drop) return { drop, dz, stop: dz.dataset.stop || null }; }
      // The steps shelf: a shelf line onto another (before or after it), or
      // a line from the week onto the shelf (off its day).
      const ss = target?.closest?.('.sf');
      if (ss) {
        if (!this.dragFromShelf) return { shelf: ss, off: true };
        const over = target.closest('.sf-row[data-sid], .sf-ch[data-sid]');
        const mine = ss.querySelector(`[data-sid="${CSS.escape(id || '')}"]`);
        if (!over || over === mine || over.dataset.kind !== mine?.dataset.kind) return { shelf: ss, none: true };
        const b = over.getBoundingClientRect();
        return { shelf: ss, over, before: e.clientY < b.top + b.height / 2 };
      }
      // The strips a phone's week turns into while a step comes up from the shelf.
      const strip = target?.closest?.('.pw-planner.strips .pw-day, .pw-planner.strips .pw-tray');
      if (strip) {
        const wl = strip.querySelector('.pw-list');
        return { zone: strip, wl, rows: [...wl.querySelectorAll('.pw-task[data-move]')].filter((r) => r.dataset.task !== id), after: [...wl.querySelectorAll('.pw-task[data-move]')].filter((r) => r.dataset.task !== id).at(-1) || null };
      }
      // Week: a day, Any day or Not planned, at a place among its tasks.
      const zone = target?.closest?.('.pw-day, .pw-tray, .pw-np, .pm-cell, .pm-any');
      if (zone) {
        const wl = zone.querySelector('.pw-list');
        const rows = [...wl.querySelectorAll('.pw-task[data-move]')].filter((r) => r.dataset.task !== id);
        let after = null;
        for (const r of rows) { const b = r.getBoundingClientRect(); if (e.clientY > b.top + b.height / 2) after = r; }
        return { zone, wl, rows, after };
      }
      // What's when: over a heading (or a folded one), at the end of it.
      const sec = target?.closest?.('.ww-sec');
      let list = target?.closest?.('.pl-list');
      if (sec && (!list || target.closest('.ww-h') || list.hidden)) {
        list = sec.querySelector('.ww-list');
        const rest = [...list.querySelectorAll('.pl-task:not(.done):not(.ghost):not(.carried)')].filter((r) => r.dataset.task !== id);
        return { list, rows: rest, after: list.hidden ? rest.at(-1) || null : rest.at(-1) || null, sec };
      }
      if (!list) return null;
      // In a woven plan the events count as places too: a task can go just above or below one.
      const all = [...list.querySelectorAll('.pl-task:is(:not(.done), .inplace):not(.ghost), .pl-wev, .pl-part')].filter((r) => r.dataset.task !== id && r.closest('.pl-list') === list);
      let after = null;
      for (const r of all) { const b = r.getBoundingClientRect(); if (e.clientY > b.top + b.height / 2) after = r; }
      // Tasks from earlier days sit on top. One of those can move among them
      // (they keep their day); today's own tasks can go as high as just under them.
      const old = all.filter((r) => r.classList.contains('carried'));
      const rest = all.filter((r) => !r.classList.contains('carried'));
      const inOld = old.length > 0 && (after ? after.classList.contains('carried') : true);
      const movingOld = !!list.querySelector(`.pl-task.carried[data-task="${CSS.escape(id || '')}"]`);
      if (inOld && movingOld) return { list, rows: old, after, carried: true };
      return { list, rows: rest, after: inOld ? null : after };
    };
    const show = (s) => {
      clear();
      root.querySelectorAll('.pull-over').forEach((x) => x.classList.remove('pull-over'));
      document.querySelectorAll('.zm-dropon').forEach((x) => x.classList.remove('zm-dropon'));
      restOn(s?.stop || null);
      if (!s) return;
      if (s.drop) { s.dz.classList.add('zm-dropon'); return; }
      if (s.shelf) { if (s.off) s.shelf.classList.add('drop-on'); else if (s.over) s.over.classList.add(s.before ? 'drop-before' : 'drop-after'); return; }
      if (s.zone?.closest('.strips')) { s.zone.classList.add('drop-on'); return; }
      if (s.sec && (s.list.hidden || !s.rows.length)) s.sec.classList.add('pull-over');
      else if (s.wl && s.wl.dataset.day && s.wl.dataset.day !== 'none') {
        if (s.after) s.after.classList.add('drop-after');
        else if (s.rows[0]) s.rows[0].classList.add('drop-before');
        else s.zone.classList.add('drop-on');
      } else if (s.zone) s.zone.classList.add('drop-on');
      else if (s.after) s.after.classList.add('drop-after');
      else (s.rows[0] || s.list.querySelector('.pl-add'))?.classList.add('drop-before');
    };
    const land = async (s, moved) => {
      root.querySelectorAll('.pull-over').forEach((x) => x.classList.remove('pull-over'));
      if (!s) return;
      document.querySelectorAll('.zm-dropon').forEach((x) => x.classList.remove('zm-dropon'));
      restOn(null);
      if (s.drop) {
        if (moved.startsWith('part:')) return this.refresh();
        const t = parseKey(s.drop);
        const i = this.item(moved);
        if (!i || !t) return this.refresh();
        const at = timeOf(i, this.today);
        if (JSON.stringify(at) === JSON.stringify(t) && this.movingIds(moved).length === 1) return this.refresh();
        // Onto the month it's already on a day in: it keeps its day.
        if (t.g === 'month' && at.g === 'day' && at.d.slice(0, 7) === t.m && this.movingIds(moved).length === 1) return this.refresh();
        return moveTo(this, this.movingIds(moved), t);
      }
      strips(false);
      if (s.shelf) {
        if (s.off) { const i = this.item(moved); return i && (i.task.day || spanOf(i.task)) ? this.applyWhen(this.movingIds(moved), null, '') : this.refresh(); }
        if (s.over) return this.stepShelf.moveOnto(moved, s.over.dataset.sid, s.before);
        return this.redraw();
      }
      // Only a step (a task) goes onto a day: a heading, a project or an area stays.
      if (s.zone && !this.item(moved)) {
        const r = await getEntry(moved);
        if (!r || r.kind !== 'line' || !taskOf(r)) return this.redraw();
      }
      // A divider only moves inside its own day's list.
      if (moved.startsWith('part:') && (s.zone || s.sec || s.carried || !s.list?.dataset.day || s.list.dataset.bucket)) return this.refresh();
      const ids = this.movingIds(moved);
      if (s.zone) return this.weekDrop(s, ids, moved);
      // A heading of Plan: its time, at that place under it (a folded one opens).
      const bucket = s.list?.dataset.bucket || (s.sec && s.list?.hidden ? s.sec.dataset.bucket : null);
      if (bucket && !s.carried) {
        if (!s.sec?.classList.contains('pl-fline')) this.planFold(bucket, true);
        let seq = s.rows.map((r) => r.dataset.task).filter((x) => !ids.includes(x));
        seq.splice(s.after ? seq.indexOf(s.after.dataset.task) + 1 : 0, 0, ...ids);
        if (s.list.hidden) seq = this.bucketSeq(bucket, ids);
        return this.placeIn(bucket, seq, ids);
      }
      const seq = [...s.rows];
      seq.splice(s.after ? seq.indexOf(s.after) + 1 : 0, 0, { id: moved });
      if (s.carried) return this.wrote(await arrangeCarried(seq.map((x) => x.dataset?.task || x.id)));
      return this.settle(s.list, seq, moved);
    };
    this.touchDrags(root, { spot, show, clear: () => { clear(); }, land, setId: (v) => { id = v; }, lifted: (row) => { this.dragFromShelf = !!row.closest('.sf'); if (this.dragFromShelf) strips(true); }, dropped: () => strips(false) });
    if (root === this.sheet) this.dropHere = { spot, show, land };
    root.addEventListener('dragstart', (e) => {
      const row = e.target.closest?.('[data-task][draggable="true"]');
      if (!row) return;
      id = row.dataset.task;
      Plan.dragging = id;
      this.dragFromShelf = !!row.closest('.sf');
      if (this.dragFromShelf) requestAnimationFrame(() => strips(true));
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', row.textContent.trim());
      requestAnimationFrame(() => { row.classList.add('dragging'); document.documentElement.classList.add('pl-dragging'); });
    });
    // The row may be drawn anew before the drag ends, so its dragend never comes: any drop, or the mouse moving free again, ends it too.
    if (!Plan.dragEnds) {
      Plan.dragEnds = true;
      const end = () => document.documentElement.classList.remove('pl-dragging');
      document.addEventListener('dragend', () => { Plan.dragging = null; }, true);
      document.addEventListener('drop', end, true);
      document.addEventListener('dragend', end, true);
      document.addEventListener('mousemove', (e) => { if (!e.buttons && document.documentElement.classList.contains('pl-dragging')) end(); }, true);
    }
    root.addEventListener('dragend', () => { id = null; clear(); strips(false); document.documentElement.classList.remove('pl-dragging'); root.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging')); });
    root.addEventListener('dragover', (e) => {
      if (!id && Plan.dragging) id = Plan.dragging;
      if (!id) return;
      const s = spot(e);
      if (!s) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      show(s);
    });
    root.addEventListener('drop', async (e) => {
      if (!id && Plan.dragging) id = Plan.dragging;
      if (!id) return;
      const s = spot(e);
      const moved = id;
      id = null;
      clear();
      if (!s) return;
      e.preventDefault();
      return land(s, moved);
    });
  }

  // A drop on the Week: onto a day at its place in that day's order, onto
  // Any day this week, or onto Not planned (off the plan).
  async weekDrop(s, ids, moved) {
    const i = this.item(moved);
    if (!i) return this.refresh();
    const day = s.wl?.dataset.day ?? s.zone.dataset.day ?? '';
    if (day === 'none') {
      if (ids.every((x) => unplannedOf(this).some((u) => u.row.id === x))) return this.refresh();
      return this.applyWhen(ids, null, '');
    }
    if (!day) {
      if (ids.length === 1 && spanOf(i.task)?.kind === 'week' && !i.task.day) return this.refresh();
      return this.pullDrop({ zone: s.zone }, ids);
    }
    // Its place among the day's tasks: the ones already there keep their order around it.
    const seq = s.rows.map((r) => r.dataset.task).filter((x) => !ids.includes(x));
    seq.splice(s.after ? seq.indexOf(s.after.dataset.task) + 1 : 0, 0, ...ids);
    const there = ids.filter((x) => this.item(x)?.task.day === day);
    if (there.length === ids.length) {
      const rows = await arrange(seq, day);
      return rows.length ? this.wrote(rows) : this.refresh();
    }
    const rows = await this.applyWhen(ids, { day }, long(day, { weekday: 'long' }));
    const ok = new Set([...there, ...rows.map((r) => r.id)]);
    return this.wrote(await arrange(seq.filter((x) => !ids.includes(x) || ok.has(x)), day));
  }

  // On a touch screen, as in Workflowy (and as in the outline): press and hold
  // anywhere on a task and it lifts, then follows the finger (a quick swipe
  // still scrolls). On its six dots it slides at once; a tap there zooms in,
  // and holding them still brings up its menu. Near the top or bottom of the
  // screen the page scrolls along for as long as the finger stays there.
  touchDrags(root, { spot, show, clear, land, setId, lifted = () => {}, dropped = () => {} }) {
    const HOLD = 400; // ms held on a task before it lifts
    const MENU_HOLD = 450; // ms held still on the dots before the menu comes
    let t = null; // { row, id, x, y, armed, moving, grip, timer, lift, dy, lastX, lastY, raf }
    const end = () => {
      if (!t) return;
      clearTimeout(t.timer);
      cancelAnimationFrame(t.raf);
      t.lift?.remove();
      if (t.moving) dropped();
      t.row.classList.remove('dragging', 'pl-armed');
      const html = document.documentElement;
      html.classList.remove('pl-touchdrag');
      // A task that was held stays out of typing, as in the outline: no
      // keyboard and no words picked, so the next one can be held straight away.
      if (t.armed) {
        html.classList.add('pl-calm');
        getSelection()?.removeAllRanges?.();
        if (document.activeElement?.closest?.('#plan, .pl-list') && document.activeElement !== document.body) document.activeElement.blur();
        clearTimeout(this.calmTimer);
        this.calmTimer = setTimeout(() => { html.classList.remove('pl-calm'); getSelection()?.removeAllRanges?.(); }, 400);
      }
      t = null;
      setId(null);
      clear();
    };
    // The finger on the dots sits in the margin, so a miss there is tried again across the middle.
    const at = (x, y) => spot({ clientY: y }, document.elementFromPoint(x, y)) || spot({ clientY: y }, document.elementFromPoint(innerWidth / 2, y));
    const arm = () => {
      if (!t) return;
      t.armed = true;
      t.row.classList.add('pl-armed');
      clearTimeout(this.calmTimer);
      document.documentElement.classList.add('pl-calm');
      getSelection()?.removeAllRanges?.();
      if (!t.grip) navigator.vibrate?.(12);
    };
    const begin = () => {
      t.moving = true;
      setId(t.id);
      const b = t.row.getBoundingClientRect();
      // A copy of the task rides under the finger; the task itself waits, faded, where it was.
      const lift = t.row.cloneNode(true);
      lift.classList.remove('pl-armed', 'sel');
      lift.classList.add('pl-lift');
      lift.removeAttribute('data-task');
      lift.querySelectorAll('[data-task], [data-act]').forEach((x) => { x.removeAttribute('data-task'); x.removeAttribute('data-act'); });
      lift.setAttribute('aria-hidden', 'true');
      Object.assign(lift.style, { left: `${b.left}px`, width: `${b.width}px`, top: `${b.top}px` });
      document.body.append(lift);
      t.lift = lift;
      // It rides just above the finger, so the line where it will land stays in sight.
      t.dy = b.height + 14;
      t.row.classList.add('dragging');
      document.documentElement.classList.add('pl-touchdrag');
      lifted(t.row);
      navigator.vibrate?.(8);
      // Near an edge, keep scrolling while the finger stays there.
      const edge = 72;
      const step = () => {
        if (!t?.moving) return;
        const y = t.lastY;
        // With a project open in the bottom half, its top is the bottom edge.
        const floor = this.hooks.floor?.() || innerHeight;
        const speed = y < edge ? -Math.ceil((edge - y) / 6) : y > floor - edge ? Math.ceil((y - (floor - edge)) / 6) : 0;
        if (speed) { window.scrollBy(0, speed); show(at(t.lastX, y)); }
        t.raf = requestAnimationFrame(step);
      };
      t.raf = requestAnimationFrame(step);
    };
    root.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return end();
      const row = e.target.closest?.('[data-task][data-move]');
      if (!row || e.target.closest('input')) return;
      const { clientX: x, clientY: y } = e.touches[0];
      end();
      const grip = !!e.target.closest('.pl-grip');
      t = { row, id: row.dataset.task, x, y, lastX: x, lastY: y, armed: false, moving: false, grip };
      if (grip) {
        // The dots: a slide moves it at once, a tap zooms in, holding still brings up its menu.
        arm();
        t.timer = setTimeout(() => {
          if (!t || t.moving) return;
          t.menued = true;
          navigator.vibrate?.(12);
          if (this.item(t.id)) this.menu(this.item(t.id), t.row, { left: t.x, top: t.y });
        }, MENU_HOLD);
      } else t.timer = setTimeout(arm, HOLD);
    }, { passive: true });
    root.addEventListener('touchmove', (e) => {
      if (!t) return;
      const { clientX: x, clientY: y } = e.touches[0];
      if (!t.armed) {
        if (Math.hypot(x - t.x, y - t.y) > 10) end(); // a scroll, not a hold
        return;
      }
      e.preventDefault();
      if (t.menued) return;
      t.lastX = x;
      t.lastY = y;
      if (!t.moving) {
        if (Math.hypot(x - t.x, y - t.y) < 6) return;
        clearTimeout(t.timer);
        begin();
      }
      t.lift.style.top = `${y - t.dy}px`;
      show(at(x, y));
    }, { passive: false });
    root.addEventListener('touchend', (e) => {
      if (!t) return;
      const was = t;
      if (!was.moving) {
        end();
        // Held still and let go: it settles back (a menu that came stays open).
        // A quick tap on the dots goes on to zoom in.
        if ((was.armed && !was.grip) || was.menued) e.preventDefault();
        // On the Week and its shelf, a line held and let go without sliding brings up its menu.
        // In the steps shelf, a line held and let go without sliding brings up its menu.
        if (was.armed && !was.grip && !was.menued && was.row.closest('.sf')) return this.stepShelf?.menu(was.row.dataset.sid, was.row, { left: was.x, top: was.y });
        // In the zoom, a line held still and let go is picked: its small bar moves it.
        if (was.armed && !was.grip && !was.menued && this.zpick?.active()) this.zpick.set(was.id, { scroll: false });
        return;
      }
      e.preventDefault(); // no tap on whatever is under the finger
      const { clientX: x, clientY: y } = e.changedTouches[0];
      const s = at(x, y);
      end();
      dropped();
      land(s, was.id);
    });
    root.addEventListener('touchcancel', end);
    // A phone's own long-press menu would end the hold before the finger
    // moves (Android sends it at about half a second): once a task is held
    // it waits (the dots bring up the task's own menu).
    root.addEventListener('contextmenu', (e) => {
      if (t?.armed || t?.moving) { e.preventDefault(); e.stopImmediatePropagation(); } else end();
    }, true);
  }

  mouseHold(root) {
    let h = null;
    const off = () => { if (h) { clearTimeout(h.timer); h.row.classList.remove('pl-armed'); } };
    root.addEventListener('mousedown', (e) => {
      off(); h = null;
      if (e.button !== 0 || !hover.matches || this.picking) return;
      const row = e.target.closest?.('.pl-task.pl-ol[data-task]');
      if (!row || e.target.closest('.pl-check, .pl-kids, .pl-play, .pl-fold, a, input, textarea, button:not(.pl-words, .pl-grip)')) return;
      h = { row, x: e.clientX, y: e.clientY, held: false };
      h.timer = setTimeout(() => { if (h) { h.held = true; row.classList.add('pl-armed'); } }, 450);
    });
    root.addEventListener('mousemove', (e) => { if (h && !h.held && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 5) { off(); h = null; } });
    root.addEventListener('dragstart', () => { off(); h = null; });
    root.addEventListener('mouseup', (e) => {
      if (!h) return;
      const was = h;
      off(); h = null;
      if (!was.held) return;
      // Held still: its menu, and the click that follows does nothing else.
      const stop = (c) => { c.stopImmediatePropagation(); c.preventDefault(); };
      root.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => root.removeEventListener('click', stop, { capture: true }), 0);
      const i = this.item(was.row.dataset.task);
      if (i) this.menu(i, was.row, { left: e.clientX, top: e.clientY });
    });
  }

  // A running timer counts up on the page once a second.
  tickClock() {
    clearInterval(this.clockTimer);
    const running = this.items.filter((i) => i.task.run);
    if (!running.length) return;
    this.clockTimer = setInterval(() => {
      if (!this.dayShown && !this.pageShown && !this.stepsShown) { clearInterval(this.clockTimer); return; }
      for (const el of document.querySelectorAll('[data-timer]')) {
        const i = this.item(el.dataset.timer);
        if (i) el.textContent = clock(i.task, Date.now());
      }
    }, 1000);
  }
}

// A task kept in step with the Acro HQ board, deleted here, is deleted on the
// board too: the mark tells the board sync it was meant (a page or project
// put in the Trash doesn't take its board tasks with it).
const hqGoes = (row) => (row.fields?.hq?.id ? { ...row, fields: { ...row.fields, hqDelete: Date.now() } } : row);

// A line's words as written: its links as links, its [[links]] as names.
function lineBits(r) {
  const nodes = Array.isArray(r.content) ? r.content : Array.isArray(r.content?.content) ? r.content.content : null;
  if (!nodes) return [document.createTextNode(String(r.text || ''))];
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      const href = n.marks?.find((m) => m.type === 'link')?.attrs?.href;
      if (href && /^https?:\/\//i.test(href)) {
        const a = make('a', 'pl-kid-link', n.text || href);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener';
        out.push(a);
      } else out.push(document.createTextNode(n.text || ''));
    } else if (n.type === 'entryRef') {
      const a = make('span', 'pl-kid-ref', n.attrs?.title || 'Untitled');
      out.push(a);
    } else if (n.type === 'hardBreak') out.push(document.createTextNode(' '));
  }
  return out.length ? out : [document.createTextNode(String(r.text || ''))];
}
