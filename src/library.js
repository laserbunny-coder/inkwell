import { byKind, children, getEntry, putEntries, linkedFrom, getMeta, setMeta } from './db.js';
import { STUDIO } from './edition.js';
import { entry, newId, outline, tagsIn } from './model.js';

// How the vault is organized: areas (Writing, Filmmaking…) hold worlds. A
// world is everything about one story or show: its bible (pages, which can
// hold pages of their own) and its pieces. A piece is anything made in that
// world at any size (a gag, an episode, a novel, a film), written as prose, a
// script or an outline, and it can hold smaller pieces (a season holds its
// episodes). A piece is kind 'project' (it used to be a whole book, so all
// the manuscript code still works on it); a world is kind 'world'. Pages with
// nowhere to live yet are "loose" until they're moved somewhere.

// Starter areas, the same as Daybook's plus Writing. Fixed ids, so two devices
// that both start fresh end up with the same areas instead of doubles.
const STARTER_AREAS = [
  { id: 'area-writing', title: 'Writing', color: '#9A4A2E' },
  { id: 'area-filmmaking', title: 'Filmmaking', color: '#1F6F64' },
  { id: 'area-business', title: 'Business', color: '#5B6E8C' },
  { id: 'area-personal', title: 'Personal', color: '#8C5B7A' }
];
export const PALETTE = ['#9A4A2E', '#1F6F64', '#5B6E8C', '#8C5B7A', '#8C7A5B', '#4E6B3A', '#7A5BA8', '#A8743A'];

export async function ensureAreas() {
  if (!(await getMeta('areasSeeded'))) {
    const have = new Set((await byKind('area')).map((a) => a.id));
    // Kept local until edited: the cloud's copy (if any) always wins, so an
    // area deleted on one device doesn't come back from another.
    // Studio (edition.js) starts with Writing and Filmmaking only.
    const rows = STARTER_AREAS.filter((a) => !have.has(a.id) && (!STUDIO || ['area-writing', 'area-filmmaking'].includes(a.id))).map((a, i) =>
      entry('area', { id: a.id, title: a.title, sort: i + 1, fields: { color: a.color }, created_at: 0, updated_at: 0 }));
    if (rows.length) await putEntries(rows, { fromSync: true });
    await setMeta('areasSeeded', true);
  }
  const homeless = [...(await byKind('world')), ...(await byKind('project')).filter((p) => !p.parent_id)].filter((p) => !p.deleted && !p.area_id);
  if (homeless.length) await putEntries(homeless.map((p) => ({ ...p, area_id: 'area-writing', updated_at: Date.now() })));
}

export async function areas() {
  return (await byKind('area')).filter((a) => !a.deleted).sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.title.localeCompare(b.title));
}

// Every piece, in every world (books, before worlds).
export async function books() {
  return (await byKind('project')).filter((p) => !p.deleted);
}

export async function worlds() {
  return (await byKind('world')).filter((w) => !w.deleted);
}
// A finished project (fields.finished: when you finished it) is put away:
// off the Desk, the rail and the plan, on the Library's Finished shelf, with
// everything still in it. Reopening brings it all back.
export const isFinished = (w) => !!w?.fields?.finished;
export async function liveWorlds() {
  return (await worlds()).filter((w) => !isFinished(w));
}

// How a piece is written: prose and scripts in the manuscript view, an
// outline in the notebook. 'notes' is a book from before worlds that only
// held pages.
export const bookType = (p) => p?.fields?.type || 'novel';
export const hasManuscript = (p) => ['novel', 'screenplay'].includes(bookType(p));
export const FORMATS = [['novel', 'Prose'], ['screenplay', 'Script'], ['lines', 'Outline']];
export const formatName = (p) => ({ novel: 'Prose', screenplay: 'Script', lines: 'Outline', notes: 'Pages' })[bookType(p)] || 'Prose';
// What a piece is, in your own words (Gag, Episode, Season…); until it has
// one, what its format suggests.
export const defaultLabel = (type) => ({ novel: 'Novel', screenplay: 'Screenplay', lines: 'Outline', notes: 'Notes' })[type] || 'Piece';
export const kindName = (p) => p?.fields?.label || defaultLabel(bookType(p));
// Where a piece is on its way out into the world, named for what's happening
// to it now (Writing, Generating), so it never reads like a tab (Write). The
// tabs are rooms with tools; a piece's status is how far it has got.
export const STAGES = ['New idea', 'Writing', 'Boarding', 'Generating', 'Editing', 'Posted'];
// Different work goes through different stages. Each kind of piece starts
// with the set that fits it (a script: AI video; prose: Book); a project can
// pick another set for its scripts, prose or outlines, a piece can pick its
// own, and a project can rename, add, remove and reorder a set's stages. The
// last stage always means out in the world: canon, posted, published.
// The tools a workflow puts on Make. Video work gets them all; a book or a
// poem none (until its own tools come), and any project can turn them on.
// (Nov 27 2026: Shots and Storyboard are one tab, Shots, with List and
// Frames. A stored tool list that still says 'board' means Shots.)
export const TOOLS = [
  { id: 'shots', label: 'Shots' },
  { id: 'kit', label: 'Cast and places' },
  { id: 'days', label: 'Shoot days' }
];
const VIDEO = ['shots', 'kit', 'days'];
const asShots = (list) => [...new Set((list || []).map((id) => (id === 'board' ? 'shots' : id)))];
// The names before statuses were worded as what's happening, so pieces
// marked then keep their place (Boarded reads as Boarding).
const LEGACY = [
  ['Idea', 'Written', 'Boarded', 'Generated', 'Edited', 'Posted'],
  ['Idea', 'Written', 'Prepped', 'Shot', 'Edited', 'Released'],
  ['Idea', 'Outlined', 'Drafted', 'Revised', 'Edited', 'Published'],
  ['Idea', 'Written', 'Workshopped', 'Rehearsed', 'Performed'],
  ['Idea', 'Drafted', 'Polished', 'Out']
];
export const STAGE_SETS = [
  { id: 'ai', name: 'AI video', about: 'Generated video, like the reels', stages: STAGES, tools: VIDEO },
  { id: 'live', name: 'Live action', about: 'Video you shoot with a camera', stages: ['New idea', 'Writing', 'Prepping', 'Shooting', 'Editing', 'Released'], tools: VIDEO, more: true },
  { id: 'book', name: 'Book', about: 'A novel, each book in a series', stages: ['New idea', 'Outlining', 'Drafting', 'Revising', 'Editing', 'Published'], tools: [] },
  { id: 'stage', name: 'Stage', about: 'A musical, a play', stages: ['New idea', 'Writing', 'Workshopping', 'Rehearsing', 'Performed'], tools: [], more: true },
  { id: 'short', name: 'Short writing', about: 'Gags, poems, posts, songs', stages: ['New idea', 'Drafting', 'Polishing', 'Out'], tools: [] }
];
// Workflows you saved as your own: stages and tools to start the next
// project from. They're entries (kind 'workflow'), so every device has them.
let OWN = [];
const ownSet = (r) => ({ id: r.id, name: r.title || 'My workflow', about: 'Yours', stages: r.fields?.stages?.length >= 2 ? r.fields.stages : STAGES, tools: asShots(r.fields?.tools), base: r.fields?.base || 'ai', own: true, more: true });
export function setOwnWorkflows(rows) { OWN = rows.filter((r) => r && !r.deleted && r.kind === 'workflow').map(ownSet); }
export const addOwnWorkflow = (row) => { OWN = [...OWN.filter((x) => x.id !== row.id), ownSet(row)]; };
export const dropOwnWorkflow = (id) => { OWN = OWN.filter((x) => x.id !== id); };
export const allSets = () => [...STAGE_SETS, ...OWN];
export const setById = (id) => allSets().find((x) => x.id === id) || STAGE_SETS[0];
// Which set a new project starts with, from what it is and how it's written.
export function setForNew(shape, type) {
  if (shape === 'life') return null;
  if (shape === 'series') return 'book';
  if (shape === 'one') return type === 'world' ? null : { novel: 'book', screenplay: 'ai', lines: 'short' }[type] || 'book';
  return 'ai';
}
// The kind of piece a set is mostly for, so New can point that kind at it.
export const typeForSet = (id) => ({ ai: 'screenplay', live: 'screenplay', stage: 'screenplay', book: 'novel', short: 'lines' })[id] || typeForSet(setById(id).base || 'ai');
const SET_FOR_TYPE = { screenplay: 'ai', novel: 'book' };
// An outline or a page of notes is usually a step toward the project's real
// work (a season outlined before its episodes), so it goes the way the
// project does: a book series like a book, a single piece of writing as
// short writing, anything else like the reels.
const usualFor = (type, world) => SET_FOR_TYPE[type] || (world?.fields?.shape === 'series' ? 'book' : world?.fields?.shape === 'one' ? 'short' : 'ai');
export const TYPE_NAMES = { screenplay: 'Scripts', novel: 'Prose', lines: 'Outlines' };
// The set a piece goes through, in its world.
export const stageSetOf = (p, world) => setById(p?.fields?.stageSet || world?.fields?.stageFor?.[bookType(p)] || usualFor(bookType(p), world));
// A set's stages in this world (yours, if you've edited them).
export const stagesIn = (set, world) => world?.fields?.stageLists?.[set.id] || set.stages;
export const stagesOf = (p, world) => stagesIn(stageSetOf(p, world), world);
// The tools on Make for a set in this world, and for a piece. A piece that
// asked for the video tools anyway gets them on top.
export const toolsIn = (set, world) => asShots(world?.fields?.toolLists?.[set.id] || set.tools || []);
export function toolsOf(p, world) {
  const t = toolsIn(stageSetOf(p, world), world);
  return p?.fields?.videoTools ? TOOLS.map((x) => x.id).filter((id) => t.includes(id) || VIDEO.includes(id)) : TOOLS.map((x) => x.id).filter((id) => t.includes(id));
}
// Where a piece is. A stage its set doesn't have (a novel marked Boarded
// before sets, or a stage since removed) reads as the one at the same point.
export function stageOf(p, world) {
  const list = stagesOf(p, world);
  const at = p?.fields?.stage;
  if (!at) return list[0];
  if (list.includes(at)) return at;
  const from = [...allSets().map((x) => x.stages), ...LEGACY].find((l) => l.includes(at));
  if (!from) return list[0];
  const i = from.indexOf(at) === from.length - 1 ? list.length - 1 : Math.min(list.length - 2, Math.round((from.indexOf(at) / (from.length - 1)) * (list.length - 1)));
  return list[Math.max(0, i)];
}
// What the one button on a piece says to move it on: "Start boarding", and
// at the end "Mark as posted". A name you gave that isn't an -ing word reads
// "Move to …".
export function nextLabel(list, at) {
  const i = list.indexOf(at);
  if (i < 0 || i >= list.length - 1) return null;
  const to = list[i + 1];
  if (i + 1 === list.length - 1) return `Mark as ${to.toLowerCase()}`;
  return /ing$/i.test(to.split(' ')[0]) ? `Start ${to.charAt(0).toLowerCase()}${to.slice(1)}` : `Move to ${to}`;
}
// Out in the world: the last stage of its set. Ready: the one before.
export const isOut = (p, world) => { const l = stagesOf(p, world); return stageOf(p, world) === l[l.length - 1]; };
export const isReady = (p, world) => { const l = stagesOf(p, world); return l.length > 2 && stageOf(p, world) === l[l.length - 2]; };
// What a project is, said at New and changed any time from its ⋯ menu. A
// shape names the levels inside it, so a Show talks in Seasons and Episodes
// and a Book series in Books; changing it never moves or renames anything,
// it only changes what new pieces start as. A piece labelled with a shape's
// name (a Show inside a Universe) gives its own pieces that shape's levels.
export const SHAPES = [
  { id: 'one', name: 'One piece', about: 'A novel, a screenplay, a short', levels: [] },
  { id: 'series', name: 'Book series', about: 'Books, then chapters', levels: [{ label: 'Book', type: 'novel' }] },
  { id: 'show', name: 'Show', about: 'Seasons, episodes, scenes', levels: [{ label: 'Season', type: 'lines' }, { label: 'Episode', type: 'screenplay' }] },
  { id: 'collection', name: 'Collection', about: 'Reels, gags, shorts, poems', levels: [{ label: 'Short', type: 'screenplay' }] },
  { id: 'universe', name: 'Universe', about: 'Several of these sharing one bible', levels: [] },
  { id: 'life', name: 'Life project', about: 'A remodel, research, the business', levels: [] }
];
const shapeById = (id) => SHAPES.find((x) => x.id === id);
// A shape's levels with any names you gave them for this project (Batch ›
// Reel instead of Season › Episode).
export function levelsOf(world, shape) {
  const names = world?.fields?.levelNames || [];
  return shape.levels.map((l, i) => (names[i] ? { ...l, label: names[i] } : l));
}
// A world from before shapes reads as one piece, or a collection once it holds more.
export function shapeOf(world, topPieces = 0) {
  if (world?.fields?.life === true) return shapeById('life');
  return shapeById(world?.fields?.shape) || shapeById(topPieces > 1 ? 'collection' : 'one');
}
// What a new piece right inside `parent` (the world or a piece) starts as,
// and its next number: { label, type, n } or null when nothing's suggested.
export async function nextLevel(parent) {
  let level = null;
  if (parent?.kind === 'world') level = levelsOf(parent, shapeOf(parent, (await piecesIn(parent.id)).length))[0] || null;
  else if (parent) {
    const label = kindName(parent);
    const world = await worldOf(parent);
    const own = shapeById(world?.fields?.shape);
    const named = SHAPES.find((x) => x.name === label);
    if (named) level = named.levels[0] || null;
    else for (const levels of [own && levelsOf(world, own), ...SHAPES.map((x) => x.levels)].filter(Boolean)) {
      const i = levels.findIndex((l) => l.label === label);
      if (i >= 0) { level = levels[i + 1] || null; break; }
    }
  }
  if (!level) return null;
  const n = (await piecesIn(parent.id)).filter((p) => kindName(p) === level.label).length + 1;
  return { ...level, n };
}

// A new project in the shape you picked. One piece starts as that piece (or
// just pages); a Book series with Book 1; a Show with Season 1 and its first
// Episode; a Collection, a Universe and a Life project start empty.
export async function newShaped(shape, title, areaId, type = 'novel') {
  const world = shape === 'one' && type !== 'world' ? await worldOf(await newBook(type, title, areaId)) : await newWorld(title, areaId);
  const fresh = await getEntry(world.id);
  const fields = { ...fresh.fields, shape: shape === 'life' ? 'one' : shape, ...(shape === 'life' ? { life: true } : {}) };
  await putEntries([{ ...fresh, fields, updated_at: Date.now() }]);
  if (shape === 'series') await newPiece(world.id, 'novel', 'Book 1', null, 'Book');
  if (shape === 'show') {
    const season = await newPiece(world.id, 'lines', 'Season 1', null, 'Season');
    await newPiece(season.id, 'screenplay', 'Episode 1', null, 'Episode');
  }
  return getEntry(world.id);
}

export const areaColor = (a) => a?.fields?.color || '#A39A8B';

// An area's colour (on its tasks, its column, its dot in the Library).
export async function setAreaColor(id, color) {
  const a = await getEntry(id);
  if (!a) return null;
  const row = { ...a, fields: { ...(a.fields || {}), color }, updated_at: Date.now() };
  await putEntries([row]);
  return row;
}

export async function newArea(title, parentId = null) {
  const all = await areas();
  // A colour no area has yet, while there is one (Dec 2026).
  const used = new Set(all.map((a) => String(a.fields?.color || '').toUpperCase()));
  const color = PALETTE.find((c) => !used.has(c.toUpperCase())) || PALETTE[all.length % PALETTE.length];
  const area = entry('area', { id: newId('ar'), title, parent_id: parentId, sort: all.length + 1, fields: { color } });
  await putEntries([area]);
  return area;
}

// A new world starts with an Idea page in its bible, to think it through.
export async function newWorld(title, areaId) {
  const world = entry('world', { id: newId('wd'), title, area_id: areaId || null });
  const idea = entry('page', { id: newId('pg'), parent_id: world.id, title: 'Idea', sort: 1 });
  await putEntries([world, idea]);
  return world;
}

// A new book is a new world with the book as its first piece.
export async function newBook(type, title, areaId, lines) {
  const world = await newWorld(title, areaId);
  return newPiece(world.id, type, title, lines);
}

// A piece in a world, or inside another piece. A screenplay is one script (a
// chapter) that opens on a scene heading; `lines` fills it, for a script
// brought in from Fountain.
export async function newPiece(parentId, type, title, lines, label) {
  const rows = [];
  const levels = type === 'novel' ? ['Act', 'Chapter', 'Scene'] : type === 'screenplay' ? ['Act', 'Script', 'Scene'] : null;
  const siblings = (await children(parentId)).filter((r) => r.kind === 'project');
  const world = await worldOf({ parent_id: parentId });
  // A script brought in with its scene numbers stays numbered.
  const numbered = lines?.some((l) => l.code);
  // A new script starts in Woven on every device (Michael, Nov 20 2026);
  // Classic stays one pick away on each script. A script brought in from
  // Fountain keeps the standard page it came with.
  const woven = type === 'screenplay' && !lines?.length;
  const project = entry('project', {
    title, parent_id: parentId, area_id: world?.area_id || null, sort: (siblings.at(-1)?.sort || 0) + 1,
    fields: { type, ...(levels ? { levels } : {}), ...(label ? { label } : {}), ...(numbered ? { numbered: true } : {}), ...(woven ? { woven: true } : {}) }
  });
  rows.push(project);
  if (type === 'novel') {
    const act = entry('act', { parent_id: project.id, title: 'Act One', sort: 1 });
    rows.push(act, entry('chapter', { parent_id: act.id, title: 'Chapter 1', sort: 1 }));
  }
  if (type === 'screenplay') {
    const act = entry('act', { parent_id: project.id, title: 'Screenplay', sort: 1 });
    const script = entry('chapter', { parent_id: act.id, title: 'Script', sort: 1 });
    rows.push(act, script);
    const body = lines?.length ? lines : [{ el: 'scene', text: '' }];
    body.forEach((l, i) => {
      const row = l.el === 'section'
        ? entry('scene', { id: newId('sc'), parent_id: script.id, sort: (i + 1) * 1024, title: l.text, fields: { ...(l.level > 1 ? { level: l.level } : {}), ...(l.synopsis ? { synopsis: l.synopsis } : {}) } })
        : entry('para', {
          id: newId('pa'), parent_id: script.id, sort: (i + 1) * 1024, text: l.text,
          content: l.text ? [{ type: 'text', text: l.text }] : null, fields: { el: l.el, ...(l.code ? { code: l.code } : {}) }
        });
      rows.push(row);
      // Notes in the script ([[…]]) sit beside their line.
      for (const text of l.notes || []) rows.push(entry('note', { parent_id: row.id, text, tags: tagsIn(text), fields: { chapter_id: script.id } }));
    });
  }
  await putEntries(rows);
  return project;
}

// The world anything belongs to (a piece, a page, a chapter, a line), if any.
export async function worldOf(row) {
  let r = row;
  for (let i = 0; r && i < 80; i++) {
    if (r.kind === 'world') return r;
    if (r.kind === 'day') return null;
    r = r.parent_id ? await getEntry(r.parent_id) : null;
  }
  return null;
}

// Pieces right inside a world or a piece, in order.
export async function piecesIn(id) {
  return (await children(id)).filter((r) => r.kind === 'project');
}

// Every piece inside a world (pieces in pieces) and its bible pages (pages in
// pages), in order, each with how deep it sits. Pages a piece keeps for itself
// come back separately.
export async function worldTree(id) {
  const pieces = [];
  const pages = [];
  const piecePages = [];
  const walkPages = async (pid, depth, list) => {
    for (const r of await children(pid)) if (r.kind === 'page') { list.push({ row: r, depth }); await walkPages(r.id, depth + 1, list); }
  };
  const walkPieces = async (pid, depth) => {
    for (const r of await piecesIn(pid)) {
      pieces.push({ row: r, depth });
      await walkPages(r.id, 0, piecePages);
      await walkPieces(r.id, depth + 1);
    }
  };
  await walkPieces(id, 0);
  await walkPages(id, 0, pages);
  return { pieces, pages, piecePages };
}

// The labels already given to pieces, most used first, to offer again.
export async function usedLabels() {
  const n = new Map();
  for (const p of await books()) {
    const l = kindName(p);
    n.set(l, (n.get(l) || 0) + 1);
  }
  for (const d of ['Novel', 'Screenplay', 'Short', 'Gag', 'Episode', 'Season', 'Film']) if (!n.has(d)) n.set(d, 0);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l]) => l);
}

// Every book from before worlds becomes a world. A book with a manuscript
// gets a world around it (same name and area) and its pages move up into the
// world's bible; the book itself, its chapters and its id stay as they are, so
// links, progress and history carry on. A book that only ever held pages
// becomes a world in place. Ids are fixed (wd-<book id>), so two devices that
// both do this agree, and it runs again for any old book that arrives later
// from a device still on an older version. Nothing is deleted.
export async function ensureWorlds() {
  const all = await byKind('project', { withTrash: true });
  const now = Date.now();
  const rows = [];
  for (const p of all) {
    if (p.deleted || p.parent_id) continue;
    const acts = (await children(p.id, { withTrash: true })).filter((r) => r.kind === 'act');
    const trashed = p.fields?.trashed ? { trashed: p.fields.trashed, trashedWith: p.fields.trashedWith } : null;
    // When each was really last changed, so "Recently edited" keeps its order.
    const kept = (r) => ({ edited: r.fields?.edited || r.updated_at, moved: now });
    if (bookType(p) === 'notes' && !acts.length) {
      const { type: _t, levels: _l, ...fields } = p.fields || {};
      rows.push({ ...p, kind: 'world', fields: { ...fields, ...kept(p) }, updated_at: now });
      continue;
    }
    const id = `wd-${p.id}`;
    const have = await getEntry(id);
    const { order, ...fields } = p.fields || {};
    if (!have || have.deleted) {
      rows.push(entry('world', {
        id, title: p.title, area_id: p.area_id || null, created_at: p.created_at,
        fields: { ...(order !== undefined ? { order } : {}), ...(trashed || {}), ...kept(p) }
      }));
    }
    rows.push({ ...p, parent_id: id, fields: { ...fields, ...kept(p) }, updated_at: now });
    // Pages anywhere in the Trash keep their own group, so they come back the same way.
    for (const pg of (await children(p.id, { withTrash: true })).filter((r) => r.kind === 'page')) rows.push({ ...pg, parent_id: id, fields: { ...pg.fields, ...kept(pg) }, updated_at: now });
  }
  if (rows.length) await putEntries(rows, { stamp: false });
  return rows.length;
}

const LEVELS = { novel: ['Act', 'Chapter', 'Scene'], screenplay: ['Act', 'Script', 'Scene'] };

// Changing what a book is never removes any of it. A manuscript stays when a
// book becomes a notes collection (its home still lists it, and changing back
// picks up where it was); a book that gains a manuscript gets a first chapter
// only if it has none yet.
export async function changeType(project, type) {
  const now = Date.now();
  const from = bookType(project);
  if (type === from) return project;
  const fields = { ...project.fields, type };
  // A piece turned into a script reads as Woven, like a new one.
  if (type === 'screenplay' && fields.woven === undefined) fields.woven = true;
  // Level names follow the kind unless they were renamed by hand.
  if (LEVELS[type] && (!fields.levels || JSON.stringify(fields.levels) === JSON.stringify(LEVELS[from]))) fields.levels = LEVELS[type];
  const rows = [{ ...project, fields, updated_at: now }];
  if (LEVELS[type] && !(await outline(project.id)).length) {
    const act = entry('act', { parent_id: project.id, title: type === 'screenplay' ? 'Screenplay' : 'Act One', sort: 1 });
    rows.push(act, entry('chapter', { parent_id: act.id, title: type === 'screenplay' ? 'Script' : 'Chapter 1', sort: 1 }));
  }
  await putEntries(rows);
  return rows[0];
}

export async function newPage(parentId, title = '') {
  const sort = parentId ? (await children(parentId)).filter((r) => r.kind === 'page').length + 1 : 0;
  const page = entry('page', { id: newId('pg'), parent_id: parentId || null, title, sort });
  await putEntries([page]);
  return page;
}

export async function pagesIn(projectId) {
  return (await children(projectId)).filter((r) => r.kind === 'page');
}

export async function loosePages() {
  return (await byKind('page')).filter((p) => !p.deleted && !p.parent_id).sort((a, b) => b.updated_at - a.updated_at);
}

// The book an entry belongs to, if any.
export async function bookOf(row) {
  let r = row;
  for (let i = 0; r && i < 60; i++) {
    if (r.kind === 'project') return r;
    if (r.kind === 'day') return null;
    r = r.parent_id ? await getEntry(r.parent_id) : null;
  }
  return null;
}

// A notes collection can still hold a manuscript from when it was a novel, so it's counted too.
export async function stats(project) {
  const acts = await outline(project.id);
  const chapters = acts.flatMap((a) => a.chapters);
  const words = chapters.reduce((n, c) => n + (c.fields?.words || 0), 0);
  return { acts, chapters, words, pages: (await pagesIn(project.id)).length };
}

// When something was last really changed: becoming part of a world doesn't count.
export const editedAt = (r) => (r.fields?.moved && r.updated_at - r.fields.moved < 15 * 60000 ? r.fields.edited || r.updated_at : r.updated_at);

// What a world comes to: its pieces and pages, and the words in its manuscripts.
export async function worldStats(world) {
  const { pieces, pages, piecePages } = await worldTree(world.id);
  let words = 0;
  const chapters = [];
  for (const { row } of pieces) {
    const s = await stats(row);
    words += s.words;
    chapters.push(...s.chapters);
  }
  const all = [...pages, ...piecePages];
  // Last written in: the world, its pieces and pages, or any chapter.
  const edited = Math.max(editedAt(world), ...pieces.map((p) => editedAt(p.row)), ...all.map((p) => editedAt(p.row)), ...chapters.map((c) => c.updated_at));
  return { pieces, pages: all, words, chapters, edited };
}

// Lines on daily pages that link to this book (or world), its chapters, pieces or pages.
export async function dailyMentions(project, limit = 8) {
  let targets;
  if (project.kind === 'world') {
    const { pieces, pages, chapters } = await worldStats(project);
    targets = [project, ...pieces.map((p) => p.row), ...chapters, ...pages.map((p) => p.row)];
  } else {
    const { chapters } = await stats(project);
    targets = [project, ...chapters, ...(await pagesIn(project.id))];
  }
  const seen = new Map();
  for (const t of targets) for (const row of await linkedFrom(t.id)) seen.set(row.id, row);
  const out = [];
  for (const row of [...seen.values()].sort((a, b) => b.updated_at - a.updated_at)) {
    let r = row;
    for (let i = 0; r && r.kind === 'line' && i < 50; i++) r = await getEntry(r.parent_id);
    if (r?.kind === 'day') out.push({ row, day: r });
    if (out.length >= limit) break;
  }
  return out;
}

export function ago(ms) {
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
