// A project's Steps page, around the outline (Dec 2026, grouped steps): the
// head's "Show done (N)" and Outline / Side by side, the line menu's step
// items, the phone row's ○ / H and Group, picking lines on a phone to group
// them, and the steps written elsewhere in the project, at the foot.
import { make } from '../dom.js';
import { toast } from '../menu.js';
import { moveEntry } from '../move.js';
import { getEntry } from '../db.js';
import { media } from '../device.js';
import { groupLines, ungroupLine, pickedEids, showDone, setShowDone, stepsFace, setStepsFace, redrawSteps, worldOfSteps } from '../steps.js';
import { taskOf, stepsPage, loadTasks } from '../tasks.js';
import { $ } from '../main.js';
import { notebook } from './notebookview.js';
import { plan } from './talking.js';
import { openEntry } from './routing.js';

const hover = media('mouse');
let counts = { open: 0, done: 0, groups: 0 };

function findLine(eid) {
  let hit = null;
  notebook.editor.state.doc.descendants((n, pos) => {
    if (hit) return false;
    if (n.type.name === 'listItem' && n.attrs.eid === eid) { hit = { node: n, pos }; return false; }
    return true;
  });
  return hit;
}
const isStep = (eid, node) => !!taskOf(notebook.store.cache.get(eid)) || node?.attrs.box === true;
const kidsOf = (li) => (li?.lastChild?.type.name === 'bulletList' ? li.lastChild : null);

// The line menu's step items (right-click, or hold on a phone).
export function stepItems(eid) {
  if (!notebook.steps) return [];
  const line = findLine(eid);
  if (!line) return [];
  const step = isStep(eid, line.node);
  const kids = kidsOf(line.node);
  const ed = notebook.editor;
  return [
    { label: step ? 'Make it a heading' : 'Make it a step', keys: '⌘⇧↵', run: () => (step ? notebook.makeHeading(eid) : notebook.makeStep(eid)) },
    { label: 'Group under a new heading', keys: hover.matches ? '⌘G' : '', run: () => groupLines(ed, pickedHere(eid)) },
    ...(!hover.matches ? [{ label: 'Select more lines', run: () => startPicking(eid) }] : []),
    ...(kids ? [{ label: step ? 'Ungroup (its lines move up a level)' : 'Ungroup (its lines take its place)', run: () => ungroupLine(ed, eid, { keep: step }) }] : [])
  ];
}
// The selection's lines when the menu's line is among them, else that line.
function pickedHere(eid) {
  const eids = pickedEids(notebook.editor.state);
  return eids.includes(eid) ? eids : [eid];
}

// The phone row's buttons: ○ / H switches the line, Group groups it.
export function stepsAct(act) {
  const eid = notebook.currentLine();
  if (!eid || !notebook.steps) return false;
  if (act === 'step') { const l = findLine(eid); if (isStep(eid, l?.node)) notebook.makeHeading(eid); else notebook.makeStep(eid); return true; }
  if (act === 'group') { groupLines(notebook.editor, pickedEids(notebook.editor.state)); return true; }
  return false;
}

// ---------- picking lines on a phone ----------
let picks = null;
let pickBar = null;
const pickStyle = make('style');
function paintPicks() {
  pickStyle.textContent = picks ? [...picks].map((e) => `#outline-editor li:has(> .line-gutter[data-eid="${CSS.escape(e)}"]) > p { background: color-mix(in srgb, var(--accent) 18%, transparent); border-radius: 6px; }`).join('\n') : '';
  if (!pickBar) return;
  pickBar.hidden = !picks;
  if (picks) pickBar.querySelector('.st-pick-n').textContent = `${picks.size} line${picks.size === 1 ? '' : 's'} picked: tap lines to add them`;
}
function startPicking(eid) {
  picks = new Set([eid]);
  notebook.editor.view.dom.blur();
  paintPicks();
}
function stopPicking() { picks = null; paintPicks(); }

// ---------- the head and the foot ----------
function drawHead() {
  const bar = $('#nb-steps');
  if (!bar) return;
  bar.hidden = !notebook.steps;
  if (!notebook.steps) return;
  const on = showDone();
  const done = make('button', 'st-showdone', `${on ? 'Hide' : 'Show'} done (${counts.done})`);
  done.type = 'button';
  done.setAttribute('aria-pressed', String(on));
  done.title = on ? 'Hide the steps that are done' : 'Show the steps that are done, where they are';
  done.addEventListener('click', () => { setShowDone(!showDone()); redrawSteps(notebook.editor); drawHead(); });
  const sum = make('span', 'st-sum', [`${counts.open} open`, counts.groups ? `${counts.groups} group${counts.groups === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '));
  const kids = [sum, done];
  if (hover.matches) {
    const face = stepsFace();
    const faces = make('span', 'st-faces');
    for (const [id, label] of [['outline', 'Outline'], ['side', 'Side by side']]) {
      const b = make('button', '', label);
      b.type = 'button';
      b.dataset.face = id;
      b.setAttribute('aria-pressed', String(face === id));
      b.title = id === 'side' ? 'The top groups as columns, side by side' : 'One column';
      b.addEventListener('click', () => { setStepsFace(id); applyFace(); drawHead(); });
      faces.append(b);
    }
    kids.push(faces);
  }
  bar.replaceChildren(...kids);
}
function applyFace() {
  $('.notebook')?.classList.toggle('st-side', notebook.steps && hover.matches && stepsFace() === 'side');
}

// Steps written elsewhere in the project (another page, a piece's lines):
// at the foot, under the name of the page they're on. Each row is the real
// line: tick it, open it, or bring it into the Steps outline.
let elseTurn = 0;
export async function drawElsewhere() {
  const box = $('#nb-steps-else');
  if (!box) return;
  const worldId = worldOfSteps(notebook.page?.id);
  const turn = ++elseTurn;
  if (!worldId) { box.hidden = true; box.replaceChildren(); return; }
  const all = await loadTasks(undefined, { withAway: true });
  if (turn !== elseTurn || worldOfSteps(notebook.page?.id) !== worldId) return;
  const items = all.filter((i) => i.world?.id === worldId && i.root?.id !== stepsPage(worldId) && (showDone() || !i.row.fields?.done));
  if (!items.length) { box.hidden = true; box.replaceChildren(); return; }
  const groups = new Map();
  for (const i of items) {
    const k = i.root?.id || '';
    if (!groups.has(k)) groups.set(k, { title: i.root?.title || 'Untitled', list: [] });
    groups.get(k).list.push(i);
  }
  const out = [make('div', 'st-else-head', 'Written elsewhere in this project')];
  for (const { title, list } of groups.values()) {
    const g = make('div', 'st-else-group');
    g.append(make('div', 'st-else-title', title));
    for (const i of list) {
      const row = make('div', `st-else-row${i.row.fields?.done ? ' done' : ''}`);
      row.dataset.id = i.row.id;
      const ring = make('button', 'st-else-ring');
      ring.type = 'button';
      ring.setAttribute('role', 'checkbox');
      ring.setAttribute('aria-checked', String(!!i.row.fields?.done));
      ring.setAttribute('aria-label', i.row.fields?.done ? 'Done; click to untick' : 'Tick when done');
      ring.addEventListener('click', async () => { await plan?.tick(i, !i.row.fields?.done); drawElsewhere(); });
      const words = make('button', 'st-else-words', i.row.text || 'Untitled');
      words.type = 'button';
      words.title = 'Open it where it’s written';
      words.addEventListener('click', () => openEntry(i.row.id));
      const into = make('button', 'st-else-into', 'Into Steps');
      into.type = 'button';
      into.title = 'Move this line (and what’s under it) to the end of the Steps outline';
      into.addEventListener('click', async () => {
        const ok = await moveEntry(i.row.id, stepsPage(worldId));
        if (ok) { toast('Moved into Steps'); const r = await getEntry(i.row.id); if (r) await notebook.applyRemote([r]); }
        drawElsewhere();
      });
      row.append(ring, words, into);
      g.append(row);
    }
    out.push(g);
  }
  box.hidden = false;
  box.replaceChildren(...out);
}
// Something saved or changed: look again, once things settle.
let elseTimer;
export function elsewhereSoon() { if (!notebook?.steps) return; clearTimeout(elseTimer); elseTimer = setTimeout(drawElsewhere, 400); }

// What the page holds changed (steps.js counts it after each redraw).
export function stepsCounted(n) {
  counts = n;
  drawHead();
}

// A page opened: the Steps page's head and foot, or none.
export function stepsPlaced() {
  if (notebook.steps && picks) stopPicking();
  applyFace();
  drawHead();
  drawElsewhere();
}

export function wireSteps() {
  document.head.append(pickStyle);
  pickBar = make('div', 'st-pickbar');
  pickBar.hidden = true;
  const n = make('span', 'st-pick-n');
  const group = make('button', 'st-pick-group', 'Group');
  group.type = 'button';
  group.addEventListener('click', () => { const eids = [...picks]; stopPicking(); groupLines(notebook.editor, eids); });
  const cancel = make('button', 'st-pick-cancel', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', stopPicking);
  pickBar.append(n, group, cancel);
  document.body.append(pickBar);
  // While picking, a tap on a line adds it (or takes it off again).
  const dom = notebook.editor.view.dom;
  const take = (e) => {
    if (!picks) return;
    const li = e.target.closest?.('li');
    const eid = li?.querySelector(':scope > .line-gutter')?.dataset.eid;
    e.preventDefault();
    e.stopPropagation();
    if (e.type !== 'click' || !eid) return;
    if (picks.has(eid)) picks.delete(eid); else picks.add(eid);
    if (!picks.size) stopPicking(); else paintPicks();
  };
  for (const t of ['pointerdown', 'mousedown', 'touchstart', 'click']) dom.addEventListener(t, take, { capture: true });
  document.addEventListener('inkwell:place', () => { if (picks) stopPicking(); });
}

