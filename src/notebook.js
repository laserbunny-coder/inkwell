import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { AltMark } from './alts.js';
import { LinkCatch } from './linkcatch.js';
import { OutlineDoc, LineIds, LineChecks, EntryRef, TagMarks, GatherBadge, mirrorKey, OutlineFold, OutlineKeys, OutlineItem, oneParagraphPerLine, foldKey, zoomLine, OutlineStore, loadDoc, replaceDoc } from './outline.js';
import { getEntry, getMany, linkedFrom, byTag, putEntries, isTrashed } from './db.js';
import { entry } from './model.js';
import { catchLink } from './share.js';
import { moveEntry } from './move.js';
import { newPage } from './library.js';
import { freshenRefs } from './links.js';
import { FileEmbed } from './filenode.js';
import { VoiceChip } from './voice.js';
import { MAX_BYTES } from './files.js';
import { toast } from './menu.js';
import { SlashMenu } from './slash.js';
import { Suggest } from './suggest.js';
import { TaskLine, redrawTasks } from './taskline.js';
import { filedNote } from './thoughts.js';
import { amountsOf } from './trainpage.js';
import { checkLineDecos, diffLineDecos } from './linedecos.js';
import { taskOf, chipLabel, setTask, unTask, isoOf } from './tasks.js';
import { isTouch } from './device.js';
import { pad } from './dates.js';
import { StepsRules, isStepsPage } from './steps.js';
import { JournalLine, withJournal, intoJournal, isJournalId, journalIn, journalId } from './journal.js';

// The notebook: a page for every day, plus named pages, all written as nested
// lines. Lines can link to pages, days and chapters with [[, carry #tags, and
// every page shows the lines elsewhere that link to it.

const $ = (s) => document.querySelector(s);

export const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dayId = (iso) => `day-${iso}`;
const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const shiftDay = (iso, n) => { const d = fromIso(iso); d.setDate(d.getDate() + n); return isoDate(d); };

// Fills a "Linked from" list: every line or paragraph that links to this entry.
export async function renderLinkedFrom(targetId, box, list, onOpen) {
  const rows = await linkedFrom(targetId);
  list.replaceChildren();
  const roots = await rootsOf(rows);
  for (const row of rows) {
    const root = roots.get(row.id);
    if (!root || root.deleted || row.id === targetId) continue;
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<span class="from"></span><span class="line"></span>';
    b.querySelector('.from').textContent = titleOf(root);
    b.querySelector('.line').textContent = row.text || '';
    b.addEventListener('click', () => onOpen(row.id));
    li.append(b);
    list.append(li);
  }
  box.hidden = !list.children.length;
  return list.children.length;
}

export function titleOf(e) {
  if (e.kind === 'day') return fromIso(e.title || e.id.slice(4)).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  return e.title || 'Untitled';
}

const ROOTS = ['day', 'page', 'chapter', 'project'];
export async function rootOf(row) {
  let r = row;
  for (let i = 0; r && i < 50 && !ROOTS.includes(r.kind); i++) r = await getEntry(r.parent_id);
  return r;
}

// The same for many rows at once: one read per level instead of one per
// row, so a tag or a page linked from a thousand lines still opens quickly.
// Returns a Map from each row's id to its home (or undefined).
export async function rootsOf(rows) {
  const known = new Map(rows.map((r) => [r.id, r]));
  const out = new Map();
  let walking = rows.map((r) => ({ id: r.id, at: r }));
  for (let depth = 0; walking.length && depth < 50; depth++) {
    const next = [];
    const need = new Set();
    for (const w of walking) {
      if (!w.at || ROOTS.includes(w.at.kind)) { out.set(w.id, w.at); continue; }
      next.push(w);
      if (w.at.parent_id && !known.has(w.at.parent_id)) need.add(w.at.parent_id);
    }
    if (need.size) {
      const ids = [...need];
      (await getMany(ids)).forEach((r, i) => known.set(ids[i], r));
    }
    walking = next.map((w) => ({ id: w.id, at: w.at.parent_id ? known.get(w.at.parent_id) : undefined }));
  }
  return out;
}

// The same short id for the same gathering line and original, on any device.
export function mirrorEid(gatherer, source) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (const ch of `${gatherer}|${source}`) {
    const k = ch.codePointAt(0);
    a = Math.imul(a ^ k, 16777619);
    b = Math.imul(b ^ k, 2246822519) ^ (b >>> 15);
  }
  return `li_g${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const EMPTY = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }] };

export class Notebook {
  constructor({ onPick, onOpen, onStatus, onChange, onPlace, onZoom, onSources, onLink, onTaskChip, onTasks, onJournals, onSteps }) {
    this.onZoom = onZoom || (() => {});
    // Grouped steps (steps.js): lines that just became steps in the words,
    // made tasks once saved; and what a Steps page holds, for its head.
    this.fresh = new Set();
    this.onSteps = onSteps || (() => {});
    this.onTasks = onTasks || (() => {});
    this.origins = new Map();
    this.onOpen = onOpen;
    this.onChange = onChange || (() => {});
    this.onPlace = onPlace || (() => {});
    this.onLink = onLink || (() => {});
    this.store = new OutlineStore((s) => {
      onStatus(s);
      if (s === 'saved' && this.fresh.size) this.syncSteps();
      // New pages, days and tags show on the shelves once they're saved.
      if (s === 'saved') { clearTimeout(this.shelfTimer); this.shelfTimer = setTimeout(() => this.onChange(), 600); }
    }, onSources);
    this.page = null;
    this.editor = new Editor({
      element: $('#outline-editor'),
      extensions: [
        StarterKit.configure({ document: false, listItem: false, codeBlock: false, code: false, horizontalRule: false, heading: false, blockquote: false, trailingNode: false }),
        JournalLine.configure({ onAll: () => onJournals?.() }),
        OutlineDoc, OutlineItem, OutlineKeys, LineIds, LineChecks, EntryRef.configure({ onPick, onOpen }), TagMarks.configure({ onTag: (t) => this.showTag(t) }), GatherBadge.configure({ onTag: (t) => this.showTag(t), onOpen, origin: (id) => this.origins.get(id) || '' }), AltMark,
        OutlineFold.configure({ onZoom: (eid) => this.zoomed(eid) }),
        FileEmbed.configure({ onTooBig: (f) => toast(`“${f.name}” is too big to add (the limit is ${Math.round(MAX_BYTES / 1048576)} MB)`) }),
        VoiceChip, SlashMenu, Suggest,
        TaskLine.configure({
          task: (eid) => taskOf(this.store.cache.get(eid)),
          // Someone else's (Nate's on the Acro HQ board) says whose it is.
          label: (t, done) => [t.owner && t.owner !== 'me' && !done ? String(t.owner) : '', chipLabel(t, done)].filter(Boolean).join(' · '),
          onChip: (eid, el) => onTaskChip?.(eid, el),
          onToggle: (eid) => this.toggleTask(eid),
          note: (eid) => { const r = this.store.cache.get(eid); const a = amountsOf(r); return a ? { text: a } : filedNote(r); }
        }),
        LinkCatch.configure({ onCatch: (eid, url) => this.caughtLink(eid, url) }),
        StepsRules.configure({
          on: () => this.steps,
          isStep: (eid) => !!taskOf(this.store.cache.get(eid)),
          mark: (eid) => this.fresh.add(eid),
          ghost: (eid) => this.makeStep(eid),
          toHeading: (eid) => this.makeHeading(eid),
          counted: (n) => this.onSteps(n)
        })
      ],
      content: EMPTY,
      onUpdate: ({ editor }) => this.store.change(editor.state.doc)
    });
    window.__outline = this.editor;
    window.__checkDecos = () => checkLineDecos(this.editor.state);
    window.__diffDecos = () => diffLineDecos(this.editor.state);
    $('#nb-prev').addEventListener('click', () => this.step(-1));
    $('#nb-next').addEventListener('click', () => this.step(1));
    $('#nb-today').addEventListener('click', () => this.openDay());
    $('#nb-date').addEventListener('change', (e) => { if (e.target.value) this.openDay(e.target.value); });
    $('#nb-links').addEventListener('click', () => $('.backlinks').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    // A tap or click on the empty space below the lines starts a new line
    // there, on the page itself (Nov 30 2026, his note: on a page with only
    // the Journal there was no quick way to write anything that isn't journal).
    // The press has to start there too: a tap that closes something on top
    // (a Ctrl + K result, a menu) must not fall through and add a line.
    const emptyBelow = (e) => {
      if (e.button || this.zoom || !this.page) return false;
      if (e.target.closest('#outline-editor .ProseMirror li, button, a, input, label, .nb-head, #nb-kind, #nb-zoom, .backlinks, .links-chip, .tp-switch, .plan')) return false;
      return e.clientY > this.editor.view.dom.getBoundingClientRect().bottom;
    };
    let pressedBelow = false;
    $('.notebook').addEventListener('pointerdown', (e) => { pressedBelow = emptyBelow(e); });
    $('.notebook').addEventListener('click', (e) => {
      const ok = pressedBelow && !e.defaultPrevented && emptyBelow(e);
      pressedBelow = false;
      if (!ok) return;
      if (!getSelection()?.isCollapsed && this.editor.view.dom.contains(getSelection().anchorNode)) return;
      this.lineBelow();
    });
    const title = $('#nb-title');
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.editor.commands.focus('start'); } });
    title.addEventListener('blur', () => this.rename(title.textContent.trim()));
  }

  // A link on a line of its own: once the line is saved, it's marked and
  // queued for its snapshot (share.js), in the same line of saves so a save
  // just after can't undo the mark.
  caughtLink(eid, url) {
    this.store.flush(this.editor.state.doc);
    this.store.saving = this.store.saving.then(async () => {
      const row = await catchLink(eid, url);
      if (!row) return;
      this.store.cache.set(row.id, row);
      this.onLink(row);
    }).catch((e) => console.error(e));
  }

  // Ctrl + Shift + Enter: the line becomes a task, planned for today (or for
  // the day whose page it's on, if that's still to come). Again, and it's a
  // plain line once more. Its words aren't touched either way.
  async toggleTask(eid = this.currentLine()) {
    if (!eid || !this.page) return null;
    await this.store.flush(this.editor.state.doc);
    const row = this.store.cache.get(eid);
    if (!row || row.deleted || row.fields?.mirror || isJournalId(eid)) return null;
    const today = isoOf();
    const was = taskOf(row);
    // On a project's Steps page it switches between step and heading, and a
    // step gets no day (Dec 2026): planning it is a choice of its own.
    if (this.steps) return was ? this.makeHeading(eid) : this.makeStep(eid);
    const next = was ? await unTask(eid) : await setTask(eid, { day: this.isDay && this.page.title > today ? this.page.title : today, order: Date.now() / 1000 });
    if (!next) return null;
    this.store.cache.set(eid, next);
    this.taskChanged(next);
    this.onTasks();
    return next;
  }

  // ---------- a project's Steps page (steps.js) ----------
  get steps() { return isStepsPage(this.page?.id); }

  setBox(eid, box) {
    const ed = this.editor;
    ed.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'listItem' || node.attrs.eid !== eid) return true;
      if (node.attrs.box !== box) ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, box }));
      return false;
    });
  }

  // A heading becomes a step: a circle, and a task with no day.
  async makeStep(eid) {
    if (!eid || !this.page) return null;
    this.setBox(eid, true);
    await this.store.flush(this.editor.state.doc);
    const row = this.store.cache.get(eid);
    if (!row || row.deleted || row.fields?.mirror) return null;
    this.fresh.delete(eid);
    const next = taskOf(row) ? row : await setTask(eid, { day: null, order: Date.now() / 1000 });
    if (!next) return null;
    this.store.cache.set(eid, next);
    this.taskChanged(next);
    this.onTasks();
    return next;
  }

  // A step becomes a heading: its circle goes; its words and lines stay.
  async makeHeading(eid) {
    if (!eid || !this.page) return null;
    this.fresh.delete(eid);
    this.setBox(eid, false);
    await this.store.flush(this.editor.state.doc);
    const row = this.store.cache.get(eid);
    if (!row || !taskOf(row)) { redrawTasks(this.editor); return row || null; }
    const next = await unTask(eid);
    if (next) this.store.cache.set(eid, next);
    redrawTasks(this.editor);
    this.onTasks();
    return next;
  }

  // Lines that became steps in the words (a new line, "[] ") are tasks once
  // they have words and are saved.
  async syncSteps() {
    if (!this.steps || this.syncing) return;
    this.syncing = true;
    try {
      const made = [];
      for (const eid of [...this.fresh]) {
        const row = this.store.cache.get(eid);
        if (!row) continue;
        if (row.deleted || taskOf(row) || row.fields?.box !== true) { this.fresh.delete(eid); continue; }
        if (!String(row.text || '').trim()) continue;
        this.fresh.delete(eid);
        const next = await setTask(eid, { day: null, order: Date.now() / 1000 });
        if (next) { this.store.cache.set(eid, next); made.push(next); }
      }
      if (made.length) { redrawTasks(this.editor); this.onTasks(); }
    } finally { this.syncing = false; }
  }

  // A task on this page changed outside its words (its day, its box): show it.
  taskChanged(row) {
    const ed = this.editor;
    if (row && taskOf(row)) {
      ed.state.doc.descendants((node, pos) => {
        if (node.type.name !== 'listItem' || node.attrs.eid !== row.id) return true;
        if (node.attrs.box !== true) ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, box: true }).setMeta('addToHistory', false));
        return false;
      });
    }
    redrawTasks(ed);
  }

  // Words on this page that aren't saved yet, and the line is on it.
  typingOn(id) { return !!this.page && !this.store.idle && this.store.ids().has(id); }

  get isDay() { return this.page?.kind === 'day'; }
  // A day recent enough that its unfiled lines still carry a ring.
  // Rings and task labels follow what was just saved.
  redrawMarks() { if (this.page) redrawTasks(this.editor); }

  get zoom() { return foldKey.getState(this.editor.state)?.zoom || null; }

  currentLine() {
    const { $from } = this.editor.state.selection;
    for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'listItem') return $from.node(d).attrs.eid;
    return null;
  }

  // Sends a line, with everything under it, to the end of another page, day or chapter.
  async moveLineTo(eid, targetId, fallback) {
    if (!eid || !targetId || targetId === this.page?.id) return false;
    const ok = await moveEntry(eid, targetId, { fallback });
    this.editor.commands.focus();
    return ok;
  }

  toggleFold() {
    const eid = this.currentLine();
    if (eid) this.editor.view.dispatch(this.editor.state.tr.setMeta(foldKey, { fold: eid }));
    this.editor.commands.focus();
  }

  // The caret on a new line at the very end of the page, outside the Journal:
  // the last line itself when it's already empty and stands alone.
  lineBelow() {
    const { state } = this.editor;
    const list = state.doc.firstChild;
    if (list?.type.name !== 'bulletList') return;
    const last = list.lastChild;
    const end = list.nodeSize - 1; // just inside the list's closing
    if (last && !last.attrs.journal && !last.firstChild.content.size && last.childCount === 1) {
      this.editor.chain().focus().setTextSelection(end - 2).scrollIntoView().run();
      return;
    }
    const { listItem, paragraph } = state.schema.nodes;
    const tr = state.tr.insert(end, listItem.create(null, paragraph.create()));
    tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView();
    this.editor.view.dispatch(tr);
    this.editor.view.focus();
  }

  zoomTo(eid) {
    if ((eid || null) === this.zoom) return;
    this.editor.view.dispatch(this.editor.state.tr.setMeta(foldKey, { zoom: eid || null }));
  }

  // Zoomed in: a trail back up to the page, and the day's extras step aside.
  zoomed(eid) {
    // The page changes under the caret when zooming in or out; bring it back into view.
    // Coming back out to where you were: the page already sits as it was (outline.js).
    if (!this.editor.view.dom.__zoomLanded) requestAnimationFrame(() => this.editor.commands.scrollIntoView());
    const trail = $('#nb-zoom');
    $('.notebook').classList.toggle('zoomed', !!eid);
    trail.replaceChildren();
    trail.hidden = !eid;
    if (eid) {
      const path = [];
      const find = (node, chain) => {
        let hit = null;
        node.forEach((child) => {
          if (hit) return;
          if (child.type.name === 'listItem') {
            if (child.attrs.eid === eid) hit = chain;
            else hit = find(child, [...chain, child]);
          } else if (!child.isTextblock) hit = find(child, chain);
        });
        return hit;
      };
      path.push(...(find(this.editor.state.doc, []) || []));
      const crumb = (label, target) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.addEventListener('click', () => { zoomLine(this.editor.view, target || null); if (!isTouch()) this.editor.commands.focus(); });
        trail.append(b);
      };
      // On a phone the way back out is a plain "‹ Today" at the top left.
      if (isTouch()) {
        const today = this.isDay && this.page?.title === isoDate();
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'nb-back';
        b.textContent = '‹ Today';
        b.addEventListener('click', () => { if (today) zoomLine(this.editor.view, null); else this.openDay(); });
        trail.append(b);
        if (!today) crumb(this.page ? titleOf(this.page) : 'Page', null);
      } else crumb(this.page ? titleOf(this.page) : 'Page', null);
      for (const li of path) {
        const t = li.firstChild?.textContent.trim() || 'Untitled line';
        crumb(t.length > 40 ? `${t.slice(0, 38)}…` : t, li.attrs.eid);
      }
      if (!isTouch()) this.editor.commands.focus();
    }
    this.onZoom(eid);
  }

  async openDay(iso = isoDate()) {
    const id = dayId(iso);
    // A day is only saved once something is written on it.
    return this.open(id, entry('day', { id, title: iso }));
  }

  step(n) { if (this.isDay) this.openDay(shiftDay(this.page.title, n)); }

  async newPage(parentId = null, title = '') {
    const page = await newPage(parentId, title);
    await this.open(page.id);
    $('#nb-title').focus();
  }

  async rename(title) {
    if (!this.page || this.isDay || !title || title === this.page.title) { this.renderHead(); return; }
    this.page.title = title;
    this.page.updated_at = Date.now();
    await putEntries([this.page]);
    this.onChange();
    this.onPlace(this.page);
  }

  // A day page starts with its Journal line (journal.js).
  // (The empty line under a journal not yet written in keeps its id while the
  // page stays open, so a refresh doesn't take the caret off it.)
  journaled(doc) {
    if (this.page?.kind !== 'day') return doc;
    const iso = this.page.title || this.page.id.slice(4);
    const cur = journalIn(this.editor.state.doc)?.node;
    const keep = cur?.attrs.eid === journalId(iso) && cur.lastChild?.type.name === 'bulletList' ? cur.lastChild.firstChild?.attrs.eid : null;
    return withJournal(doc, iso, keep);
  }

  async open(id, fallback, focusLine) {
    if (this.page) await this.store.close(this.editor.state.doc);
    const loaded = await this.store.load(id, fallback);
    const { recovered } = loaded;
    this.page = this.store.page;
    this.fresh.clear();
    $('.notebook')?.classList.toggle('nb-steps', this.steps);
    const doc = this.journaled(loaded.doc);
    loadDoc(this.editor, doc);
    this.store.noteShown(this.editor.state.doc, !recovered);
    if (recovered) this.store.change(this.editor.state.doc);
    // Caret in place now, not after everything below has loaded: by then you
    // may be typing, or have opened the [[ picker, which mustn't lose it.
    // (If the [[ picker is already open and typing, leave the caret with it.)
    if (!document.activeElement?.closest('.picker')) {
      if (focusLine === 'journal') this.focusJournal();
      else if (focusLine) this.focusLine(focusLine);
      else this.editor.commands.focus('end');
    }
    await this.noteOrigins();
    freshenRefs(this.editor);
    this.renderHead();
    this.onPlace(this.page);
    await this.renderBacklinks();
    await this.gather();
    this.onChange();
  }

  // The caret at the end of what's written in the journal ("Write ›").
  focusJournal() {
    const tr = intoJournal(this.editor.state, { end: true });
    if (!tr) return;
    this.editor.view.dispatch(tr.setMeta('addToHistory', false));
    this.editor.view.focus();
    requestAnimationFrame(() => this.editor.commands.scrollIntoView());
  }

  focusLine(eid) {
    if (eid === 'journal') return this.focusJournal();
    this.editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'listItem' && node.attrs.eid === eid) {
        this.editor.commands.setTextSelection(pos + 2 + node.firstChild.content.size);
        this.editor.view.focus();
        this.editor.view.nodeDOM(pos)?.scrollIntoView({ block: 'center' });
        return false;
      }
    });
  }

  renderHead() {
    const title = $('#nb-title');
    title.textContent = this.page ? titleOf(this.page) : '';
    // On a phone a day's head is one line: "Sat, Nov 14", its arrows and its ⋯.
    if (this.isDay && isTouch()) {
      const [y, m, d] = this.page.title.split('-').map(Number);
      title.textContent = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      title.title = titleOf(this.page);
    } else title.removeAttribute('title');
    title.contentEditable = this.isDay ? 'false' : 'true';
    $('#nb-prev').hidden = $('#nb-next').hidden = !this.isDay;
    // Today is one button away everywhere; here it only means "back to today" from another day.
    $('#nb-today').hidden = !this.isDay || this.page.title === isoDate();
    $('.nb-date').hidden = !this.isDay;
    $('#nb-kind').textContent = this.isDay ? (this.page.title === isoDate() ? 'Today' : 'Daily page') : this.page?.kind === 'project' ? (this.page.fields?.label || 'Outline') : 'Page';
  }

  async renderBacklinks() {
    const n = this.page ? await renderLinkedFrom(this.page.id, $('.backlinks'), $('#backlinks-list'), this.onOpen) : 0;
    const chip = $('#nb-links');
    chip.hidden = !n;
    chip.textContent = `Linked from ${n}`;
  }

  // Gathering: a line that gathers a #tag gets a linked line under it for
  // everything with that tag, wherever it was written, and for anything
  // tagged later. Those lines are yours to sort, nest and note on; one you
  // delete isn't brought back, since the line remembers what it has gathered.
  gatherLine() {
    const { $from } = this.editor.state.selection;
    for (let d = $from.depth; d > 0; d--) if ($from.node(d).attrs.gather) return $from.node(d);
    return null;
  }

  // One at a time, so two runs can't both add the same line.
  gather() {
    this.gathering = (this.gathering || Promise.resolve()).then(() => this.gatherNow()).catch((e) => { console.error(e); return 0; });
    return this.gathering;
  }

  async gatherNow() {
    const ed = this.editor;
    const page = this.page;
    const spots = [];
    ed.state.doc.descendants((node) => { if (node.type.name === 'listItem' && node.attrs.gather) spots.push(node.attrs); });
    if (!spots.length) return 0;
    const found = new Map();
    for (const { gather: tag } of spots) {
      if (found.has(tag)) continue;
      const rows = [];
      const tagged = (await byTag(tag)).filter((row) => row.kind === 'line' || row.kind === 'para');
      const roots = await rootsOf(tagged);
      for (const row of tagged) {
        const root = roots.get(row.id);
        if (root && !root.deleted && !isTrashed(root) && root.id !== page.id) rows.push(row);
      }
      found.set(tag, rows.sort((a, b) => a.created_at - b.created_at));
    }
    // A mirror's id comes from its gathering line and its original, so two
    // devices gathering the same line make the same mirror, not two. One that
    // already exists (here, or moved to another page) isn't made again.
    const taken = new Set();
    for (const { eid, gather: tag } of spots) {
      for (const r of found.get(tag)) {
        const ex = eid && await getEntry(mirrorEid(eid, r.id));
        if (ex && !ex.deleted && !isTrashed(ex) && ex.fields?.mirror === r.id) taken.add(ex.id);
      }
    }
    if (this.page !== page || ed.isDestroyed) return 0;
    const onPage = new Set();
    ed.state.doc.descendants((node) => {
      if (node.type.name === 'listItem' && node.attrs.eid) onPage.add(node.attrs.eid);
      if (node.type.name === 'listItem' && node.attrs.mirror) onPage.add(node.attrs.mirror);
    });
    const { schema } = ed;
    const tr = ed.state.tr;
    let added = 0;
    // Last line first, so earlier positions stay put.
    const at = [];
    tr.doc.descendants((node, pos) => { if (node.type.name === 'listItem' && node.attrs.gather) at.push({ node, pos }); });
    for (const { node, pos } of at.reverse()) {
      const seen = new Set(node.attrs.gathered || []);
      const matches = found.get(node.attrs.gather) || [];
      const fresh = matches.filter((r) => !seen.has(r.id) && !onPage.has(r.id) && !taken.has(mirrorEid(node.attrs.eid, r.id)));
      const all = [...new Set([...seen, ...matches.map((r) => r.id)])];
      if (!fresh.length && all.length === seen.size) continue;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, gathered: all });
      if (!fresh.length) continue;
      const items = fresh.map((r) => {
        let para;
        try { para = schema.nodeFromJSON({ type: 'paragraph', ...(r.content ? { content: r.content } : {}) }); } catch { para = schema.nodes.paragraph.create(null, r.text ? schema.text(r.text) : null); }
        return schema.nodes.listItem.create({ mirror: r.id, eid: node.attrs.eid ? mirrorEid(node.attrs.eid, r.id) : null }, para);
      });
      for (const r of fresh) { onPage.add(r.id); this.store.addSource(r); }
      const kids = node.lastChild?.type.name === 'bulletList' ? node.lastChild : null;
      if (kids) tr.insert(pos + node.nodeSize - 2, items);
      else tr.insert(pos + node.nodeSize - 1, schema.nodes.bulletList.create(null, items));
      added += fresh.length;
    }
    if (tr.docChanged) {
      ed.view.dispatch(tr.setMeta('addToHistory', false));
      this.store.noteShown(ed.state.doc);
      await this.noteOrigins();
    }
    return added;
  }

  // Where each mirror's original lives, shown faintly beside it.
  async noteOrigins() {
    const ids = [];
    this.editor.state.doc.descendants((n) => { if (n.type.name === 'listItem' && n.attrs.mirror && !this.origins.has(n.attrs.mirror)) ids.push(n.attrs.mirror); });
    if (!ids.length) return;
    for (const id of ids) {
      const src = await getEntry(id);
      const root = src && await rootOf(src);
      // Short, so it fits the margin: "Wed, Oct 21" for a day, else the page's name.
      this.origins.set(id, !root ? '' : root.kind === 'day' ? fromIso(root.title || root.id.slice(4)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : titleOf(root));
    }
    const ed = this.editor;
    if (!ed.isDestroyed) ed.view.dispatch(ed.state.tr.setMeta(mirrorKey, 'origins').setMeta('addToHistory', false));
  }

  // Starts gathering a tag on the line you're on, or a new line at the end if it already has words.
  async addGather(tag) {
    tag = tag.replace(/^#/, '').toLowerCase();
    const ed = this.editor;
    const { schema } = ed;
    const label = tag.charAt(0).toUpperCase() + tag.slice(1).replace(/[-_]/g, ' ');
    let target = null;
    const { $from } = ed.state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const n = $from.node(d);
      if (n.type.name === 'listItem') { if (!n.firstChild.textContent.trim() && !n.attrs.gather) target = { node: n, pos: $from.before(d) }; break; }
    }
    const tr = ed.state.tr;
    if (target) {
      tr.setNodeMarkup(target.pos, undefined, { ...target.node.attrs, gather: tag, gathered: null });
      tr.insertText(label, target.pos + 2);
    } else {
      const list = tr.doc.firstChild;
      const end = list.nodeSize - 1;
      tr.insert(end, schema.nodes.listItem.create({ gather: tag }, schema.nodes.paragraph.create(null, schema.text(label))));
    }
    ed.view.dispatch(tr);
    const n = await this.gather();
    let line = null;
    ed.state.doc.descendants((node, pos) => { if (!line && node.type.name === 'listItem' && node.attrs.gather === tag) line = { node, pos }; return !line; });
    if (line) ed.commands.setTextSelection(line.pos + 1 + line.node.firstChild.nodeSize - 1);
    ed.view.focus();
    return n;
  }

  // Stops the line gathering; what it already gathered stays where it is.
  stopGather() {
    const li = this.gatherLine();
    if (!li) return;
    this.setGatherAttrs(li.attrs.eid, { gather: null, gathered: null });
  }

  // Brings back gathered lines that were deleted.
  async regather() {
    const li = this.gatherLine();
    if (!li) return 0;
    this.setGatherAttrs(li.attrs.eid, { gathered: null });
    return this.gather();
  }

  setGatherAttrs(eid, attrs) {
    const ed = this.editor;
    ed.state.doc.descendants((node, pos) => {
      if (node.type.name === 'listItem' && node.attrs.eid === eid) {
        ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
        return false;
      }
    });
  }

  // Every line and paragraph with this tag, wherever it lives.
  async showTag(tag) {
    const panel = $('.tag-results');
    this.shownTag = tag;
    const rows = (await byTag(tag)).filter((r) => r.kind === 'line' || r.kind === 'para')
      .sort((a, b) => b.updated_at - a.updated_at);
    $('#tag-results-title').textContent = `#${tag}`;
    const list = $('#tag-results-list');
    list.replaceChildren();
    // The newest few hundred first; the rest a tap away, so a tag used for
    // years still opens at once.
    const show = async (from, to) => {
      const part = rows.slice(from, to);
      const roots = await rootsOf(part);
      for (const row of part) {
        const root = roots.get(row.id);
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.innerHTML = '<span class="from"></span><span class="line"></span>';
        b.querySelector('.from').textContent = root ? titleOf(root) : '';
        b.querySelector('.line').textContent = row.text;
        b.addEventListener('click', () => { panel.hidden = true; this.onOpen(row.id); });
        li.append(b);
        list.append(li);
      }
      if (to < rows.length) {
        const li = document.createElement('li');
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'more';
        more.textContent = `Show ${Math.min(500, rows.length - to).toLocaleString()} more of ${(rows.length - to).toLocaleString()}`;
        more.addEventListener('click', () => { li.remove(); show(to, to + 500); });
        li.append(more);
        list.append(li);
      }
    };
    await show(0, 300);
    panel.hidden = false;
  }

  // Another device changed this page: take its version once ours is saved.
  async applyRemote(rows, tries = 0) {
    if (!this.page) return;
    const ids = this.store.ids();
    const touched = rows.some((r) => ids.has(r.id) || ids.has(r.parent_id));
    if (rows.some((r) => ['day', 'page', 'line'].includes(r.kind))) this.onChange();
    if (rows.some((r) => r.links?.includes(this.page.id))) this.renderBacklinks();
    if (rows.some((r) => r.tags?.length) && this.store.idle) this.gather();
    if (!touched) return;
    if (!this.store.idle) { if (tries < 20) setTimeout(() => this.applyRemote(rows, tries + 1), 800); return; }
    const page = await getEntry(this.page.id);
    if (page) { this.store.page = this.page = page; this.renderHead(); }
    const doc = this.journaled(await this.store.refresh());
    const ed = this.editor;
    if (JSON.stringify(doc) === JSON.stringify(ed.state.doc.toJSON())) { redrawTasks(ed); return; }
    const { $from } = ed.state.selection;
    let anchor = null;
    for (let d = $from.depth; d > 0; d--) {
      // A caret at the end of a line stays at its end (a tag or a name Claude
      // adds to a shared link mustn't land after it).
      if ($from.node(d).type.name === 'listItem') { anchor = { eid: $from.node(d).attrs.eid, offset: $from.parentOffset === $from.parent.content.size ? Infinity : $from.parentOffset }; break; }
    }
    const focused = ed.isFocused;
    replaceDoc(ed, doc);
    this.store.noteShown(ed.state.doc, true);
    if (anchor) {
      ed.state.doc.descendants((node, pos) => {
        if (node.type.name === 'listItem' && node.attrs.eid === anchor.eid) {
          ed.commands.setTextSelection(Math.min(pos + 2 + anchor.offset, pos + 1 + node.firstChild.nodeSize - 1));
          return false;
        }
      });
    }
    if (focused) ed.view.focus();
    this.gather();
  }

  // Shows another version of this page (from its history). Mirrored lines keep
  // showing their originals as they are now, so going back never rewrites them.
  replaceDoc(json, save) {
    const live = (n) => {
      if (n.type === 'listItem' && n.attrs?.mirror && this.store.sources.get(n.attrs.mirror)) {
        const src = this.store.sources.get(n.attrs.mirror);
        return { ...n, content: (n.content || []).map((c) => (c.type === 'paragraph' ? { ...c, content: src.content || undefined } : live(c))) };
      }
      return n.content ? { ...n, content: n.content.map(live) } : n;
    };
    this.editor.commands.setContent(this.journaled(oneParagraphPerLine(save ? live(json) : json)), { emitUpdate: false });
    this.store.noteShown(this.editor.state.doc, true);
    if (save) this.store.change(this.editor.state.doc);
  }

  close() { return this.page ? this.store.close(this.editor.state.doc) : null; }
}
