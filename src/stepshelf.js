// The steps shelf (Dec 2026, Michael: "this is going to become kind of a
// command center"). Under the Week (and the Month), a window onto his real
// areas, projects and Steps outlines: you zoom from all areas to an area, a
// project and its groups, type, add, nest, move and delete in place, and drag
// steps up onto days. Nothing here is a copy: every change is written to the
// real lines, projects and areas.
//
// Zoom levels and their columns:
//   - All areas: one column per area (empty ones too), then "Not in a
//     project" (lines on the Tasks page and day pages), then "+ New area".
//   - An area: one column per project with steps (and per area inside it);
//     projects with no steps yet wait in a "Projects" column.
//   - A project or a group: one column per top group of its Steps outline (a
//     heading, or a step with lines under it); loose steps first, in "Steps".
// Inside a column it's the Steps outline (circle = step, plain = heading, any
// depth, done ones and notes left out). A step on a day stays here with a
// rust day pill; a loose one has a dashed pill ("This week"). A pill whose
// day has passed is drawn hollow (late). A tap on any pill opens its menu:
// show it, Today, Tomorrow, a day this week, another time, off its day,
// Delete. "N from past days" above the columns clears them all at once.
// Delete (the key) takes the step under the mouse or the one focused.
//
// Keys in a line: Enter (new step below), Tab / Shift + Tab (nest / take it
// back out), Ctrl + Shift + Enter (step ⇄ heading, no day), Backspace on an
// empty line (gone), Ctrl + Shift + Backspace (Trash, with Undo), Alt + Shift
// + Up / Down (move), Alt + 1 to 7 (onto that day of the week shown), Alt + 0
// (off its day), Alt + Left / Esc out of text (zoom the shelf out).
import { make } from './dom.js';
import { media } from './device.js';
import { popMenu, ask } from './menu.js';
import { areas, liveWorlds, newArea, newShaped, setAreaColor } from './library.js';
import { swatches } from './colourpick.js';
import { children, getEntry, putEntries, isTrashed } from './db.js';
import { entry, newId, tagsIn } from './model.js';
import { trash, restore } from './trash.js';
import { GAP, bySort } from './order.js';
import { stepsPage, taskOf, looseWord, spanOf, dateOf, plainLine, addTask, savePlanSettings, addDays, weekOf, boardTheirs, ownerOf, setTask } from './tasks.js';

const hover = media('mouse');
const read = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private */ } };
const dayPill = (iso) => { const d = dateOf(iso); return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getDate()}`; };
const ago = (iso, today) => { const n = Math.round((dateOf(today) - dateOf(iso)) / 864e5); return n === 1 ? 'yesterday' : `${n} days ago`; };
const longDay = (iso) => dateOf(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const LOOSE = 'sf-loose';
const ROOT = 'root';

// What this device remembers: where the shelf is zoomed, what's open, and
// whether steps already on a day are hidden.
export const shelfZoom = () => read('ssZoom', ROOT) || ROOT;
const setZoom = (id) => write('ssZoom', id || ROOT);
export const hideOnDay = () => read('ssHide', false) === true;
const setHide = (on) => write('ssHide', !!on);
// Nate's steps (his on the Acro HQ board) are left out unless asked for (Dec 2026, Michael:
// "I don't want tasks in here that I can't schedule or change").
export const showTheirs = () => read('ssTheirs', false) === true;
const setTheirs = (on) => write('ssTheirs', !!on);
// Folded or open, by id: projects and areas start folded, groups open.
const foldMap = () => read('ssFold', {});
const setFold = (id, open) => { const m = foldMap(); m[id] = !!open; const keys = Object.keys(m); if (keys.length > 800) delete m[keys[0]]; write('ssFold', m); };

// A row's words become typeable when clicked (or tapped), with the caret
// where the click was; before that, a press and a slide drags the row.
export function editIn(el, x = null, y = null) {
  if (!el) return;
  if (el.contentEditable !== 'true') { el.contentEditable = 'true'; el.spellcheck = false; }
  el.focus({ preventScroll: true });
  const s = getSelection();
  let r = null;
  if (x != null && document.caretRangeFromPoint) { r = document.caretRangeFromPoint(x, y); if (r && !el.contains(r.startContainer)) r = null; }
  if (!r) { r = document.createRange(); r.selectNodeContents(el); r.collapse(false); }
  s.removeAllRanges();
  s.addRange(r);
}
// Clicked words, anywhere on the Week, Month and the shelf.
let wired = false;
export function wireEditing(root) {
  if (wired) return;
  wired = true;
  root.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-ed], [data-wed]');
    if (!el || el.contentEditable === 'true' || e.ctrlKey || e.metaKey || e.detail > 1) return;
    editIn(el, e.clientX, e.clientY);
  });
  root.addEventListener('focusout', (e) => {
    const el = e.target.closest?.('[data-ed], [data-wed]');
    if (el) setTimeout(() => { if (document.activeElement !== el) el.removeAttribute('contenteditable'); }, 0);
  });
}

// Every line under a line or page, as a tree, in outline order.
async function linesUnder(id, depth = 0) {
  if (depth > 40) return [];
  const kids = (await children(id)).filter((r) => r.kind === 'line' && !r.deleted && !isTrashed(r) && !r.fields?.mirror).sort(bySort);
  return Promise.all(kids.map(async (row) => ({ row, kids: await linesUnder(row.id, depth + 1) })));
}

const isStep = (row) => !!row?.fields?.task?.v;
const isDone = (row) => !!row?.fields?.done;
const textOf = (row) => String(row?.kind === 'line' ? row.text || '' : row?.title || '').replace(/\s+/g, ' ').trim();

export class StepShelf {
  constructor(plan) {
    this.plan = plan;
    this.zoom = shelfZoom();
    this.nodes = new Map();
    this.root = null;
    this.el = null;
    this.focusNext = null; // { id, at: 'end' | 'start' } after the next draw
    this.active = false; // the last press was in the shelf (Esc zooms it out)
    this.timers = new Map();
    this.installed = false;
  }

  // ---------- reading ----------

  async load() {
    const [as, ws] = await Promise.all([areas(), liveWorlds()]);
    const trees = await Promise.all(ws.map((w) => linesUnder(stepsPage(w.id))));
    const nodes = new Map();
    const root = { id: ROOT, kind: 'root', title: 'All areas', kids: [], parent: null };
    nodes.set(ROOT, root);
    const areaNode = (a) => ({ id: a.id, kind: 'area', row: a, title: a.title || '', kids: [], parent: null });
    for (const a of as) nodes.set(a.id, areaNode(a));
    for (const a of as) {
      const n = nodes.get(a.id);
      const up = a.parent_id && nodes.get(a.parent_id);
      n.parent = up || root;
      n.parent.kids.push(n);
    }
    const lineNode = (t, parent) => {
      const n = { id: t.row.id, kind: 'line', row: t.row, title: t.row.text || '', step: isStep(t.row), parent, kids: [] };
      nodes.set(n.id, n);
      // Notes (plain lines under a step) and done ones aren't shown here.
      n.kids = t.kids.filter((k) => !isDone(k.row) && !(n.step && !isStep(k.row) && !k.kids.some((x) => isStep(x.row)))).map((k) => lineNode(k, n));
      n.notes = t.kids.length - n.kids.length;
      return n;
    };
    const sorted = ws.map((w, i) => ({ w, tree: trees[i] })).sort((a, b) => (a.w.sort || 0) - (b.w.sort || 0) || (a.w.title || '').localeCompare(b.w.title || ''));
    let orphan = null;
    for (const { w, tree } of sorted) {
      let parent = nodes.get(w.area_id);
      if (!parent) {
        if (!orphan) { orphan = { id: 'sf-noarea', kind: 'area', virtual: true, title: 'No area', kids: [], parent: root }; nodes.set(orphan.id, orphan); root.kids.push(orphan); }
        parent = orphan;
      }
      const n = { id: w.id, kind: 'world', row: w, title: w.title || '', kids: [], parent };
      nodes.set(w.id, n);
      n.kids = tree.filter((t) => !isDone(t.row)).map((t) => lineNode(t, n));
      parent.kids.push(n);
    }
    // Lines that aren't in any project: the Tasks page and the day pages.
    const loose = { id: LOOSE, kind: 'loose', title: 'Not in a project', kids: [], parent: root };
    nodes.set(LOOSE, loose);
    const seen = new Set();
    for (const i of this.plan.items || []) {
      if (i.world || i.occ || i.ghost || isDone(i.row) || seen.has(i.row.id)) continue;
      seen.add(i.row.id);
      const n = { id: i.row.id, kind: 'line', row: i.row, title: i.row.text || '', step: true, parent: loose, kids: [], crumb: i.root?.kind === 'day' ? 'Day page' : i.root?.title ? `${i.root.title} page` : '' };
      nodes.set(n.id, n);
      loose.kids.push(n);
    }
    loose.kids.sort((a, b) => (b.row.created_at || 0) - (a.row.created_at || 0));
    root.kids.push(loose);
    this.nodes = nodes;
    this.root = root;
    if (!nodes.has(this.zoom)) this.zoom = ROOT;
  }

  node(id) { return this.nodes.get(id) || null; }
  item(id) { return this.plan.item(id); }
  task(n) { return this.item(n.id)?.task || taskOf(n.row); }
  theirs(n) { return n.kind === 'line' && boardTheirs(n.row, this.task(n)); }
  path() { const out = []; for (let n = this.node(this.zoom); n; n = n.parent) out.unshift(n); return out; }
  // The project a line is in, and the area that holds it.
  worldOf(n) { for (let x = n; x; x = x.parent) if (x.kind === 'world') return x; return null; }
  areaOf(n) { let a = null; for (let x = n; x; x = x.parent) if (x.kind === 'area') a = x; return a; }
  // The nearest area's colour (a sub-area can have its own); none for a line in no project.
  colourOf(n) {
    for (let x = n; x; x = x.parent) if (x.kind === 'area' && x.row?.fields?.color) return x.row.fields.color;
    return this.areaOf(n)?.row ? '' : (this.plan.looseColour || '');
  }

  // Steps under a line (any depth): open ones, and how many of them are on a day.
  counts(n) {
    let open = 0;
    let on = 0;
    const walk = (list) => {
      for (const k of list) {
        if (!showTheirs() && this.theirs(k)) continue;
        if (k.kind === 'line' && k.step && !isDone(k.row)) { open += 1; if (this.task(k)?.day) on += 1; }
        walk(k.kids);
      }
    };
    walk(n.kids);
    return { open, on };
  }

  // ---------- drawing ----------

  draw() {
    if (!this.root) return make('section', 'sf');
    const old = this.el;
    const keep = old ? { left: old.querySelector('.sf-cols')?.scrollLeft || 0, tops: [...old.querySelectorAll('.sf-col')].map((c) => c.scrollTop) } : null;
    const box = make('section', 'sf');
    box.setAttribute('aria-label', 'Steps by area and project');
    const bar = make('div', 'sf-bar');
    const crumbs = make('nav', 'sf-path');
    crumbs.setAttribute('aria-label', 'Where the shelf is');
    const path = this.path();
    path.forEach((n, i) => {
      if (i) crumbs.append(make('i', '', '›'));
      if (i === path.length - 1) crumbs.append(make('b', '', n.title || 'Untitled'));
      else { const b = make('button', '', n.title || 'Untitled'); b.type = 'button'; b.dataset.sf = 'zoom'; b.dataset.sid = n.id; crumbs.append(b); }
    });
    const hide = make('label', 'sf-hide');
    const box2 = make('input');
    box2.type = 'checkbox';
    box2.checked = hideOnDay();
    box2.addEventListener('change', () => { setHide(box2.checked); this.calm(); this.plan.redraw(); });
    hide.append(box2, document.createTextNode(' Hide steps already on a day'));
    // Only when there are some: a switch to show Nate's steps too.
    const nTheirs = this.theirsCount();
    let them = null;
    if (nTheirs) {
      them = make('label', 'sf-hide sf-them');
      const box3 = make('input');
      box3.type = 'checkbox';
      box3.checked = showTheirs();
      box3.addEventListener('change', () => { setTheirs(box3.checked); this.calm(); this.plan.redraw(); });
      them.title = 'Steps that are Nate’s on the Acro HQ board: he schedules and ticks them';
      them.append(box3, document.createTextNode(` Show Nate’s steps (${nTheirs})`));
    }
    bar.append(crumbs, make('span', 'sf-sp'));
    const late = this.lateSteps();
    if (late.length) {
      const lb = make('button', 'sf-late', `${late.length} from past days`);
      lb.type = 'button';
      lb.dataset.sf = 'late';
      lb.title = 'Steps put on a day that has passed and never done: move them, take them off, or delete them';
      bar.append(lb);
    }
    bar.append(...(them ? [them] : []), hide);
    const cols = make('div', 'sf-cols');
    for (const c of this.columns()) cols.append(this.column(c));
    if (this.zoom === ROOT) {
      const add = make('div', 'sf-col sf-addcol');
      const b = make('button', 'sf-add', '+ New area');
      b.type = 'button';
      b.dataset.sf = 'newarea';
      add.append(b);
      cols.append(add);
    }
    box.append(bar, cols);
    this.el = box;
    if (!this.installed) this.install();
    this.wire(box);
    requestAnimationFrame(() => {
      if (keep) { cols.scrollLeft = keep.left; [...cols.querySelectorAll('.sf-col')].forEach((c, i) => { if (keep.tops[i]) c.scrollTop = keep.tops[i]; }); }
      if (this.focusNext) { const f = this.focusNext; this.focusNext = null; this.focus(f.id, f.at); }
    });
    return box;
  }

  // The columns at the zoom: [{ head (a node or null), title, kids, add }].
  columns() {
    const z = this.node(this.zoom) || this.root;
    if (z.kind === 'root') return z.kids.map((a) => ({ head: a.kind === 'loose' ? null : a, title: a.title, kids: a.kids, add: a.kind === 'loose' ? { to: LOOSE, what: 'step' } : a.virtual ? null : { to: a.id, what: 'project' }, loose: a.kind === 'loose' }));
    if (z.kind === 'area') {
      const out = [];
      const plain = [];
      for (const k of z.kids) {
        if (k.kind === 'area' || k.kids.length) out.push({ head: k, title: k.title, kids: k.kids, add: { to: k.id, what: k.kind === 'area' ? 'project' : 'step' } });
        else plain.push(k);
      }
      out.unshift({ head: null, title: 'Projects', kids: plain, add: z.virtual ? null : { to: z.id, what: 'project' } });
      return out;
    }
    // A project or a group: its top groups side by side, loose steps first.
    const groups = [];
    const loose = [];
    for (const k of z.kids) (k.kids.length || !k.step ? groups : loose).push(k);
    return [{ head: null, title: 'Steps', kids: loose, add: { to: z.id, what: 'step' } }, ...groups.map((g) => ({ head: g, title: g.title, kids: g.kids, add: { to: g.id, what: 'step' } }))];
  }

  column(c) {
    const col = make('div', 'sf-col');
    const colour = c.head ? this.colourOf(c.head) : c.loose ? this.plan.looseColour || '' : this.colourOf(this.node(this.zoom));
    if (colour) col.style.setProperty('--ac', colour);
    if (c.head?.kind === 'area') col.classList.add('sf-area');
    const h = make('div', 'sf-ch');
    if (c.head) {
      h.append(...this.rowParts(c.head, { head: true }));
      this.rowData(h, c.head);
    } else if (c.loose) {
      // "Not in a project" has a colour too (Part 3): its dot picks it.
      const dot = make('button', 'sf-cdot sf-cpick');
      dot.type = 'button';
      dot.dataset.sf = 'loosecolour';
      dot.title = 'The colour of tasks in no project';
      dot.setAttribute('aria-label', 'Colour of tasks not in a project');
      h.append(dot, make('span', 'sf-zn plain', c.title));
    } else h.append(make('span', 'sf-zn plain', c.title));
    const ol = make('ul', 'sf-ol');
    for (const k of c.kids) { const li = this.li(k); if (li) ol.append(li); }
    col.append(h, ol);
    if (c.add) {
      const b = make('button', 'sf-add', c.add.what === 'project' ? '+ New project' : '+ New step');
      b.type = 'button';
      b.dataset.sf = c.add.what === 'project' ? 'newproject' : 'newstep';
      b.dataset.sid = c.add.to;
      col.append(b);
    }
    if (!c.kids.length && !c.add) col.append(make('p', 'sf-empty', 'Nothing here yet.'));
    return col;
  }

  hidden(n) {
    if (!showTheirs() && this.theirs(n)) return true;
    if (!hideOnDay() || n.kind !== 'line' || !n.step || n.kids.length) return false;
    const t = this.task(n);
    return !!(t?.day || spanOf(t));
  }

  li(n) {
    if (this.hidden(n)) return null;
    const li = make('li', `sf-li${n.kind === 'line' && !n.step ? ' head' : ''}${n.kind !== 'line' ? ` sf-${n.kind}` : ''}`);
    const row = make('div', 'sf-row');
    this.rowData(row, n);
    row.append(...this.rowParts(n));
    li.append(row);
    const open = this.isOpen(n);
    if (n.kids.length && open) {
      const ol = make('ul', 'sf-ol');
      for (const k of n.kids) { const x = this.li(k); if (x) ol.append(x); }
      li.append(ol);
    }
    if (n.kind === 'line' && n.step && this.task(n)?.day) li.classList.add('on-day');
    return li;
  }

  isOpen(n) {
    const m = foldMap();
    if (n.id in m) return m[n.id];
    return n.kind === 'line';
  }

  rowData(el, n) {
    el.dataset.sid = n.id;
    el.dataset.kind = n.kind;
    if (n.kind === 'line' && n.step) el.classList.add('sf-step');
    if (n.kind === 'line' && isDone(n.row)) el.classList.add('done');
    if (this.theirs(n)) el.classList.add('theirs');
    // Every row can be moved: a step onto a day, any row among its own kind.
    if (n.kind !== 'loose' && !n.virtual && !this.theirs(n)) {
      el.dataset.task = n.id;
      el.dataset.move = '1';
      if (hover.matches) el.draggable = true;
    }
    const c = this.colourOf(n);
    if (c) el.style.setProperty('--ac', c);
  }

  rowParts(n, { head = false } = {}) {
    const parts = [];
    if (n.kind === 'area' && head) parts.push(make('span', 'sf-cdot'));
    if (n.kind === 'line' && n.step) {
      const ring = make('button', 'sf-ring');
      ring.type = 'button';
      ring.dataset.sf = 'tick';
      ring.setAttribute('aria-label', this.theirs(n) ? `${ownerOf(this.task(n))}’s step: they tick it on the HQ board` : 'Done');
      if (this.theirs(n)) ring.disabled = true;
      parts.push(ring);
    } else if (n.kind === 'line') parts.push(make('span', 'sf-nob'));
    const tx = make('span', head ? 'sf-zn' : 'sf-tx', textOf(n.row) || '');
    const editable = !n.virtual && !this.theirs(n) && (n.kind !== 'line' || plainLine(n.row));
    // Words are typed in once clicked (until then a press and a slide drags the row).
    if (editable) tx.dataset.ed = n.id;
    tx.dataset.ph = n.kind === 'area' ? 'Area name' : n.kind === 'world' ? 'Project name' : n.step ? 'A step' : 'A heading';
    parts.push(tx);
    const meta = make('span', 'sf-meta');
    if (n.crumb) meta.append(make('span', 'sf-crumb', n.crumb));
    // A step marked for someone else (Elle) says whose; it's still his to change.
    if (n.kind === 'line' && ownerOf(this.task(n))) { const o = make('span', 'sf-owner', ownerOf(this.task(n))); o.title = this.theirs(n) ? 'Theirs, on the Acro HQ board' : `Marked for ${ownerOf(this.task(n))}`; meta.append(o); }
    if (n.kind !== 'line' || n.kids.length) {
      const c = this.counts(n);
      if (c.open) { const s = make('span', 'sf-n', String(c.open)); if (c.on) s.append(document.createTextNode(' · '), make('b', '', `${c.on} on a day`)); meta.append(s); }
    }
    if (n.kind === 'line' && n.step) {
      const t = this.task(n);
      if (t?.day) {
        const late = t.day < this.plan.today;
        const p = make('button', `sf-pill${late ? ' late' : ''}`, dayPill(t.day));
        p.type = 'button';
        p.dataset.sf = 'when';
        p.dataset.day = t.day;
        p.title = `On ${dateOf(t.day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}${late ? ` (${ago(t.day, this.plan.today)})` : ''}: move it, take it off, or delete it`;
        meta.append(p);
      } else if (spanOf(t)) {
        const p = make('button', 'sf-pill loose', looseWord(t, this.plan.today));
        p.type = 'button';
        p.dataset.sf = 'when';
        p.title = 'Move it to a day, take it off, or delete it';
        meta.append(p);
      }
    }
    parts.push(meta);
    if ((n.kind === 'line' && n.kids.length) || n.kind === 'world' || (n.kind === 'area' && !head)) {
      const z = make('button', 'sf-zoom', '›');
      z.type = 'button';
      z.dataset.sf = 'zoom';
      z.dataset.sid = n.id;
      z.setAttribute('aria-label', `Zoom into ${textOf(n.row) || 'it'}`);
      z.title = 'Zoom in (or double-click)';
      parts.push(z);
    } else if (head && n.kind === 'area') {
      const z = make('button', 'sf-zoom', '›');
      z.type = 'button';
      z.dataset.sf = 'zoom';
      z.dataset.sid = n.id;
      z.setAttribute('aria-label', `Zoom into ${n.title || 'this area'}`);
      parts.push(z);
    }
    if (!head && n.kids.length) {
      const open = this.isOpen(n);
      const f = make('button', 'sf-fold', open ? '▾' : '▸');
      f.type = 'button';
      f.dataset.sf = 'fold';
      f.setAttribute('aria-expanded', String(open));
      f.setAttribute('aria-label', open ? 'Fold' : 'Unfold');
      parts.push(f);
    }
    return parts;
  }

  // ---------- events ----------

  // Once: Esc (out of text) and Alt + Left zoom the shelf out when it was the
  // last thing pressed; a press anywhere else gives the keys back.
  install() {
    this.installed = true;
    document.addEventListener('pointerdown', (e) => { this.active = !!e.target.closest?.('.sf'); }, true);
    document.addEventListener('keydown', (e) => {
      if (!this.el?.isConnected || !this.active) return;
      const typing = document.activeElement?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      const out = (e.key === 'Escape' && !typing && !e.altKey && !e.ctrlKey) || (e.altKey && !e.shiftKey && !e.ctrlKey && e.key === 'ArrowLeft');
      if (!out || this.zoom === ROOT || document.querySelector('.pop-menu, .ask-backdrop')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.zoomOut();
    }, true);
  }

  wire(box) {
    box.addEventListener('click', (e) => this.click(e));
    box.addEventListener('dblclick', (e) => {
      const r = e.target.closest('.sf-row[data-sid], .sf-ch[data-sid]');
      if (!r || e.target.closest('button')) return;
      const n = this.node(r.dataset.sid);
      if (!n || !(n.kids.length || n.kind === 'world' || n.kind === 'area')) return;
      e.preventDefault();
      e.stopPropagation();
      this.zoomTo(n.id);
    });
    box.addEventListener('contextmenu', (e) => {
      const r = e.target.closest('.sf-row[data-sid], .sf-ch[data-sid]');
      if (!r) return;
      e.preventDefault();
      e.stopPropagation();
      this.menu(r.dataset.sid, r, { left: e.clientX, top: e.clientY });
    });
    box.addEventListener('keydown', (e) => this.key(e));
    // The step under the mouse, so Delete can take it without a click first.
    box.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') this.under = e.target.closest?.('.sf-li > .sf-row[data-sid]') || null; });
    box.addEventListener('input', (e) => {
      const ed = e.target.closest?.('[data-ed]');
      if (ed) this.typed(ed);
    });
    box.addEventListener('focusin', (e) => {
      const ed = e.target.closest?.('[data-ed]');
      if (!ed) return;
      this.plan.renaming = true;
      // While its words are being typed in, a row isn't dragged (a press picks words).
      const row = ed.closest('[draggable]');
      if (row) row.draggable = false;
    });
    box.addEventListener('focusout', (e) => {
      const ed = e.target.closest?.('[data-ed]');
      if (!ed) return;
      const row = ed.closest('[data-move]');
      if (row && hover.matches) row.draggable = true;
      this.save(ed);
      this.plan.renaming = false;
      // A press elsewhere in the shelf comes next: draw once it has landed.
      setTimeout(() => { if (!this.el?.contains(document.activeElement) || !document.activeElement?.isContentEditable) this.plan.caughtUp(); }, 0);
    });
  }

  async click(e) {
    // Ctrl + click on a name (Part 4): to the real place (the area in the
    // Library, the project's home, the line on its Steps page).
    if ((e.ctrlKey || e.metaKey) && e.target.closest('.sf-tx, .sf-zn')) {
      const n = this.node(e.target.closest('[data-sid]')?.dataset.sid);
      if (n && !n.virtual && n.kind !== 'loose') { e.preventDefault(); this.calm(); return this.plan.openShelf(n); }
    }
    const b = e.target.closest('[data-sf]');
    if (!b) return;
    const a = b.dataset.sf;
    const id = b.dataset.sid || b.closest('[data-sid]')?.dataset.sid;
    if (a === 'zoom') return this.zoomTo(b.dataset.sid);
    if (a === 'fold') { const n = this.node(id); setFold(id, !this.isOpen(n)); this.calm(); return this.plan.redraw(); }
    if (a === 'jump') { e.stopPropagation(); return this.plan.jumpTo(b.dataset.day, id); }
    if (a === 'when') { e.stopPropagation(); this.calm(); return this.whenMenu(id, b); }
    if (a === 'late') { e.stopPropagation(); this.calm(); return this.lateMenu(b); }
    if (a === 'tick') { const i = this.item(id); if (i) return this.plan.tick(i, !isDone(i.row)); return; }
    if (a === 'newarea') return this.addArea();
    if (a === 'loosecolour') return popMenu(b, [{ note: 'Tasks not in a project' }, { el: swatches(this.plan.looseColour, (c) => this.setLooseColour(c), { none: true }) }]);
    if (a === 'newproject') return this.addProject(id);
    if (a === 'newstep') return this.addStep(id);
  }

  // An area's colour, and the one for tasks in no project (Part 3), with Undo.
  async setColour(n, c) {
    const was = n.row?.fields?.color || '';
    const row = await setAreaColor(n.id, c);
    if (!row) return;
    await this.plan.wrote(row);
    this.plan.hooks.toast?.(`${n.title || 'The area'}: its colour changed`, { label: 'Undo', run: async () => this.plan.wrote(await setAreaColor(n.id, was)) });
  }
  async setLooseColour(c) {
    const was = this.plan.looseColour || '';
    await this.plan.wrote(await savePlanSettings({ looseColour: c }));
    this.plan.hooks.toast?.(c ? 'Tasks not in a project: new colour' : 'Tasks not in a project: no colour', { label: 'Undo', run: async () => this.plan.wrote(await savePlanSettings({ looseColour: was })) });
  }

  // Out of any words first, so the shelf can be drawn again at once.
  calm() {
    const a = document.activeElement;
    if (a?.isContentEditable && this.el?.contains(a)) a.blur();
    this.plan.renaming = false;
  }

  zoomTo(id) {
    const n = this.node(id);
    if (!n) return;
    this.calm();
    this.zoom = n.id;
    setZoom(n.id);
    this.plan.redraw();
    this.el?.querySelector('.sf-cols')?.scrollTo?.({ left: 0 });
  }
  zoomOut() {
    const n = this.node(this.zoom);
    this.zoomTo(n?.parent?.id || ROOT);
  }

  // ---------- typing ----------

  typed(ed) {
    clearTimeout(this.timers.get(ed.dataset.ed));
    this.timers.set(ed.dataset.ed, setTimeout(() => this.save(ed), 500));
  }

  async save(ed) {
    const id = ed.dataset.ed;
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const n = this.node(id);
    if (!n?.row) return null;
    const text = ed.textContent.replace(/\s+/g, ' ').trim();
    if (text === textOf(n.row)) return null;
    const row = await getEntry(id);
    if (!row || row.deleted) return null;
    let next;
    if (row.kind === 'line') {
      if (!plainLine(row)) return null;
      next = { ...row, text, content: text ? [{ type: 'text', text }] : null, tags: tagsIn(text), updated_at: Date.now() };
    } else next = { ...row, title: text, updated_at: Date.now() };
    await putEntries([next]);
    n.row = next;
    n.title = text;
    await this.plan.hooks.changed?.([next]);
    return next;
  }

  // Puts the caret in a line's words (at its end, or its start).
  focus(id, at = 'end') {
    const ed = this.el?.querySelector(`[data-ed="${CSS.escape(id)}"]`);
    if (!ed) return;
    if (ed.contentEditable !== 'true') { ed.contentEditable = 'true'; ed.spellcheck = false; }
    ed.focus({ preventScroll: false });
    const r = document.createRange();
    r.selectNodeContents(ed);
    r.collapse(at === 'start');
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
    ed.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  caretAt(ed) {
    const s = getSelection();
    if (!s.rangeCount || !ed.contains(s.anchorNode)) return { start: false, end: false };
    const r = s.getRangeAt(0);
    const pre = document.createRange();
    pre.selectNodeContents(ed);
    pre.setEnd(r.startContainer, r.startOffset);
    const before = pre.toString().length;
    return { start: before === 0 && r.collapsed, end: before >= ed.textContent.length };
  }

  async key(e) {
    const ed = e.target.closest?.('[data-ed]');
    const r = e.target.closest?.('[data-sid]');
    const n = r && this.node(r.dataset.sid);
    if (!n) return;
    const k = e.key;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    // Onto a day of the week shown (Alt + 1 to 7), or off it (Alt + 0).
    if (e.altKey && !e.ctrlKey && !e.shiftKey && /^Digit[0-7]$/.test(e.code) && n.kind === 'line') {
      done();
      if (ed) await this.save(ed);
      const d = Number(e.code.slice(5));
      return this.plan.dayKey(n.id, d);
    }
    if (!ed) {
      // Delete on a focused step (its pill, its ring): to the Trash, with Undo.
      if (k === 'Delete' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        if (this.delHovered()) return done();
        if (n.kind === 'line' && !this.theirs(n)) { done(); return this.remove(n); }
      }
      return;
    }
    if (k === 'Escape') { done(); ed.blur(); return; }
    if (k === 'Enter' && e.ctrlKey && e.shiftKey) { done(); await this.save(ed); return this.toggleStep(n); }
    if (k === 'Enter' && !e.ctrlKey && !e.altKey) {
      done();
      await this.save(ed);
      if (n.kind === 'line') return this.newBelow(n);
      if (n.kind === 'world') return this.addProject(n.parent?.id, n);
      if (n.kind === 'area') { ed.blur(); return; }
      return;
    }
    if (k === 'Tab' && n.kind === 'line' && !e.ctrlKey && !e.altKey) { done(); await this.save(ed); return e.shiftKey ? this.outdent(n) : this.indent(n); }
    if (k === 'Backspace' && e.ctrlKey && e.shiftKey) { done(); await this.save(ed); return this.remove(n); }
    if (k === 'Backspace' && !e.ctrlKey && !e.altKey && n.kind === 'line' && !ed.textContent.length && !n.kids.length) {
      done();
      const prev = this.prevVisible(n);
      await this.removeQuiet(n);
      if (prev) this.focusNext = { id: prev, at: 'end' };
      return;
    }
    if (e.altKey && e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) { done(); await this.save(ed); return this.step(n, k === 'ArrowUp' ? -1 : 1); }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && !e.altKey && !e.ctrlKey && !e.shiftKey) {
      const c = this.caretAt(ed);
      if ((k === 'ArrowUp' && c.start) || (k === 'ArrowDown' && c.end)) {
        const all = [...this.el.querySelectorAll('[data-ed]')];
        const at = all.indexOf(ed);
        const to = all[at + (k === 'ArrowUp' ? -1 : 1)];
        if (to) { done(); this.focus(to.dataset.ed, k === 'ArrowUp' ? 'end' : 'start'); }
      }
    }
  }

  prevVisible(n) {
    const all = [...this.el.querySelectorAll('[data-ed]')].map((x) => x.dataset.ed);
    const i = all.indexOf(n.id);
    return i > 0 ? all[i - 1] : null;
  }

  // ---------- writing the outline ----------

  // The page or line a node's lines live under (a project's lines are on its Steps page).
  parentRowId(n) { return n.kind === 'world' ? stepsPage(n.id) : n.id; }
  async ensurePage(world) {
    const id = stepsPage(world.id);
    const page = await getEntry(id);
    if (page && !page.deleted && !isTrashed(page)) return [];
    if (page && isTrashed(page)) return [{ ...page, fields: { ...page.fields, trashed: null }, updated_at: Date.now() }];
    const after = Math.max(0, ...(await children(world.id)).filter((r) => r.kind === 'page').map((r) => r.sort || 0)) + GAP;
    return [entry('page', { id, title: 'Steps', parent_id: world.id, sort: after })];
  }
  // A sort between two lines under the same parent (renumbering if there's no room).
  async sortBetween(parentId, beforeId) {
    const kids = (await children(parentId)).filter((r) => r.kind === 'line').sort(bySort);
    const i = beforeId ? kids.findIndex((r) => r.id === beforeId) : kids.length - 1;
    const a = kids[i]?.sort ?? 0;
    const b = kids[i + 1]?.sort;
    if (b == null) return { sort: a + GAP, rows: [] };
    if (b - a > 1) return { sort: (a + b) / 2, rows: [] };
    // No room: spread them out again.
    const rows = kids.map((r, n) => ({ ...r, sort: (n + 1) * GAP * 2, updated_at: Date.now() }));
    return { sort: (i + 1) * GAP * 2 + GAP, rows };
  }
  blankLine(parentId, sort, step = true) {
    return entry('line', { id: newId('li'), parent_id: parentId, sort, text: '', content: null, tags: [], links: [], fields: step ? { done: false, box: true, task: { v: 1, day: null, est: null, done_at: null, actual: null, log: [], run: null, order: 0, span: null } } : { done: false } });
  }

  async newBelow(n) {
    if (n.parent?.kind === 'loose') return this.addStep(LOOSE);
    const parentId = n.row.parent_id;
    const { sort, rows } = await this.sortBetween(parentId, n.id);
    const line = this.blankLine(parentId, sort, true);
    await putEntries([...rows, line]);
    this.focusNext = { id: line.id, at: 'start' };
    this.plan.renaming = false;
    await this.plan.wrote([...rows, line]);
  }

  async addStep(toId) {
    if (toId === LOOSE) {
      const rows = await addTask({ text: '' });
      const line = rows.find((r) => r.kind === 'line');
      this.focusNext = { id: line.id, at: 'start' };
      this.plan.renaming = false;
      return this.plan.wrote(rows);
    }
    const n = this.node(toId);
    if (!n) return;
    const pre = n.kind === 'world' ? await this.ensurePage(n.row) : [];
    const parentId = this.parentRowId(n);
    const { sort, rows } = await this.sortBetween(parentId, null);
    const line = this.blankLine(parentId, sort, true);
    await putEntries([...pre, ...rows, line]);
    if (n.kind === 'line') setFold(n.id, true);
    this.focusNext = { id: line.id, at: 'start' };
    this.plan.renaming = false;
    await this.plan.wrote([...pre, ...rows, line]);
  }

  async addProject(areaId, after = null) {
    const a = this.node(areaId);
    if (!a || a.kind !== 'area' || a.virtual) return;
    const w = await newShaped('life', '', a.id);
    const page = await this.ensurePage(w);
    const rows = [...page];
    // Just after the one Enter was pressed in, or at the end of the area.
    const sibs = a.kids.filter((k) => k.kind === 'world');
    const at = after ? sibs.indexOf(after) : sibs.length - 1;
    const sorts = sibs.map((k) => k.row.sort || 0);
    const lo = sorts[at] ?? 0;
    const hi = sorts[at + 1];
    rows.push({ ...(await getEntry(w.id)), sort: hi == null ? lo + GAP : (lo + hi) / 2, updated_at: Date.now() });
    await putEntries(rows);
    setFold(a.id, true);
    this.focusNext = { id: w.id, at: 'start' };
    this.plan.renaming = false;
    await this.plan.wrote(rows);
  }

  async addArea() {
    const a = await newArea('');
    this.focusNext = { id: a.id, at: 'start' };
    await this.plan.wrote([a]);
  }

  async toggleStep(n, { focus = true } = {}) {
    if (n.kind !== 'line' || n.parent?.kind === 'loose' || this.theirs(n)) return;
    const row = await getEntry(n.id);
    if (!row) return;
    const was = structuredClone(row);
    const fields = { ...row.fields };
    if (isStep(row)) { delete fields.task; delete fields.box; } else { fields.box = true; fields.task = { v: 1, day: null, est: null, done_at: null, actual: null, log: [], run: null, order: 0, span: null }; }
    const next = { ...row, fields, updated_at: Date.now() };
    await putEntries([next]);
    if (focus) this.focusNext = { id: n.id, at: 'end' };
    this.plan.renaming = false;
    this.undoable(isStep(next) ? 'Now a step' : 'Now a heading', [was]);
    await this.plan.wrote([next]);
  }

  // Under the line above it (at its end), or back out to its parent's level.
  async indent(n) {
    const sibs = n.parent?.kids || [];
    const i = sibs.indexOf(n);
    const above = sibs[i - 1];
    if (!above || above.kind !== 'line' || n.parent?.kind === 'loose') return;
    const row = await getEntry(n.id);
    const was = structuredClone(row);
    const { sort, rows } = await this.sortBetween(above.id, null);
    const next = { ...row, parent_id: above.id, sort, updated_at: Date.now() };
    await putEntries([...rows, next]);
    setFold(above.id, true);
    this.focusNext = { id: n.id, at: 'end' };
    this.plan.renaming = false;
    this.pushUndo([was, ...rows.map((r) => ({ ...r }))]);
    await this.plan.wrote([...rows, next]);
  }
  async outdent(n) {
    const p = n.parent;
    if (!p || p.kind !== 'line') return;
    const row = await getEntry(n.id);
    const was = structuredClone(row);
    const { sort, rows } = await this.sortBetween(p.row.parent_id, p.id);
    const next = { ...row, parent_id: p.row.parent_id, sort, updated_at: Date.now() };
    await putEntries([...rows, next]);
    this.focusNext = { id: n.id, at: 'end' };
    this.plan.renaming = false;
    this.pushUndo([was]);
    await this.plan.wrote([...rows, next]);
  }

  // Up or down among the lines (projects, areas) beside it.
  async step(n, dir) {
    const sibs = (n.parent?.kids || []).filter((k) => k.kind === n.kind);
    const i = sibs.indexOf(n);
    const other = sibs[i + dir];
    if (!other || n.parent?.kind === 'loose') return;
    const a = await getEntry(n.id);
    const b = await getEntry(other.id);
    let [sa, sb] = [a.sort || 0, b.sort || 0];
    if (sa === sb) { sa = i; sb = i + dir; }
    const rows = [{ ...a, sort: sb, updated_at: Date.now() }, { ...b, sort: sa, updated_at: Date.now() }];
    await putEntries(rows);
    this.focusNext = { id: n.id, at: 'end' };
    this.plan.renaming = false;
    this.pushUndo([structuredClone(a), structuredClone(b)]);
    await this.plan.wrote(rows);
  }

  // Dragged onto another row in the shelf: just before or after it (a line
  // among lines, a project among projects, an area among areas).
  async moveOnto(id, targetId, before) {
    const n = this.node(id);
    const t = this.node(targetId);
    if (!n || !t || n === t || n.kind !== t.kind || n.kind === 'loose' || t.parent?.kind === 'loose' || n.parent?.kind === 'loose') return this.plan.redraw();
    for (let x = t; x; x = x.parent) if (x === n) return this.plan.redraw();
    const row = await getEntry(n.id);
    const was = structuredClone(row);
    const sibs = t.parent.kids.filter((k) => k.kind === t.kind && k !== n);
    const at = sibs.indexOf(t) + (before ? 0 : 1);
    const lo = sibs[at - 1]?.row.sort;
    const hi = sibs[at]?.row.sort;
    const sort = lo == null && hi == null ? GAP : lo == null ? hi - GAP : hi == null ? lo + GAP : (lo + hi) / 2;
    let next = { ...row, sort, updated_at: Date.now() };
    if (n.kind === 'line') next.parent_id = t.row.parent_id;
    else if (n.kind === 'world') next.area_id = t.row.area_id;
    else if (n.kind === 'area') next.parent_id = t.row.parent_id || null;
    await putEntries([next]);
    this.undoable(`Moved “${textOf(row) || 'Untitled'}”`, [was]);
    await this.plan.wrote([next]);
  }

  // ---------- deleting ----------

  async removeQuiet(n) {
    const row = await getEntry(n.id);
    if (!row) return;
    await trash(row);
    this.plan.renaming = false;
    this.pushUndo(null, async () => { await restore(n.id); await this.plan.wrote([await getEntry(n.id)]); });
    await this.plan.wrote([await getEntry(n.id)]);
  }

  async remove(n) {
    if (this.theirs(n)) { this.plan.hooks.toast?.(`That’s ${ownerOf(this.task(n))}’s step: it stays on the HQ board for them`); return; }
    if (n.kind === 'line' && n.step && this.item(n.id)) {
      // From its words (Ctrl + Shift + Backspace) the caret goes up a line; from the mouse or a menu it stays out of text.
      const typingIn = !!document.activeElement?.closest?.(`[data-sid="${CSS.escape(n.id)}"]`)?.isContentEditable || document.activeElement?.dataset?.ed === n.id;
      const prev = typingIn ? this.prevVisible(n) : null;
      this.plan.renaming = false;
      const ok = await this.plan.remove([this.item(n.id)]);
      if (ok && prev) this.focus(prev, 'end');
      return;
    }
    if (n.kind === 'area' && n.kids.length) {
      const ok = await ask({ title: `Delete the area “${n.title || 'Untitled'}”?`, body: `It holds ${n.kids.length === 1 ? 'a project' : `${n.kids.length} projects`}. They go to the Trash with it, and Undo brings them back.`, ok: 'Delete', danger: true });
      if (!ok) return;
    }
    const row = n.kind === 'area' || n.kind === 'world' || n.kind === 'line' ? await getEntry(n.id) : null;
    if (!row) return;
    this.plan.renaming = false;
    await trash(row);
    const words = textOf(row) || 'Untitled';
    const back = async () => { await restore(n.id); await this.plan.wrote([await getEntry(n.id)]); this.plan.hooks.toast?.('It’s back'); };
    this.plan.lastUndo = back;
    this.plan.hooks.toast?.(`Deleted “${words}”${n.kids.length ? ' and what’s under it' : ''}`, { label: 'Undo', run: back });
    await this.plan.wrote([await getEntry(n.id)]);
  }

  // ---------- undo ----------

  // rows: copies to put back as they were (or run: a way back of its own).
  pushUndo(rows, run = null) { this.plan.lastUndo = run || this.wayBack(rows); }
  wayBack(rows) {
    return async () => {
      const now = Date.now();
      const back = rows.filter(Boolean).map((r) => ({ ...r, updated_at: now }));
      await putEntries(back);
      await this.plan.wrote(back);
    };
  }
  undoable(text, rows) {
    const run = this.wayBack(rows);
    this.plan.hooks.toast?.(text, { label: 'Undo', run: async () => { await run(); this.plan.hooks.toast?.('Put back as it was'); } });
  }

  // ---------- days that passed ----------

  // Delete with nothing picked on the week: the step under the mouse here.
  delHovered() {
    const r = this.under;
    if (!r?.isConnected || !r.matches(':hover')) return false;
    const n = this.node(r.dataset.sid);
    if (!n || n.kind !== 'line' || this.theirs(n)) return false;
    this.remove(n);
    return true;
  }

  // Open steps of Nate's in what the shelf shows now.
  theirsCount() {
    let n = 0;
    const walk = (list) => { for (const k of list) { if (k.kind === 'line' && !isDone(k.row) && this.theirs(k)) n += 1; else walk(k.kids); } };
    const z = this.node(this.zoom) || this.root;
    if (z) walk(z.kids);
    return n;
  }

  // Open steps (in what the shelf shows now) on a day before today.
  lateSteps() {
    const out = [];
    const today = this.plan.today;
    const walk = (list) => {
      for (const k of list) {
        if (k.kind === 'line' && k.step && !isDone(k.row) && !this.theirs(k)) { const d = this.task(k)?.day; if (d && d < today) out.push(k); }
        walk(k.kids);
      }
    };
    const z = this.node(this.zoom) || this.root;
    if (z) walk(z.kids);
    return out;
  }

  // Moves steps to a day (null: off their day), as one change with Undo.
  async moveSteps(ids, day) {
    if (!day) return this.plan.applyWhen(ids, null, '');
    const word = day === this.plan.today ? 'today' : day === addDays(this.plan.today, 1) ? 'tomorrow' : longDay(day);
    return this.plan.applyWhen(ids, { day }, word);
  }

  // A tap on a day pill (or a "This week" one).
  whenMenu(id, anchor) {
    const n = this.node(id);
    if (!n || n.kind !== 'line') return;
    if (this.theirs(n)) { this.plan.hooks.toast?.(`That’s ${ownerOf(this.task(n))}’s step: it stays as they have it`); return; }
    const t = this.task(n);
    const today = this.plan.today;
    const tomorrow = addDays(today, 1);
    const items = [];
    if (t?.day) items.push({ note: `On ${longDay(t.day)}${t.day < today ? ` · ${ago(t.day, today)}` : ''}`, plain: true }, { label: 'Show it', run: () => this.plan.jumpTo(t.day, id) }, 'sep');
    else items.push({ note: looseWord(t, today), plain: true });
    items.push({ label: 'Today', off: t?.day === today, run: () => this.moveSteps([id], today) });
    items.push({ label: 'Tomorrow', off: t?.day === tomorrow, run: () => this.moveSteps([id], tomorrow) });
    const week = weekOf(this.plan.tab === 'week' && this.plan.week ? this.plan.week : today).filter((d) => d >= today);
    if (week.length) items.push({ label: 'A day this week', sub: week.map((d) => ({ label: `${longDay(d)}${d === today ? ' · Today' : ''}`, current: d === t?.day, run: () => this.moveSteps([id], d) })) });
    items.push({ label: 'Another time…', run: () => this.plan.pickWhenFor([id], { anchor }) });
    items.push('sep', { label: 'Take it off its day', keys: 'Alt + 0', run: () => this.moveSteps([id], null) });
    items.push({ label: 'Delete', danger: true, keys: 'Delete', run: () => this.remove(n) });
    popMenu(anchor, items);
  }

  // "N from past days": all of them at once.
  lateMenu(anchor) {
    const late = this.lateSteps();
    if (!late.length) return;
    const ids = late.map((k) => k.id);
    const many = late.length === 1 ? 'it' : `all ${late.length}`;
    popMenu(anchor, [
      { note: `${late.length === 1 ? 'One step' : `${late.length} steps`} on days that have passed, not done`, plain: true },
      { label: `Move ${many} to today`, run: () => this.moveSteps(ids, this.plan.today) },
      { label: `Take ${many} off their days`, run: () => this.moveSteps(ids, null) },
      { label: 'One by one…', sub: late.slice(0, 40).map((k) => ({ label: `${dayPill(this.task(k).day)} · ${(textOf(k.row) || 'Untitled').slice(0, 48)}`, run: () => { const el = this.el?.querySelector(`[data-sid="${CSS.escape(k.id)}"] .sf-pill`); if (el) { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); this.whenMenu(k.id, el); } else this.whenMenu(k.id, anchor); } })) },
      'sep',
      { label: `Delete ${many}`, danger: true, run: async () => {
        if (late.length > 1 && !(await ask({ title: `Delete ${late.length} steps?`, body: 'They go to the Trash. Undo brings them all back.', ok: 'Delete', danger: true }))) return;
        const list = ids.map((x) => this.item(x)).filter(Boolean);
        if (list.length) return this.plan.remove(list);
        for (const k of late) await this.remove(k);
      } },
    ]);
  }

  // ---------- the menu ----------

  menu(id, anchor, at) {
    const n = this.node(id);
    if (!n) return;
    const items = [];
    const open = () => this.plan.openShelf(n);
    const rename = () => this.focus(n.id, 'end');
    if (n.kind === 'line') {
      const theirs = this.theirs(n);
      if (n.step && !theirs) items.push({ label: 'Put on a day…', run: () => this.plan.dayMenu(n.id, anchor, at) });
      if (n.parent?.kind !== 'loose' && !theirs) {
        items.push({ label: 'New step below', run: () => this.newBelow(n) }, { label: 'New step inside', run: () => this.addStep(n.id) });
        items.push({ label: n.step ? 'Make it a heading' : 'Make it a step', keys: 'Ctrl + Shift + Enter', run: () => this.toggleStep(n, { focus: false }) });
        const sibs = n.parent?.kids || [];
        const i = sibs.indexOf(n);
        items.push('sep', { label: 'Indent', keys: 'Tab', off: !(sibs[i - 1]?.kind === 'line'), run: () => this.indent(n) }, { label: 'Outdent', keys: 'Shift + Tab', off: n.parent?.kind !== 'line', run: () => this.outdent(n) });
        items.push({ label: 'Move up', keys: 'Alt + Shift + Up', off: i <= 0, run: () => this.step(n, -1) }, { label: 'Move down', keys: 'Alt + Shift + Down', off: i >= sibs.length - 1, run: () => this.step(n, 1) });
      }
      if (!theirs && n.step) items.push('sep', { label: n.parent?.kind === 'loose' ? 'Move to a project…' : 'Move to another project…', run: () => this.plan.projectMenu([n.id], anchor, at) });
      items.push('sep', { label: 'Open', keys: 'Ctrl + click', run: open });
      if (!theirs && plainLine(n.row)) items.push({ label: 'Rename', run: rename });
      if (!theirs && ownerOf(this.task(n))) items.push({ label: 'Make it mine', run: async () => { const was = structuredClone(await getEntry(n.id)); await this.plan.wrote(await setTask(n.id, { owner: null })); this.undoable('Yours now', [was]); } });
      if (!theirs) items.push({ label: 'Delete', danger: true, keys: 'Ctrl + Shift + Backspace', run: () => this.remove(n) });
    } else if (n.kind === 'world') {
      items.push({ label: 'New step in it', run: () => this.addStep(n.id) }, { label: 'New project below', run: () => this.addProject(n.parent?.id, n) });
      const sibs = (n.parent?.kids || []).filter((k) => k.kind === 'world');
      const i = sibs.indexOf(n);
      items.push({ label: 'Move up', off: i <= 0, run: () => this.step(n, -1) }, { label: 'Move down', off: i >= sibs.length - 1, run: () => this.step(n, 1) });
      items.push('sep', { label: 'Open', keys: 'Ctrl + click', run: open }, { label: 'Rename', run: rename }, { label: 'Delete', danger: true, run: () => this.remove(n) });
    } else if (n.kind === 'area' && !n.virtual) {
      items.push({ label: 'New project in it', run: () => this.addProject(n.id) });
      const sibs = (n.parent?.kids || []).filter((k) => k.kind === 'area' && !k.virtual);
      const i = sibs.indexOf(n);
      items.push({ label: 'Move left', off: i <= 0, run: () => this.step(n, -1) }, { label: 'Move right', off: i >= sibs.length - 1, run: () => this.step(n, 1) });
      items.push({ label: 'Colour', sub: [{ el: swatches(n.row?.fields?.color, (c) => this.setColour(n, c)) }] });
      items.push('sep', { label: 'Open', keys: 'Ctrl + click', run: open }, { label: 'Rename', run: rename }, { label: 'Delete', danger: true, run: () => this.remove(n) });
    }
    if (!items.length) return;
    popMenu(anchor, [{ note: textOf(n.row) || n.title || 'Untitled' }, ...items], at);
  }
}

export { LOOSE, ROOT };
