// Grouped steps (Dec 2026, Michael: "everything infinitely nestable"). A
// project's Steps page (steps-<world id>) is a plain outline with one rule:
// a line with a circle is a step (a task), a line without one is a heading.
// Any line can hold lines, to any depth. Plain lines written under a step are
// its notes: they fold into a quiet "N notes" chip. A line with steps under
// it says how many are done ("2 of 12", or "all done").
//
// On the Steps page:
//   - a new line (Enter) starts as a step with no day;
//   - Ctrl + Shift + Enter switches a line between step and heading (no day);
//   - Backspace at the very start of a step's words drops its circle;
//   - a faint dashed circle on a heading (on hover) makes it a step;
//   - "[] " at the start of a line makes it a step;
//   - Ctrl + G puts the picked lines under a new heading; Ungroup undoes it.
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Fragment } from '@tiptap/pm/model';
import { newId } from './model.js';
import { taskKey } from './taskline.js';
import { bySort } from './order.js';

export const isStepsPage = (id) => typeof id === 'string' && id.startsWith('steps-');
export const worldOfSteps = (id) => (isStepsPage(id) ? id.slice(6) : null);

// ---------- what this device remembers ----------
const read = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private */ } };
// Steps whose notes are showing.
export const notesOpen = () => new Set(read('stepNotesOpen', []));
export function setNotesOpen(eid, on) {
  const s = notesOpen();
  if (on) s.add(eid); else s.delete(eid);
  write('stepNotesOpen', [...s].slice(-500));
}
// Done steps shown where they are, or out of sight (the default).
export const showDone = () => read('stepsShowDone', false) === true;
export const setShowDone = (on) => write('stepsShowDone', !!on);
// One column (the outline) or the top groups side by side (desktop).
export const stepsFace = () => (read('stepsFace', 'outline') === 'side' ? 'side' : 'outline');
export const setStepsFace = (f) => write('stepsFace', f === 'side' ? 'side' : 'outline');
// Lines opened in place under the Steps line on the project's home.
export const placeOpen = () => new Set(read('stepsPlaceOpen', []));
export function setPlaceOpen(id, on) {
  const s = placeOpen();
  if (on) s.add(id); else s.delete(id);
  write('stepsPlaceOpen', [...s].slice(-500));
}

// ---------- the outline as rows (the home's in-place view, crumbs, order) ----------

// rows: every line on the Steps page (descendants). Returns the tree:
// [{ row, step, note, kids, notes, t, d }] in outline order, where t / d count
// the steps under a line (any depth) and done ones among them.
export function stepTree(pageId, rows) {
  const by = new Map();
  for (const r of rows) {
    if (r.deleted || r.kind !== 'line') continue;
    if (!by.has(r.parent_id)) by.set(r.parent_id, []);
    by.get(r.parent_id).push(r);
  }
  const walk = (pid, parentStep) => (by.get(pid) || []).sort(bySort).map((row) => {
    const step = !!row.fields?.task?.v;
    const note = !step && parentStep;
    const kids = walk(row.id, step);
    let t = 0;
    let d = 0;
    for (const k of kids) { t += k.t + (k.step ? 1 : 0); d += k.d + (k.step && k.row.fields?.done ? 1 : 0); }
    return { row, step, note, kids, notes: kids.filter((k) => k.note).length, t, d };
  });
  return walk(pageId, false);
}
// Every step in outline order, each with the trail of lines above it.
export function stepsInOrder(tree) {
  const out = [];
  const walk = (list, trail) => {
    for (const n of list) {
      if (n.step) out.push({ ...n, trail });
      walk(n.kids, [...trail, n.row]);
    }
  };
  walk(tree, []);
  return out;
}
// "33 open · 4 groups".
export function stepCounts(tree) {
  const all = stepsInOrder(tree);
  const open = all.filter((n) => !n.row.fields?.done).length;
  const groups = tree.filter((n) => n.t > 0).length;
  return { open, done: all.length - open, all: all.length, groups };
}
export const countWord = (n) => (!n.t ? '' : n.d === n.t ? 'all done' : `${n.d} of ${n.t}`);
export const trailWord = (trail, n = 60) => {
  const s = trail.map((r) => String(r.text || 'Untitled').replace(/\s+/g, ' ').trim()).join(' › ');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

// ---------- the editor's part ----------

export const stepsKey = new PluginKey('steps');
const kidsOf = (li) => (li.lastChild?.type.name === 'bulletList' ? li.lastChild : null);

function findLine(doc, eid) {
  let hit = null;
  doc.descendants((n, pos) => {
    if (hit) return false;
    if (n.type.name === 'listItem' && n.attrs.eid === eid) { hit = { node: n, pos }; return false; }
    return true;
  });
  return hit;
}
// The line the caret's words are in.
function lineHere($pos) {
  if ($pos.parent.type.name !== 'paragraph' || $pos.depth < 2) return null;
  const li = $pos.node($pos.depth - 1);
  if (li.type.name !== 'listItem' || li.firstChild !== $pos.parent) return null;
  return { node: li, pos: $pos.before($pos.depth - 1) };
}

// The lines picked: the selection's first line and its later siblings down to
// the one the selection ends in (only lines you can see count: folded ones
// travel with the line they're under).
export function pickedEids(state) {
  const { $from, $to } = state.selection;
  let d = $from.depth;
  while (d > 0 && $from.node(d).type.name !== 'listItem') d--;
  if (!d) return [];
  const list = $from.node(d - 1);
  const first = $from.index(d - 1);
  let last = first;
  if ($to.depth >= d && $to.before(d - 1) === $from.before(d - 1)) last = $to.index(d - 1);
  const out = [];
  for (let i = first; i <= last; i++) out.push(list.child(i).attrs.eid);
  return out.filter(Boolean);
}

// Puts these lines (siblings; any others are left out) under a new heading
// at the first one's place, and the caret in the heading.
export function groupLines(editor, eids) {
  const { state } = editor;
  const hits = eids.map((e) => findLine(state.doc, e)).filter(Boolean).sort((a, b) => a.pos - b.pos);
  if (!hits.length) return null;
  const parentOf = (h) => state.doc.resolve(h.pos).before();
  const home = parentOf(hits[0]);
  const mine = hits.filter((h) => parentOf(h) === home);
  const { listItem, paragraph, bulletList } = state.schema.nodes;
  const eid = newId('li');
  const head = listItem.create({ eid, box: false }, [paragraph.create(), bulletList.create(null, Fragment.from(mine.map((h) => h.node)))]);
  const tr = state.tr;
  for (const h of [...mine].reverse()) tr.delete(h.pos, h.pos + h.node.nodeSize);
  const at = tr.mapping.map(mine[0].pos, -1);
  tr.insert(at, head);
  tr.setSelection(TextSelection.create(tr.doc, at + 2));
  tr.setMeta(stepsKey, { heading: eid });
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return eid;
}

// A heading's lines move up and take its place, and the heading goes. On a
// step, its lines move up a level (right after it) and the step stays.
export function ungroupLine(editor, eid, { keep = false } = {}) {
  const { state } = editor;
  const hit = findLine(state.doc, eid);
  const kids = hit && kidsOf(hit.node);
  if (!kids) return false;
  const tr = state.tr;
  const end = hit.pos + hit.node.nodeSize;
  const kidsAt = end - 1 - kids.nodeSize;
  if (keep) {
    tr.delete(kidsAt, kidsAt + kids.nodeSize);
    const at = tr.mapping.map(end, -1);
    tr.insert(at, kids.content);
    tr.setSelection(TextSelection.create(tr.doc, hit.pos + 1 + hit.node.firstChild.nodeSize - 1));
  } else {
    tr.replaceWith(hit.pos, end, kids.content);
    tr.setSelection(TextSelection.create(tr.doc, hit.pos + 2 + kids.firstChild.firstChild.content.size));
  }
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

// The rules, decorations and keys. Options (all read live):
//   on() → a Steps page is open; isStep(eid); mark(eid) → a line just became
//   a step in the words (it's made a task once saved); ghost(eid) → the dashed
//   circle on a heading was clicked; toHeading(eid); ungroup(eid);
//   counted({ open, done, groups }) → what the page holds, after each redraw.
export const StepsRules = Extension.create({
  name: 'stepsRules',
  priority: 320,
  addOptions() { return { on: () => false, isStep: () => false, mark: () => {}, ghost: () => {}, toHeading: () => {}, counted: () => {} }; },
  addKeyboardShortcuts() {
    const o = this.options;
    const ed = () => this.editor;
    return {
      Backspace: () => {
        if (!o.on()) return false;
        const { empty, $from } = ed().state.selection;
        const line = lineHere($from);
        if (!empty || !line || $from.parentOffset !== 0) return false;
        const eid = line.node.attrs.eid;
        // At the very start of a step: its circle goes, nothing is deleted.
        if (eid && (o.isStep(eid) || line.node.attrs.box === true)) { o.toHeading(eid); return true; }
        // An emptied heading with lines under it: they take its place.
        if (eid && !line.node.firstChild.content.size && kidsOf(line.node)) return ungroupLine(ed(), eid);
        return false;
      },
      'Mod-g': () => {
        if (!o.on()) return false;
        groupLines(ed(), pickedEids(ed().state));
        return true;
      }
    };
  },
  addProseMirrorPlugins() {
    const o = this.options;
    const build = (doc) => {
      if (!o.on()) return DecorationSet.empty;
      const open = notesOpen();
      const shown = showDone();
      const decos = [];
      let openN = 0;
      let doneN = 0;
      // Returns, for the lines in a list: steps under them (t, d) and how many
      // of the list's own lines are notes or not.
      const walk = (list, base, parentStep, parentEid) => {
        const sum = { t: 0, d: 0, notes: 0, other: 0 };
        list.forEach((li, off) => {
          const pos = base + off;
          const eid = li.attrs.eid;
          const step = !!eid && (o.isStep(eid) || li.attrs.box === true);
          const note = !step && parentStep;
          const kids = kidsOf(li);
          const sub = kids ? walk(kids, pos + li.nodeSize - 1 - kids.nodeSize + 1, step, eid) : { t: 0, d: 0, notes: 0, other: 0 };
          const done = !!li.attrs.done;
          if (step) { if (done) doneN++; else openN++; }
          const cls = [step ? 'st-step' : note ? 'st-note' : 'st-head'];
          if (note && !open.has(parentEid)) cls.push('st-shut');
          if (step && done && !shown) cls.push('st-gone');
          if (kids && sub.notes && !sub.other) cls.push('st-only-notes');
          if (step && sub.notes && open.has(eid)) cls.push('st-notes-open');
          decos.push(Decoration.node(pos, pos + li.nodeSize, { class: cls.join(' ') }));
          if (!step && !note && !li.attrs.journal) {
            decos.push(Decoration.widget(pos + 1, () => {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'st-ghost';
              b.tabIndex = -1;
              b.contentEditable = 'false';
              b.dataset.eid = eid || '';
              b.title = 'Make it a step (Ctrl + Shift + Enter)';
              b.setAttribute('aria-label', 'Make it a step');
              return b;
            }, { side: -1, key: `sg-${eid}`, ignoreSelection: true }));
          }
          const end = pos + 1 + li.firstChild.nodeSize - 1;
          const word = countWord(sub);
          if (step && sub.notes) {
            const on = open.has(eid);
            decos.push(Decoration.widget(end, () => {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = `st-notes${on ? ' on' : ''}`;
              b.tabIndex = -1;
              b.contentEditable = 'false';
              b.dataset.eid = eid || '';
              b.textContent = `${sub.notes} note${sub.notes === 1 ? '' : 's'}`;
              b.title = on ? 'Fold its notes away' : 'Show its notes (the plain lines under it)';
              b.setAttribute('aria-expanded', String(on));
              return b;
            }, { side: 2, key: `sn-${eid}-${sub.notes}-${on ? 1 : 0}`, ignoreSelection: true }));
          }
          if (word) {
            decos.push(Decoration.widget(end, () => {
              const c = document.createElement('span');
              c.className = `st-count${sub.d === sub.t ? ' all' : ''}`;
              c.contentEditable = 'false';
              c.textContent = word;
              return c;
            }, { side: 3, key: `sc-${eid}-${word}`, ignoreSelection: true }));
          }
          sum.t += sub.t + (step ? 1 : 0);
          sum.d += sub.d + (step && done ? 1 : 0);
          if (note) sum.notes++; else sum.other++;
        });
        return sum;
      };
      let groups = 0;
      doc.forEach((list, offset) => {
        if (list.type.name !== 'bulletList') return;
        walk(list, offset + 1, false, null);
        list.forEach((li) => { let has = false; li.descendants((n) => { if (has) return false; if (n.type.name === 'listItem' && n.attrs.eid && (o.isStep(n.attrs.eid) || n.attrs.box === true)) has = true; return !has; }); if (has && kidsOf(li)) groups++; });
      });
      queueMicrotask(() => o.counted({ open: openN, done: doneN, groups }));
      return DecorationSet.create(doc, decos);
    };
    const hit = (e, sel) => e.target.closest?.(sel);
    return [new Plugin({
      key: stepsKey,
      state: {
        init: (_c, state) => build(state.doc),
        apply(tr, old, _was, now) {
          if (tr.docChanged || tr.getMeta(stepsKey) || tr.getMeta(taskKey)) return build(now.doc);
          return old;
        }
      },
      props: {
        decorations(state) { return this.getState(state); },
        handleDOMEvents: {
          pointerdown(view, e) {
            const b = hit(e, '.st-ghost, .st-notes');
            if (!b) return false;
            e.preventDefault();
            if (e.button) return true;
            const eid = b.dataset.eid;
            if (b.classList.contains('st-ghost')) o.ghost(eid);
            else { setNotesOpen(eid, !notesOpen().has(eid)); view.dispatch(view.state.tr.setMeta(stepsKey, { notes: eid })); }
            return true;
          },
          mousedown(_v, e) { if (!hit(e, '.st-ghost, .st-notes')) return false; e.preventDefault(); return true; },
          click(_v, e) { if (!hit(e, '.st-ghost, .st-notes')) return false; e.preventDefault(); return true; }
        }
      },
      // A new line written here is a step (a circle at once; a task once it's
      // saved). Under a step, after its notes, it's another note.
      appendTransaction(trs, old, state) {
        if (!o.on() || !trs.some((t) => t.docChanged)) return null;
        if (trs.some((t) => t.getMeta('preventUpdate') || t.getMeta('history$'))) return null;
        const heads = new Set(trs.map((t) => t.getMeta(stepsKey)?.heading).filter(Boolean));
        const was = new Map();
        // A line with no id yet (a new page's first line) gets one when typed in: it's new too.
        let unnamed = false;
        old.doc.descendants((n) => { if (n.type.name === 'listItem') { if (n.attrs.eid) was.set(n.attrs.eid, n.attrs.box); else unnamed = true; } return true; });
        let tr = null;
        const walk = (list, base, parent) => {
          list.forEach((li, off, i) => {
            const pos = base + off;
            const eid = li.attrs.eid;
            if (eid && !heads.has(eid) && !li.attrs.journal) {
              const fresh = !was.has(eid);
              if (li.attrs.box === true && was.get(eid) !== true) o.mark(eid); // "[] ", a box, or a step split in two
              else if (fresh && li.attrs.box !== true && li.attrs.box !== false && (unnamed || !li.firstChild.content.size)) {
                const parentStep = parent && (o.isStep(parent.attrs.eid) || parent.attrs.box === true);
                const before = i > 0 ? list.child(i - 1) : null;
                const after = i < list.childCount - 1 ? list.child(i + 1) : null;
                const isStep = (n) => n && (o.isStep(n.attrs.eid) || n.attrs.box === true);
                const note = parentStep && ((before && !isStep(before)) || (!before && after && !isStep(after)));
                if (!note) {
                  tr = tr || state.tr;
                  tr.setNodeMarkup(pos, undefined, { ...li.attrs, box: true });
                  o.mark(eid);
                }
              }
            }
            const kids = kidsOf(li);
            if (kids) walk(kids, pos + li.nodeSize - 1 - kids.nodeSize + 1, li);
          });
        };
        state.doc.forEach((list, offset) => { if (list.type.name === 'bulletList') walk(list, offset + 1, null); });
        return tr;
      }
    })];
  }
});

// Redraw the circles, chips and counts (a setting changed, or a task did).
export const redrawSteps = (editor) => editor.view.dispatch(editor.state.tr.setMeta(stepsKey, { redraw: true }).setMeta('addToHistory', false));

// ---------- Not planned, by project and group (Part 2) ----------

// Shelf groups folded open on this device ("g:<project>|<group>").
export const shelfOpen = () => new Set(read('shelfGroupsOpen', []));
export function setShelfOpen(key, on) {
  const s = shelfOpen();
  if (on) s.add(key); else s.delete(key);
  write('shelfGroupsOpen', [...s].slice(-300));
}
// items (plan items) → projects first (by name), each with its loose steps and
// its groups (the top line they're under), then the ones in no project.
export function byProjectGroup(items) {
  const out = new Map();
  for (const i of items) {
    const k = i.world?.id || '';
    if (!out.has(k)) out.set(k, { key: k, title: i.world ? i.world.title || 'Untitled' : 'Not in a project', loose: [], groups: new Map() });
    const p = out.get(k);
    const g = i.world ? i.trail?.[0] || '' : '';
    if (!g) p.loose.push(i);
    else { if (!p.groups.has(g)) p.groups.set(g, []); p.groups.get(g).push(i); }
  }
  return [...out.values()]
    .sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || a.title.localeCompare(b.title))
    .map((p) => ({ ...p, groups: [...p.groups].map(([name, list]) => ({ name, key: `g:${p.key}|${name}`, items: list })) }));
}
