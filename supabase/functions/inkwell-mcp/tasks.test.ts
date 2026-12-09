// Checks the connector's task, Needs you and Catch-up tools against a small
// pretend vault: run with  node --experimental-strip-types supabase/functions/inkwell-mcp/tasks.test.ts
import assert from "node:assert/strict";
import { type Db, type Entry, handle } from "./tools.ts";
import { addDays, dow, dueDay, lands, nextOn } from "./taskrules.ts";

const TZ = "America/Los_Angeles";
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const T = (d: string) => new Date(d).toISOString();
const e = (id: string, kind: string, parent_id: string | null, more: Partial<Entry> = {}): Entry => ({
  id, kind, parent_id, sort: 1, title: "", text: "", content: null, tags: [], type: null, fields: {}, area_id: null, links: [], deleted: false,
  created_at: T("2026-10-27T18:00:00Z"), updated_at: T("2026-10-27T18:00:00Z"), ...more,
});
const task = (day: string | null, more: Record<string, unknown> = {}) => ({ done: false, box: true, task: { v: 1, day, est: null, done_at: null, actual: null, log: [], run: null, order: 0, ...more } });

const rows: Entry[] = [
  e("area-business", "area", null, { title: "Business" }),
  e("wd-acro", "world", null, { title: "Acro", area_id: "area-business", fields: { life: true } }),
  e("steps-wd-acro", "page", "wd-acro", { title: "Steps" }),
  e("li-a1", "line", "steps-wd-acro", { text: "QuickBooks catch-up", sort: 1024, fields: task(TODAY, { est: 45, order: 1 }) }),
  e("li-a2", "line", "steps-wd-acro", { text: "Order the NAS", sort: 2048, fields: task(TODAY, { est: 30, order: 2 }) }),
  e("li-a3", "line", "li-a2", { text: "Synology or QNAP? #gear", sort: 1024, fields: { done: false } }),
  e("li-old", "line", "steps-wd-acro", { text: "Call the accountant", sort: 3072, fields: task(addDays(TODAY, -2), { est: 15, order: 1 }) }),
  e("li-nate", "line", "steps-wd-acro", { text: "Film the class promo", sort: 4096, fields: task(TODAY, { owner: "Nate" }) }),
  e("pg-ideas", "page", null, { title: "Ideas" }),
  e("li-plain", "line", "pg-ideas", { text: "Try a dolly zoom", fields: { done: false } }),
  e("li-walk", "line", "page-tasks", { text: "Walk", fields: task(addDays(TODAY, -3), { repeat: { every: "day", n: 1, from: addDays(TODAY, -10) }, habit: true }) }),
  e("page-tasks", "page", null, { title: "Tasks" }),
];
const needs: any[] = [];
const ups: any[] = [];

const db: Db = {
  outline: async () => rows.filter((r) => ["area", "world", "project", "page", "act", "chapter"].includes(r.kind) && !r.deleted),
  get: async (ids) => rows.filter((r) => ids.includes(r.id)),
  kids: async (ids) => rows.filter((r) => r.parent_id && ids.includes(r.parent_id) && !r.deleted),
  find: async () => [], tags: async () => [], rollup: async () => [], linkedFrom: async () => [],
  byKind: async (kinds) => rows.filter((r) => kinds.includes(r.kind) && !r.deleted),
  updateAbout: async () => {},
  insert: async (rs) => { for (const r of rs) { r.created_at ??= new Date().toISOString(); r.updated_at ??= r.created_at; } rows.push(...rs); },
  timeZone: async () => TZ,
  change: async (id, was, patch) => {
    const r = rows.find((x) => x.id === id);
    if (!r || ["about", "digest", "change", "tidy"].includes(r.kind) || (was && r.updated_at !== was)) return false;
    Object.assign(r, patch, { updated_at: new Date(Date.parse(r.updated_at!) + 1000).toISOString() });
    return true;
  },
  reword: async (id, was, patch) => {
    const r = rows.find((x) => x.id === id && x.kind === "line");
    if (!r || (was && r.updated_at !== was)) return false;
    Object.assign(r, patch, { updated_at: new Date(Date.parse(r.updated_at!) + 1000).toISOString() });
    return true;
  },
  markChange: async (id, fields) => { const r = rows.find((x) => x.id === id && x.kind === "change"); if (r) r.fields = fields; },
  fileLinks: async (ids) => ids.map(() => null), keepFile: async () => {}, fetchFile: async () => null,
  tasks: async () => rows.filter((r) => r.kind === "line" && !r.deleted && (r.fields as any)?.task),
  setSettings: async (id, fields) => { const r = rows.find((x) => x.id === id); if (!r) return false; r.fields = fields; return true; },
  listNeeds: async (limit, all) => needs.filter((n) => all || !n.resolved_at).slice(0, limit),
  openNeed: async (link) => needs.find((n) => n.link === link && !n.resolved_at) ?? null,
  getNeed: async (id) => needs.find((n) => n.id === id) ?? null,
  addNeed: async (n) => { const x = { ...n, id: crypto.randomUUID(), task_ids: [], created_at: new Date().toISOString(), read_at: null, resolved_at: null }; needs.push(x); return x as any; },
  updateNeed: async (id, patch) => { const x = needs.find((n) => n.id === id); Object.assign(x, patch); return x; },
  listUpdates: async (since) => ups.filter((u) => u.created_at >= since).reverse(),
  addUpdate: async (u) => { const x = { ...u, id: crypto.randomUUID(), created_at: new Date().toISOString() }; ups.push(x); return x as any; },
};

let n = 0;
async function call(name: string, args: Record<string, unknown> = {}) {
  const r: any = await handle({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }, db);
  const text = r.result.content[0].text;
  return r.result.isError ? { error: text } : JSON.parse(text);
}
const get = (id: string) => rows.find((r) => r.id === id)! as any;

// The rules match the app's.
assert.equal(dow("2026-11-09"), 1, "Nov 9 2026 is a Monday");
assert.ok(lands({ every: "week", days: [1, 3], from: "2026-11-09" }, "2026-11-11"));
assert.ok(!lands({ every: "week", n: 2, days: [1], from: "2026-11-09" }, "2026-11-16"));
assert.equal(nextOn({ every: "month", from: "2026-01-31" }, "2026-01-31"), "2026-02-28");
assert.equal(nextOn({ every: "weekdays", from: "2026-11-09" }, "2026-11-13"), "2026-11-16");

// The tools are offered.
const tl: any = await handle({ jsonrpc: "2.0", id: 0, method: "tools/list" }, db);
for (const t of ["list_tasks", "add_task", "update_task", "order_day", "free_hours", "raise_needs_you", "clear_needs_you", "list_needs_you", "log_update", "list_updates"]) assert.ok(tl.result.tools.some((x: any) => x.name === t), t);
assert.ok(!tl.result.tools.find((x: any) => x.name === "raise_needs_you").description.includes("Daybook"));
const init: any = await handle({ jsonrpc: "2.0", id: 0, method: "initialize", params: {} }, db);
assert.match(init.result.instructions, /Tasks and plans live in Inkwell/);

// Today: the day's own tasks, the one carried over, the habit that's due today; not Nate's.
let l = await call("list_tasks", { from: "today" });
assert.deepEqual(l.tasks.map((t: any) => t.text).sort(), ["Call the accountant", "Order the NAS", "QuickBooks catch-up", "Walk"]);
const old = l.tasks.find((t: any) => t.text === "Call the accountant");
assert.equal(old.carried_from, addDays(TODAY, -2));
assert.equal(l.tasks.find((t: any) => t.text === "Walk").repeats, "Every day");
assert.equal(l.tasks.find((t: any) => t.text === "QuickBooks catch-up").where, "Acro › Steps");
assert.equal(l.tasks.find((t: any) => t.text === "QuickBooks catch-up").project, "Acro");
assert.match(l.tasks[0].link, /^https:\/\/laserbunny-coder\.github\.io\/inkwell\/\?open=li-/);
l = await call("list_tasks", { from: "today", everyone: true });
assert.ok(l.tasks.some((t: any) => t.text === "Film the class promo" && t.owner === "Nate"));
// A week ahead: the habit on every day.
l = await call("list_tasks", { from: addDays(TODAY, 1), to: addDays(TODAY, 7) });
assert.equal(l.tasks.filter((t: any) => t.text === "Walk").length, 7);
// Blocked-out days from the Year come with a day range (not ones in the Trash, not ones elsewhere).
rows.push(
  e("db-trip", "dayblock", null, { title: "Hawaii", fields: { from: addDays(TODAY, 3), to: addDays(TODAY, 9), label: "Hawaii", color: "#2E7D9A" } }),
  e("db-gone", "dayblock", null, { title: "Old", fields: { from: addDays(TODAY, 2), to: addDays(TODAY, 4), label: "Old", color: "#2E7D9A", trashed: 1 } }),
  e("db-far", "dayblock", null, { title: "Far", fields: { from: addDays(TODAY, 60), to: addDays(TODAY, 61), label: "Far", color: "#2E7D9A" } }),
);
l = await call("list_tasks", { from: addDays(TODAY, 1), to: addDays(TODAY, 7) });
assert.deepEqual(l.blocked_out, [{ label: "Hawaii", from: addDays(TODAY, 3), to: addDays(TODAY, 9) }]);
assert.equal((await call("list_tasks", { from: "today" })).blocked_out, undefined);

// Add a task to a project: on its Steps page, at the end of the day's order, with notes and a link under it.
const a = await call("add_task", { text: "Send the HQ invoice 20m", to: "wd-acro", day: "today", notes: ["From the HQ board"], link: "https://acro-hq.laserbunny.workers.dev/t/9" });
assert.equal(a.to, "Acro › Steps");
assert.equal(a.est_minutes, 20);
const line = get(a.id);
assert.equal(line.text, "Send the HQ invoice");
assert.equal(line.parent_id, "steps-wd-acro");
assert.equal(line.fields.by, "claude");
assert.equal(line.fields.task.day, TODAY);
assert.equal(line.fields.task.order, 3, "after QuickBooks (1) and the NAS (2)");
assert.deepEqual(rows.filter((r) => r.parent_id === a.id).map((r) => r.text), ["From the HQ board", "https://acro-hq.laserbunny.workers.dev/t/9"]);
// Straight to a plan: the Tasks page. A world without a Steps page gets one.
const b = await call("add_task", { text: "Stretch", repeat: { every: "week", days: ["mon", "thu"] }, habit: true });
assert.equal(get(b.id).parent_id, "page-tasks");
assert.ok(["Monday and Thursday"].includes(b.repeats));
assert.ok([1, 4].includes(dow(get(b.id).fields.task.day)));
rows.push(e("wd-ninja", "world", null, { title: "The Ninja Bunch" }));
const c = await call("add_task", { text: "Board reel 2", to: "wd-ninja", day: addDays(TODAY, 3), until: addDays(TODAY, 9) });
assert.equal(get("steps-wd-ninja").title, "Steps");
assert.equal(get(c.id).fields.task.until, addDays(TODAY, 9));
assert.ok((await call("add_task", { text: "x", until: "2026-12-01" })).error, "a stretch needs a day");

// Change one: another day, an estimate. Recorded with an Undo.
const u = await call("update_task", { id: "li-a2", day: "tomorrow", est_minutes: 60, why: "Shop opens tomorrow" });
assert.deepEqual(u.changed, [`to ${addDays(TODAY, 1)}`, "60 min"]);
assert.equal(get("li-a2").fields.task.day, addDays(TODAY, 1));
assert.equal(get("li-a2").fields.task.est, 60);
assert.equal(get("li-a2").text, "Order the NAS", "never the words");
const undo = await call("undo_change", { change_id: u.change_id });
assert.ok(undo.undone);
assert.equal(get("li-a2").fields.task.day, TODAY);
assert.equal(get("li-a2").fields.task.est, 30);
// Any line can become a task; undone, it's a plain line again.
const m = await call("update_task", { id: "li-plain", day: "today", est_minutes: 10 });
assert.equal(get("li-plain").fields.task.day, TODAY);
assert.equal(get("li-plain").fields.box, true);
await call("undo_change", { change_id: m.change_id });
assert.equal(get("li-plain").fields.task, undefined);
assert.equal(get("li-plain").fields.box, undefined);
assert.ok((await call("update_task", { id: "li-plain" })).error, "a task needs a day or an estimate");
// A hard date moved: a reminder that the person must have asked.
await call("update_task", { id: "li-a1", mark: "hard" });
assert.match((await call("update_task", { id: "li-a1", day: "tomorrow" })).note, /hard date/);
await call("update_task", { id: "li-a1", day: "today" });

// Order the day; the ones left out follow.
const o = await call("order_day", { day: "today", ids: [a.id, "li-a1"] });
assert.deepEqual(o.order.slice(0, 2), ["Send the HQ invoice", "QuickBooks catch-up"]);
l = await call("list_tasks", { from: "today", to: "today" });
assert.deepEqual(l.tasks.filter((t: any) => !t.carried_from && !t.repeats).map((t: any) => t.text), ["Send the HQ invoice", "QuickBooks catch-up", "Order the NAS"]);
assert.ok((await call("order_day", { day: "today", ids: ["li-nope"] })).error);
const ou = await call("undo_change", { change_id: o.change_id });
assert.ok(ou.undone);

// Tick a task: it keeps when. A repeating one comes round again on its next day.
const d1 = await call("mark_done", { line_id: "li-a1" });
assert.equal(d1.done, true);
assert.ok(get("li-a1").fields.task.done_at > 0);
const w = await call("mark_done", { line_id: "li-walk" });
assert.equal(w.comes_round_again, addDays(TODAY, 1));
assert.equal(get("li-walk").fields.done, false);
assert.equal(get("li-walk").fields.task.did.at(-1)[0], TODAY);
l = await call("list_tasks", { done_since: "today" });
assert.deepEqual(l.tasks.map((t: any) => t.text).sort(), ["QuickBooks catch-up", "Walk"]);
await call("update_task", { id: "li-a1", actual_minutes: 70 });
assert.equal(get("li-a1").fields.task.actual, 70);
// Taking the tick back on the repeating one puts it back as it was.
await call("undo_change", { change_id: w.change_id });
assert.equal(get("li-walk").fields.task.day, addDays(TODAY, -3));
assert.equal((get("li-walk").fields.task.did ?? []).length, 0);

// Free hours: 45 unless set, and how full each week is.
let f = await call("free_hours");
assert.equal(f.free_hours, 45);
assert.equal(f.weeks.length, 4);
assert.ok(f.weeks[0].planned_hours > 0);
f = await call("free_hours", { hours: 30 });
assert.equal(f.free_hours, 30);
assert.equal(get("settings-plan").fields.free, 30);
assert.ok((await call("free_hours", { hours: 0 })).error);

// Needs you and Catch-up, the same as through Daybook's connector.
const link = "https://claude.ai/code/project/chan_1?thread=t1";
const r1 = await call("raise_needs_you", { kind: "decision", title: "Pick a look", project: "Inkwell", link });
assert.equal(r1.raised.project_link, "https://claude.ai/code/project/chan_1");
const r2 = await call("raise_needs_you", { kind: "review", title: "Try the phone drag", project: "Inkwell", link });
assert.ok(r2.updated);
assert.equal((await call("list_needs_you")).open.length, 1);
assert.ok((await call("clear_needs_you", { link })).cleared);
assert.equal((await call("list_needs_you")).open.length, 0);
assert.ok((await call("raise_needs_you", { kind: "nope", title: "x", project: "Inkwell", link })).error);
const lu = await call("log_update", { text: "Phone drag is live", state: "live", project: "Inkwell", thread: "Finish moving off Daybook", link });
assert.equal(lu.logged.state, "live");
assert.equal((await call("list_updates")).updates.length, 1);

// The Calendar: a time on its day, off again, and moving its day takes it off.
let tm = await call("update_task", { id: "li-a1", time: "14:30", length_minutes: 90 });
assert.deepEqual(get("li-a1").fields.task.on, { day: get("li-a1").fields.task.day, at: 870 });
assert.equal(get("li-a1").fields.task.len, 90);
assert.ok(tm.changed.some((b: string) => /14:30/.test(b)));
assert.ok((await call("list_tasks", { from: get("li-a1").fields.task.day, query: "QuickBooks", include_done: true })).tasks.some((x: any) => x.time === "14:30" && x.length_minutes === 90));
await call("undo_change", { change_id: tm.change_id });
assert.equal(get("li-a1").fields.task.on ?? null, null);
assert.ok((await call("update_task", { id: "li-a1", time: "25:00" })).error);
assert.ok((await call("update_task", { id: "li-plain", time: "09:00" })).error, "no day, no time");
tm = await call("update_task", { id: "li-a1", time: "09:00" });
assert.equal(get("li-a1").fields.task.len, 30);
await call("update_task", { id: "li-a1", day: addDays(TODAY, 3) });
assert.equal(get("li-a1").fields.task.on, null, "a new day takes it off the old day's Calendar");
const at = await call("add_task", { text: "Call Dana", day: "tomorrow", time: "10:15" });
assert.equal(rows.find((r) => r.text === "Call Dana")!.fields.task.on.at, 615);
assert.ok(at.task || at.added || at.id || at.line, "added");

// Rename: the words change (tags too), and Undo puts them back.
const rn = await call("rename_line", { line_id: "li-a2", text: "Order the NAS #gear" });
assert.equal(get("li-a2").text, "Order the NAS #gear");
assert.deepEqual(get("li-a2").tags, ["gear"]);
assert.ok((await call("rename_line", { line_id: "li-a2", text: "  " })).error);
await call("undo_change", { change_id: rn.change_id });
assert.equal(get("li-a2").text, "Order the NAS");
assert.deepEqual(get("li-a2").tags, []);

// Loose time: a week, a month or "later", with no day. A day and a when never go together.
const mon = addDays(TODAY, 1 - dow(TODAY));
const lw = await call("update_task", { id: "li-plain", when: "next week" });
assert.ok(!lw.error, JSON.stringify(lw));
assert.deepEqual(get("li-plain").fields.task.span, { kind: "week", start: addDays(mon, 7) });
assert.equal(get("li-plain").fields.task.day, null);
let ll = await call("list_tasks", { loose: true });
assert.ok(ll.loose.some((x: any) => x.id === "li-plain" && /next week/i.test(x.when)), JSON.stringify(ll.loose.map((x: any) => [x.id, x.when])));
await call("update_task", { id: "li-plain", day: "today" });
assert.equal(get("li-plain").fields.task.span, null, "a day clears the loose time");
assert.ok((await call("update_task", { id: "li-plain", when: "soonish" })).error, "a when it can't read is refused");
const lt = await call("add_task", { text: "Song for Reel 4", when: "later" });
assert.ok(!lt.error, JSON.stringify(lt));
assert.ok((await call("add_task", { text: "x", day: "today", when: "later" })).error, "a day or a when, not both");

// Delete: to the Trash with what's under it; Undo brings it all back. Nate's stay his.
assert.ok((await call("delete_line", { line_id: "li-nate" })).error);
const del = await call("delete_line", { line_id: "li-a2" });
assert.equal(del.lines_under_it, 1);
assert.equal(get("li-a2").fields.trashedWith, "li-a2");
assert.equal(get("li-a3").fields.trashedWith, "li-a2");
assert.ok(!(await call("list_tasks", { from: TODAY })).tasks.some((x: any) => x.id === "li-a2"), "gone from the plan");
await call("undo_change", { change_id: del.change_id });
assert.equal(get("li-a2").fields.trashed, undefined);
assert.equal(get("li-a3").fields.trashedWith, undefined);
assert.ok((await call("list_tasks", { from: TODAY })).tasks.some((x: any) => x.id === "li-a2"), "back on the plan");

// ---------- First light and Training (set up by talking to Claude) ----------
let fl = await call("first_light");
assert.deepEqual(fl.todays_chapters, ["Genesis 1", "Genesis 2", "Psalm 1", "Proverbs 1", "Matthew 1", "Matthew 2"]);
fl = await call("first_light", { old_testament: "Isaiah 40", psalms: "Psalm 23", wisdom: "Ecclesiastes", new_testament: "John 1" });
assert.equal(fl.set, true);
assert.deepEqual(fl.todays_chapters, ["Isaiah 40", "Isaiah 41", "Psalm 23", "Ecclesiastes 1", "John 1", "John 2"]);
assert.equal(get("settings-plan").fields.free, 30, "the plan's other settings stay");
assert.equal(typeof get("settings-plan").fields.reading.ot, "number");
const flBad: any = await handle({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "first_light", arguments: { old_testament: "Psalm 3" } } }, db);
assert.equal(flBad.result.isError, true);
assert.match(flBad.result.content[0].text, /own tracks/);

const tBad: any = await handle({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "training", arguments: {} } }, db);
assert.match(tBad.result.content[0].text, /isn't made yet/);
rows.push(
  e("pg_training", "page", null, { title: "Training", fields: { training: { round: 0, order: ["Hard A", "Light", "Light", "Hard B", "Light", "Light"], step: { lever: 1 } } } }),
  e("s-ev1", "line", "pg_training", { text: "Evaluation 1", sort: 1024, fields: { session: { once: true } } }),
  e("s-ev2", "line", "pg_training", { text: "Evaluation 2", sort: 2048, fields: { session: { once: true } } }),
  e("s-ha", "line", "pg_training", { text: "Hard A", sort: 3072, fields: { session: { hard: true } } }),
  e("s-li", "line", "pg_training", { text: "Light", sort: 4096, fields: { session: {} } }),
  e("s-hb", "line", "pg_training", { text: "Hard B", sort: 5120, fields: { session: { hard: true } } }),
);
let tr = await call("training");
assert.deepEqual(tr.evaluations_left, ["Evaluation 1", "Evaluation 2"]);
assert.equal(tr.next_in_round, "Evaluation 1");
assert.match(tr.week, /not set/);
tr = await call("training", { week: { monday: "hard a", tuesday: "Light", thursday: "Hard B", friday: "light", saturday: "Light", sunday: "rest" } });
assert.deepEqual(tr.set, ["week"]);
assert.equal(tr.week.monday, "Hard A");
assert.equal(tr.week.wednesday, "rest");
assert.deepEqual(get("pg_training").fields.training.week, { 1: "Hard A", 2: "Light", 4: "Hard B", 5: "Light", 6: "Light" });
assert.deepEqual(get("pg_training").fields.training.step, { lever: 1 }, "the ladders stay");
tr = await call("training", { next: "Hard B" });
assert.equal(tr.next_in_round, "Hard B");
assert.equal(get("pg_training").fields.training.round, 5);
tr = await call("training", { week: null });
assert.match(tr.week, /not set/);
// The log (Part 7): Claude reads it to look at progress.
assert.deepEqual(tr.log, []);
get("pg_training").fields.training.log = [
  { d: "2026-11-16", s: "Hard A", h: true, n: { lever: 8, planche: 6 }, st: { lever: 1, planche: 0 } },
  { d: "2026-11-17", s: "On my own", h: false, own: true, n: {}, st: {} },
];
tr = await call("training");
assert.equal(tr.log.length, 2);
assert.deepEqual(tr.log[0], { day: "2026-11-16", session: "Hard A", hard: true, numbers: { lever: 8, planche: 6 }, ladder_step_index: { lever: 1, planche: 0 } });
assert.equal(tr.log[1].on_my_own, true);
assert.equal((await call("training", { log_limit: 1 })).log.length, 1);
const trBad: any = await handle({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "training", arguments: { week: { monday: "Leg day" } } } }, db);
assert.match(trBad.result.content[0].text, /no session called Leg day/);

// Missed repeats never carry over (Nov 16 2026): Monday's weekly one, missed,
// is next Monday's; a daily one is today's; Monday/Wednesday/Friday on a Tuesday is Wednesday's.
assert.equal(dueDay({ day: "2026-11-09", repeat: { every: "week", n: 1, days: [1], from: "2026-10-26" } } as any, "2026-11-10"), "2026-11-16");
assert.equal(dueDay({ day: "2026-11-09", repeat: { every: "day", n: 1, from: "2026-10-26" } } as any, "2026-11-10"), "2026-11-10");
assert.equal(dueDay({ day: "2026-11-09", repeat: { every: "week", n: 1, days: [1, 3, 5], from: "2026-10-26" } } as any, "2026-11-10"), "2026-11-11");
// A day's Training line that was missed lapses: it isn't carried onto today.
rows.push(e("li-train-old", "line", "page-tasks", { text: "Training", fields: { ...task(addDays(TODAY, -2)), training: true } }));
assert.ok(!(await call("list_tasks", { from: "today" })).tasks.some((t: any) => t.id === "li-train-old"));

// What a step is for (the zoom, Part 5): a piece or a bible page, so its
// page in Inkwell opens straight onto that piece.
rows.push(
  e("wd-nb", "world", null, { title: "The Ninja Bunch" }),
  e("pr-reel2", "project", "wd-nb", { title: "Reel 2: Breakfast", type: "screenplay" }),
  e("pg-kenji", "page", "wd-nb", { title: "Kenji" }),
);
const tf = await call("add_task", { text: "Board Reel 2", to: "wd-nb", day: "today", for: "pr-reel2" });
assert.equal(tf.for, "Reel 2: Breakfast");
assert.equal(get(tf.id).fields.task.for, "pr-reel2");
assert.equal(get(tf.id).parent_id, "steps-wd-nb", "it still lives on the Steps page");
let lf = (await call("list_tasks", { world_id: "wd-nb" })).tasks.find((x: any) => x.id === tf.id);
assert.equal(lf.for, "Reel 2: Breakfast");
assert.equal(lf.for_id, "pr-reel2");
// Written on a bible page, a step is work on that page by itself.
const tp = await call("add_task", { text: "Pick Kenji's voice", to: "pg-kenji" });
assert.equal(get(tp.id).fields.task.for, "pg-kenji");
// Not on the Steps page or the Tasks page.
assert.ok(!get((await call("add_task", { text: "Plain", to: "wd-nb" })).id).fields.task.for);
assert.ok((await call("add_task", { text: "x", for: "wd-nb" })).error, "a world isn't a piece");
assert.ok((await call("add_task", { text: "x", for: "steps-wd-nb" })).error, "nor its Steps page");
// update_task ties, unties, and its Undo puts it back.
const ut = await call("update_task", { id: "li-a1", for: "pg-kenji" });
assert.ok(ut.changed.some((b: string) => /for “Kenji”/.test(b)));
assert.equal(get("li-a1").fields.task.for, "pg-kenji");
await call("undo_change", { change_id: ut.change_id });
assert.ok(!get("li-a1").fields.task.for, "undone");
await call("update_task", { id: tf.id, for: null });
assert.ok(!get(tf.id).fields.task.for, "untied");
// A tie can wait on the tidy pass.
const tt = await call("suggest_tidy", { suggestions: [{ type: "tie", a: tf.id, b: "pr-reel2", why: "Boarding Reel 2 is work on Reel 2." }] });
assert.match(tt.added[0], /Tie “Board Reel 2” to “Reel 2: Breakfast”/);
assert.match((await call("suggest_tidy", { suggestions: [{ type: "tie", a: "pg-kenji", b: "pr-reel2", why: "x" }] })).error, /open task/);

// Grouped steps: list_tasks gives a step's group trail; add_task files a step under a heading.
rows.push(
  e("li-grp", "line", "steps-wd-acro", { text: "Taxes", sort: 9000 }),
  e("li-grp2", "line", "li-grp", { text: "Receipts", sort: 1024 }),
  e("li-gstep", "line", "li-grp2", { text: "Scan the receipts", sort: 1024, fields: task(null as any) }),
);
const gl = await call("list_tasks", { unscheduled: true });
assert.equal(gl.unscheduled.find((x: any) => x.id === "li-gstep")?.group, "Taxes › Receipts", JSON.stringify(gl.unscheduled.map((x: any) => x.id)));
const gu0 = await call("add_task", { text: "Top step", to: "wd-acro" });
assert.ok(!("group" in ((await call("list_tasks", { unscheduled: true })).unscheduled.find((x: any) => x.id === gu0.id) ?? { group: 1 })), "a step at the top has no group");
const gu = await call("add_task", { text: "File the return", to: "wd-acro", under: "li-grp" });
assert.equal(get(gu.id).parent_id, "li-grp");

console.log("inkwell-mcp tasks: all checks passed");
