// The Week planner (Dec 2026): seven equal days from Sunday, no ruled lines,
// and under them the steps shelf, a window onto the real areas, projects and
// Steps outlines: zoom in and out, type, add, nest, move and delete in place,
// and drag steps up onto days (a step on a day keeps a day pill in the shelf).
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { withoutSync } from './nosync.mjs';
import { serve } from './kit.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const PORT = 4352;
const server = await serve(PORT);
const URL = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS;

// The app reads the real clock: the days are worked out from today, in
// Pacific time as the browser has it.
process.env.TZ = 'America/Los_Angeles';
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TODAY = isoOf(new Date());
const add = (iso, n) => { const d = new Date(`${iso}T12:00`); d.setDate(d.getDate() + n); return isoOf(d); };
const SUN = add(TODAY, -new Date(`${TODAY}T12:00`).getDay());
const WEEK = Array.from({ length: 7 }, (_x, i) => add(SUN, i));
// A day in this week that isn't today (for moving things about).
const OTHER = WEEK.find((d) => d > TODAY) || WEEK.find((d) => d !== TODAY);
const OTHER2 = WEEK.find((d) => d !== TODAY && d !== OTHER);

const now = Date.now();
const base = { title: '', text: '', content: null, tags: [], type: null, fields: {}, area_id: null, links: [], deleted: false, created_at: now - 20 * 864e5, updated_at: now - 2 * 36e5 };
const row = (id, kind, parent_id, sort, extra = {}) => ({ ...base, id, kind, parent_id, sort, ...extra });
const line = (id, parent, sort, text, fields = {}) => row(id, 'line', parent, sort, { text, content: [{ type: 'text', text }], fields: { done: false, ...fields } });
const task = (id, parent, sort, text, t = {}, done = false) => line(id, parent, sort, text, { done, box: true, task: { v: 1, day: null, est: null, done_at: done ? now - 864e5 : null, actual: null, log: [], run: null, order: sort, ...t } });
const S = 'steps-wd_nb';
const A = 'steps-wd_acro';
const T = 'page-tasks';
const SEED = [
  row('wd_nb', 'world', null, 1, { title: 'The Ninja Bunch', area_id: 'area-filmmaking', fields: { shape: 'show' } }),
  row(S, 'page', 'wd_nb', 2048, { title: 'Steps' }),
  line('h_story', S, 1024, 'Story'),
  task('s_family', 'h_story', 1024, 'Work out the family', { day: OTHER }),
  task('s_script', 'h_story', 2048, 'Find the script'),
  task('s_beats', 'h_story', 3072, 'Beat out episode one'),
  task('s_anime', S, 2048, 'Anime test 1'),
  line('n_1', 's_anime', 1024, 'Try two styles side by side'),
  task('s_sheet', 's_anime', 3072, 'Draw Kenji’s sheet'),
  task('s_bg', 's_anime', 4096, 'Paint the bakery', { span: { kind: 'week', start: TODAY } }),
  task('s_loose1', S, 3072, 'Call the composer'),
  task('s_loose2', S, 4096, 'Book the sound stage'),
  row('wd_acro', 'world', null, 2, { title: 'Acro HQ', area_id: 'area-business', fields: { life: true } }),
  row(A, 'page', 'wd_acro', 2048, { title: 'Steps' }),
  task('a_1', A, 1024, 'Post the December schedule'),
  task('a_2', A, 2048, 'Order new mats', { owner: 'nate' }),
  row('wd_camp', 'world', null, 3, { title: 'Camping', area_id: 'area-personal', fields: { life: true } }),
  row(T, 'page', null, 1, { title: 'Tasks' }),
  task('t_call', T, 1024, 'Call Dana', { day: TODAY, order: 1 }),
  task('t_drive', T, 2048, 'Order the drive', { day: TODAY, order: 2 }),
  task('t_any', T, 3072, 'Headlamp for Arrow', { span: { kind: 'week', start: TODAY } }),
  ...(WEEK[0] < TODAY ? [task('t_old', T, 4096, 'Read the old notes', { day: WEEK[0] })] : []),
];
const seed = (rows) => new Promise((res, rej) => {
  const r = indexedDB.open('writing');
  r.onsuccess = () => {
    const tx = r.result.transaction(['entries', 'outbox'], 'readwrite');
    for (const x of rows) { tx.objectStore('entries').put(x); tx.objectStore('outbox').put({ id: x.id }); }
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  };
});

const browser = withoutSync(await chromium.launch());
async function open(viewport, extra = {}) {
  const ctx = await browser.newContext({ colorScheme: 'dark', timezoneId: 'America/Los_Angeles', viewport, ...extra });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(URL);
  await page.waitForFunction(() => document.documentElement.dataset.started === '1');
  await page.evaluate(seed, SEED);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.started === '1');
  await week(page);
  return page;
}
const go = (p, place) => p.evaluate((pl) => { history.pushState(pl, ''); dispatchEvent(new PopStateEvent('popstate', { state: pl })); }, place);
const week = async (p) => {
  await go(p, { view: 'plan', tab: 'week' });
  await p.waitForSelector('#plan-sheet[data-tab="week"] .pw-planner .sf-cols');
  await sleep(300);
};
const all = (p) => p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('writing');
  r.onsuccess = () => { const q = r.result.transaction('entries').objectStore('entries').getAll(); q.onsuccess = () => res(q.result); };
}));
const get = async (p, id) => (await all(p)).find((r) => r.id === id);
const dayWords = (p, day) => p.locator(`.pw-day[data-day="${day}"] .pw-t`).allInnerTexts();
const srow = (p, text) => p.locator('.sf-row', { has: p.locator(':scope > .sf-tx', { hasText: text }) }).first();
const caretEnd = async (p, text) => {
  const ed = srow(p, text).locator('.sf-tx');
  await ed.click();
  await p.keyboard.press('End');
};
const settle = (p) => sleep(450);
// The shelf's path ends at this name.
const zoomedTo = async (p, name) => {
  try { await p.waitForFunction((n) => document.querySelector('#plan-sheet .sf-path b')?.textContent === n, name, { timeout: 8000 }); } catch { throw new Error(`the shelf is at “${await p.locator('#plan-sheet .sf-path').innerText().catch(() => '?')}”, not ${name}`); }
};

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed += 1; console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 8).join('\n     ')}`); }
}

try {
  const page = await open({ width: 1440, height: 950 });

  await check('Seven equal columns, Sunday to Saturday, no ruled lines; today in the accent', async () => {
    const days = await page.locator('.pw-planner .pw-day').evaluateAll((els) => els.map((e) => ({ day: e.dataset.day, w: Math.round(e.getBoundingClientRect().width), border: getComputedStyle(e).borderRightWidth + getComputedStyle(e).borderBottomWidth })));
    assert.deepEqual(days.map((d) => d.day), WEEK);
    assert.equal(new Set(days.map((d) => d.w)).size, 1, 'equal widths');
    assert.ok(days.every((d) => d.border === '0px0px'), 'no ruled lines');
    assert.equal(await page.locator('.pw-day.today .pw-dn').innerText(), 'Today');
    assert.match(await page.locator('.pw-wkno').innerText(), /^Week \d+$/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/planner-week.png` });
  });

  await check('Carried lines wait on today saying where they came from; crumbs under the words', async () => {
    const words = await dayWords(page, TODAY);
    if (WEEK[0] < TODAY) {
      assert.equal(words[0], 'Read the old notes');
      assert.match(await page.locator('.pw-day.today .pw-task.carried .pw-cr').first().innerText(), /Tasks page · from Sun \d+/);
    }
    assert.ok(words.includes('Call Dana'));
    assert.equal(await page.locator(`.pw-day[data-day="${OTHER}"] .pw-task .pw-cr`).first().innerText(), 'The Ninja Bunch › Story');
    assert.deepEqual((await page.locator('.pw-tray .pw-t').allInnerTexts()).sort(), ['Headlamp for Arrow', 'Paint the bakery']);
  });

  await check('The shelf: all areas as columns, then Not in a project, then + New area', async () => {
    const heads = await page.locator('.sf-col > .sf-ch').allInnerTexts();
    assert.ok(heads.some((h) => h.startsWith('Filmmaking')));
    assert.ok(heads.some((h) => h.startsWith('Not in a project')));
    assert.equal(await page.locator('.sf-addcol .sf-add').innerText(), '+ New area');
    assert.match(await srow(page, 'The Ninja Bunch').locator('.sf-n').innerText(), /^\d+ · 1 on a day$/);
  });

  await check('Zoom: › on a project, the path, Esc and Alt + Left back out', async () => {
    await srow(page, 'The Ninja Bunch').locator('.sf-zoom').click();
    await zoomedTo(page, 'The Ninja Bunch');
    assert.deepEqual(await page.locator('.sf-path').innerText().then((t) => t.split(/\s*›\s*/)), ['All areas', 'Filmmaking', 'The Ninja Bunch']);
    // Loose steps first, then a column per top group.
    assert.deepEqual((await page.locator('.sf-col > .sf-ch').allInnerTexts()).map((t) => t.split('\n')[0].trim()), ['Steps', 'Story', 'Anime test 1']);
    assert.deepEqual(await page.locator('.sf-col').first().locator('.sf-tx').allInnerTexts(), ['Call the composer', 'Book the sound stage']);
    // Notes aren't shown, steps are, with pills.
    const anime = page.locator('.sf-col').nth(2);
    assert.deepEqual(await anime.locator('.sf-tx').allInnerTexts(), ['Draw Kenji’s sheet', 'Paint the bakery']);
    assert.equal(await anime.locator('.sf-pill.loose').innerText(), 'This week');
    await page.locator('.sf-path button', { hasText: 'Filmmaking' }).click();
    await zoomedTo(page, 'Filmmaking');
    // A double-click on a project's name zooms in too.
    await page.locator('.sf-ch', { hasText: 'The Ninja Bunch' }).locator('.sf-zn').dblclick();
    await zoomedTo(page, 'The Ninja Bunch');
    // Esc out of the words, Esc again zooms out; Alt + Left too.
    await page.locator('.sf-hide').click();
    await page.locator('.sf-hide').click();
    await page.keyboard.press('Escape');
    await zoomedTo(page, 'Filmmaking');
    await page.keyboard.press('Alt+ArrowLeft');
    await zoomedTo(page, 'All areas');
    assert.equal(await page.evaluate(() => document.querySelector('#plan-sheet').dataset.tab), 'week', 'Esc zoomed the shelf, not the page');
  });

  await check('A day pill jumps to its day and flashes it; Hide steps already on a day', async () => {
    await srow(page, 'The Ninja Bunch').locator('.sf-zoom').click();
    await zoomedTo(page, 'The Ninja Bunch');
    const pill = srow(page, 'Work out the family').locator('.sf-pill');
    assert.match(await pill.innerText(), /^\w{3} \d+$/);
    await pill.click();
    await page.locator('.pop-menu .pop-item', { hasText: 'Show it' }).click();
    await page.waitForSelector(`.pw-day[data-day="${OTHER}"].pw-flash`);
    await page.locator('.sf-hide input').check();
    await settle(page);
    assert.equal(await srow(page, 'Work out the family').count(), 0);
    assert.equal(await srow(page, 'Paint the bakery').count(), 0);
    await page.locator('.sf-hide input').uncheck();
    await settle(page);
    assert.equal(await srow(page, 'Work out the family').count(), 1);
  });

  await check('Drag a step from the shelf onto a day, at a place; it stays in the shelf with a pill', async () => {
    const target = page.locator(`.pw-day[data-day="${TODAY}"] .pw-task`, { hasText: 'Call Dana' });
    const b = await target.boundingBox();
    await srow(page, 'Call the composer').dragTo(target, { targetPosition: { x: 30, y: b.height - 4 } });
    await settle(page);
    const words = await dayWords(page, TODAY);
    assert.equal(words[words.indexOf('Call Dana') + 1], 'Call the composer');
    assert.equal((await get(page, 's_loose1')).fields.task.day, TODAY);
    assert.match(await srow(page, 'Call the composer').locator('.sf-pill').innerText(), /^\w{3} \d+$/);
    assert.ok(await srow(page, 'Call the composer').evaluate((r) => r.parentElement.classList.contains('on-day')));
  });

  await check('Reorder in a day and move to a place in another day; ↓ takes it off', async () => {
    const drive = page.locator(`.pw-day[data-day="${TODAY}"] .pw-task`, { hasText: 'Order the drive' });
    const call = page.locator(`.pw-day[data-day="${TODAY}"] .pw-task`, { hasText: 'Call Dana' });
    await drive.dragTo(call, { targetPosition: { x: 30, y: 3 } });
    await settle(page);
    let w = await dayWords(page, TODAY);
    assert.ok(w.indexOf('Order the drive') < w.indexOf('Call Dana'));
    const fam = page.locator(`.pw-day[data-day="${OTHER}"] .pw-task`, { hasText: 'Work out the family' });
    await page.locator('.pw-task', { hasText: 'Call the composer' }).dragTo(fam, { targetPosition: { x: 30, y: 3 } });
    await settle(page);
    assert.deepEqual(await dayWords(page, OTHER), ['Call the composer', 'Work out the family']);
    await page.locator('.pw-task', { hasText: 'Call the composer' }).hover();
    await page.locator('.pw-task', { hasText: 'Call the composer' }).locator('.pw-off').click();
    await settle(page);
    assert.equal((await get(page, 's_loose1')).fields.task.day, null);
    assert.equal(await srow(page, 'Call the composer').locator('.sf-pill').count(), 0);
    // Ctrl + Z puts it back on its day.
    await page.mouse.click(700, 120);
    await page.keyboard.press('Control+z');
    await settle(page);
    assert.equal((await get(page, 's_loose1')).fields.task.day, OTHER);
  });

  await check('Alt + 1 to 7 puts a step on that day of the week; Alt + 0 takes it off', async () => {
    await caretEnd(page, 'Book the sound stage');
    await page.keyboard.press('Alt+3');
    await settle(page);
    assert.equal((await get(page, 's_loose2')).fields.task.day, WEEK[2]);
    await caretEnd(page, 'Book the sound stage');
    await page.keyboard.press('Alt+0');
    await settle(page);
    assert.equal((await get(page, 's_loose2')).fields.task.day, null);
  });

  await check('Typing in the shelf: Enter, Tab, Shift + Tab, Ctrl + Shift + Enter, Backspace', async () => {
    await caretEnd(page, 'Book the sound stage');
    await page.keyboard.press('Enter');
    await settle(page);
    await page.keyboard.type('Rent the lights');
    await page.keyboard.press('Tab');
    await settle(page);
    const lights = (await all(page)).find((r) => r.text === 'Rent the lights');
    assert.ok(lights, 'saved');
    assert.equal(lights.parent_id, 's_loose2');
    assert.ok(lights.fields.task?.v, 'a step');
    await page.keyboard.press('Shift+Tab');
    await settle(page);
    assert.equal((await get(page, lights.id)).parent_id, S);
    await page.keyboard.press('Control+Shift+Enter');
    await settle(page);
    assert.equal((await get(page, lights.id)).fields.task, undefined, 'a heading now');
    await page.keyboard.press('Control+Shift+Enter');
    await settle(page);
    assert.ok((await get(page, lights.id)).fields.task?.v, 'a step again, with no day');
    assert.equal((await get(page, lights.id)).fields.task.day, null);
    await page.keyboard.press('Enter');
    await settle(page);
    await page.keyboard.press('Backspace');
    await settle(page);
    const blanks = (await all(page)).filter((r) => r.kind === 'line' && r.parent_id === S && !r.text && !r.fields?.trashed);
    assert.equal(blanks.length, 0, 'the empty line is gone');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Rent the lights');
  });

  await check('Alt + Shift + Up moves it; Ctrl + Shift + Backspace deletes with Undo', async () => {
    await caretEnd(page, 'Rent the lights');
    await page.keyboard.press('Alt+Shift+ArrowUp');
    await settle(page);
    const col = await page.locator('.sf-col').first().locator('.sf-tx').allInnerTexts();
    assert.ok(col.indexOf('Rent the lights') < col.indexOf('Book the sound stage'));
    await caretEnd(page, 'Rent the lights');
    await page.keyboard.press('Control+Shift+Backspace');
    await settle(page);
    assert.equal(await srow(page, 'Rent the lights').count(), 0);
    await page.locator('.toast button', { hasText: 'Undo' }).click();
    await settle(page);
    assert.equal(await srow(page, 'Rent the lights').count(), 1);
  });

  await check('+ New step in a column; the line menu; a line dragged onto a line', async () => {
    await page.locator('.sf-col').nth(1).locator('.sf-add').click();
    await settle(page);
    await page.keyboard.type('Pitch it to Elle');
    await page.keyboard.press('Escape');
    await settle(page);
    const p = (await all(page)).find((r) => r.text === 'Pitch it to Elle');
    assert.equal(p.parent_id, 'h_story');
    await srow(page, 'Pitch it to Elle').click({ button: 'right' });
    await page.waitForSelector('.pop-menu .pop-item');
    const items = await page.locator('.pop-menu .pop-item').allInnerTexts();
    for (const w of ['Put on a day…', 'New step below', 'New step inside', 'Make it a heading', 'Indent', 'Move up', 'Open', 'Rename', 'Delete']) assert.ok(items.some((x) => x.startsWith(w)), w);
    await page.locator('.pop-menu .pop-item', { hasText: 'Make it a heading' }).click();
    await settle(page);
    assert.equal((await get(page, p.id)).fields.task, undefined);
    await page.keyboard.press('Control+z');
    await settle(page);
    assert.ok((await get(page, p.id)).fields.task?.v);
    // Onto the top of the Story column's first line.
    const first = srow(page, 'Work out the family');
    await srow(page, 'Pitch it to Elle').dragTo(first, { targetPosition: { x: 60, y: 3 } });
    await settle(page);
    assert.equal((await page.locator('.sf-col').nth(1).locator('.sf-tx').allInnerTexts())[0], 'Pitch it to Elle');
  });

  await check('Typing a step’s words in the week renames the real line', async () => {
    const w = page.locator(`.pw-day[data-day="${TODAY}"] .pw-t`, { hasText: 'Call Dana' });
    await w.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' back');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal((await get(page, 't_call')).text, 'Call Dana back');
  });

  await check('All areas: + New project, + New area; Nate’s step is faint and can’t be ticked', async () => {
    await page.locator('.sf-path button', { hasText: 'All areas' }).click();
    await settle(page);
    await page.locator('.sf-col', { has: page.locator('.sf-ch', { hasText: 'Personal' }) }).locator('.sf-add').click();
    await settle(page);
    await page.keyboard.type('Passport');
    await page.keyboard.press('Escape');
    await settle(page);
    const w = (await all(page)).find((r) => r.kind === 'world' && r.title === 'Passport');
    assert.equal(w?.area_id, 'area-personal');
    assert.ok(await get(page, `steps-${w.id}`), 'with its Steps page');
    await page.locator('.sf-addcol .sf-add').click();
    await settle(page);
    await page.keyboard.type('God');
    await page.keyboard.press('Escape');
    await settle(page);
    assert.ok((await all(page)).some((r) => r.kind === 'area' && r.title === 'God'));
    // Nate's steps are left out until "Show Nate's steps" is ticked.
    await srow(page, 'Acro HQ').locator('.sf-fold').click();
    await settle(page);
    assert.equal(await srow(page, 'Order new mats').count(), 0, 'Nate’s step hidden');
    assert.match(await page.locator('.sf-them').innerText(), /Show Nate’s steps \(1\)/);
    await page.locator('.sf-them input').check();
    await settle(page);
    assert.ok(await srow(page, 'Order new mats').evaluate((r) => r.classList.contains('theirs')));
    assert.ok(await srow(page, 'Order new mats').locator('.sf-ring').isDisabled());
    await page.locator('.sf-them input').uncheck();
    await settle(page);
    assert.equal(await srow(page, 'Order new mats').count(), 0);
  });

  await check('Delete on its own: the line under the mouse, a picked line, the bar’s Delete; Ctrl + Z brings it back', async () => {
    await week(page);
    await page.evaluate(() => document.activeElement?.blur());
    const chip = (id) => page.locator(`#plan-sheet .pw-task[data-task="${id}"]`);
    // Pointed at, in Any day this week, and Delete: gone, with Undo.
    await chip('t_any').hover();
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => !document.querySelector('#plan-sheet .pw-task[data-task="t_any"]'));
    assert.ok((await get(page, 't_any')).fields.trashed, 'in the Trash');
    await page.mouse.move(5, 5);
    await page.keyboard.press('Control+z');
    await chip('t_any').waitFor();
    // Picked with a right-click (nothing under the mouse now), then Delete.
    await chip('t_drive').click({ button: 'right' });
    await page.waitForSelector('#plan-sheet .pw-task.zm-picked[data-task="t_drive"]');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/delete-picked.png` });
    await page.mouse.move(5, 5);
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => !document.querySelector('#plan-sheet .pw-task[data-task="t_drive"]'));
    await page.keyboard.press('Control+z');
    await chip('t_drive').waitFor();
    // The bar's Delete button (the phone's way), on a line picked with the arrows.
    await chip('t_any').click({ button: 'right' });
    await page.locator('.zm-movebar [data-mb="del"]').click();
    await page.waitForFunction(() => !document.querySelector('#plan-sheet .pw-task[data-task="t_any"]'));
    await page.keyboard.press('Control+z');
    await chip('t_any').waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(page.errors, []);
  });
  await check('Past days: a hollow pill, its menu (Today, off its day, Delete), Delete under the mouse, and all at once', async () => {
    const C = 'steps-wd_camp';
    await page.evaluate(seed, [
      row(C, 'page', 'wd_camp', 2048, { title: 'Steps' }),
      task('c_1', C, 1024, 'Return the tent', { day: add(TODAY, -9) }),
      task('c_2', C, 2048, 'Pay the campsite', { day: add(TODAY, -16) }),
      task('c_3', C, 3072, 'Buy the stove', { day: add(TODAY, -20) }),
      task('c_4', C, 4096, 'Fold the tarp', { day: add(TODAY, -23) }),
    ]);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.started === '1');
    await week(page);
    if (!(await page.locator('.sf-path b', { hasText: 'All areas' }).count())) { await page.locator('.sf-path button').first().click(); await zoomedTo(page, 'All areas'); }
    await srow(page, 'Camping').locator('.sf-zoom').click();
    await zoomedTo(page, 'Camping');
    assert.equal(await page.locator('.sf-late').innerText(), '4 from past days');
    assert.equal(await srow(page, 'Return the tent').locator('.sf-pill.late').count(), 1);
    // A tap on the pill: its menu.
    await srow(page, 'Return the tent').locator('.sf-pill').click();
    const items = await page.locator('.pop-menu .pop-item').allInnerTexts();
    for (const w of ['Show it', 'Today', 'Tomorrow', 'Another time…', 'Take it off its day', 'Delete']) assert.ok(items.some((x) => x.startsWith(w)), w);
    assert.match(await page.locator('.pop-menu .pop-note').first().innerText(), /9 days ago/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/late-pill-menu.png` });
    await page.locator('.pop-menu .pop-item', { hasText: /^Today/ }).click();
    await page.waitForFunction(() => (document.querySelector('.sf-late')?.textContent || '') === '3 from past days');
    assert.equal((await get(page, 'c_1')).fields.task.day, TODAY);
    assert.equal(await srow(page, 'Return the tent').locator('.sf-pill.late').count(), 0);
    // Off its day.
    await srow(page, 'Pay the campsite').locator('.sf-pill').click();
    await page.locator('.pop-menu .pop-item', { hasText: 'Take it off its day' }).click();
    await page.waitForFunction(() => (document.querySelector('.sf-late')?.textContent || '') === '2 from past days');
    assert.equal((await get(page, 'c_2')).fields.task.day, null);
    // Delete with the mouse over it; Ctrl + Z brings it back.
    await page.evaluate(() => document.activeElement?.blur());
    await srow(page, 'Buy the stove').hover();
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => (document.querySelector('.sf-late')?.textContent || '') === '1 from past days');
    assert.ok((await get(page, 'c_3')).fields.trashed, 'in the Trash');
    await page.mouse.move(5, 5);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => (document.querySelector('.sf-late')?.textContent || '') === '2 from past days');
    // All at once: the button above the columns.
    await page.locator('.sf-late').click();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/late-all-menu.png` });
    await page.locator('.pop-menu .pop-item', { hasText: 'Move all 2 to today' }).waitFor();
    await page.locator('.pop-menu .pop-item', { hasText: 'Delete all 2' }).click();
    await page.locator('.ask-backdrop button', { hasText: 'Delete' }).click();
    await page.waitForFunction(() => !document.querySelector('.sf-late'));
    assert.ok((await get(page, 'c_3')).fields.trashed && (await get(page, 'c_4')).fields.trashed);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => (document.querySelector('.sf-late')?.textContent || '') === '2 from past days');
    await page.locator('.sf-late').click();
    await page.locator('.pop-menu .pop-item', { hasText: 'Move all 2 to today' }).click();
    await page.waitForFunction(() => !document.querySelector('.sf-late'));
    assert.equal((await get(page, 'c_4')).fields.task.day, TODAY);
    await page.locator('.sf-path button').first().click();
    assert.deepEqual(page.errors, []);
  });

  await check('A step marked for Elle is still mine: not faint, says Elle, deletes; Undo goes back through many deletes', async () => {
    const C = 'steps-wd_camp';
    await page.evaluate(seed, [
      task('e_1', C, 5120, 'Elle: answer the nine questions', { owner: 'Elle' }),
      task('e_2', C, 6144, 'Elle: decide on the payroll switch', { owner: 'Elle', day: add(TODAY, -5) }),
      task('e_3', C, 7168, 'Pack the lantern'),
    ]);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.started === '1');
    await week(page);
    if (!(await page.locator('.sf-path b', { hasText: 'Camping' }).count())) {
      if (!(await page.locator('.sf-path b', { hasText: 'All areas' }).count())) { await page.locator('.sf-path button').first().click(); await zoomedTo(page, 'All areas'); }
      await srow(page, 'Camping').locator('.sf-zoom').click();
      await zoomedTo(page, 'Camping');
    }
    const elle = srow(page, 'Elle: decide on the payroll');
    assert.equal(await elle.evaluate((r) => r.classList.contains('theirs')), false, 'not faint');
    assert.equal(await elle.locator('.sf-owner').innerText(), 'Elle');
    assert.equal(await elle.locator('.sf-ring').isDisabled(), false);
    // Three deletes, three Ctrl + Z's: all three come back, newest first.
    await page.evaluate(() => document.activeElement?.blur());
    for (const w of ['Elle: answer the nine', 'Elle: decide on the payroll', 'Pack the lantern']) {
      await srow(page, w).hover();
      await page.keyboard.press('Delete');
      await page.waitForFunction((t) => ![...document.querySelectorAll('#plan-sheet .sf-tx')].some((x) => x.textContent.startsWith(t)), w);
    }
    for (const id of ['e_1', 'e_2', 'e_3']) assert.ok((await get(page, id)).fields.trashed, `${id} in the Trash`);
    await page.mouse.move(5, 5);
    for (let n = 0; n < 3; n += 1) { await page.keyboard.press('Control+z'); await sleep(500); }
    await page.waitForFunction(() => ['Elle: answer the nine', 'Elle: decide on the payroll', 'Pack the lantern'].every((t) => [...document.querySelectorAll('#plan-sheet .sf-tx')].some((x) => x.textContent.startsWith(t))));
    for (const id of ['e_1', 'e_2', 'e_3']) assert.ok(!(await get(page, id)).fields.trashed, `${id} back`);
    // Make it mine, from the line menu.
    await srow(page, 'Elle: answer the nine').click({ button: 'right' });
    await page.locator('.pop-menu .pop-item', { hasText: 'Make it mine' }).click();
    await page.waitForFunction(() => !document.querySelector('#plan-sheet .sf-owner') || [...document.querySelectorAll('#plan-sheet .sf-owner')].length === 1);
    assert.equal((await get(page, 'e_1')).fields.task.owner ?? null, null);
    await page.locator('.sf-path button').first().click();
    assert.deepEqual(page.errors, []);
  });

  await check('A task added on the Week: Project… on its toast puts it in a project; the line menu moves it again, with Undo', async () => {
    await week(page);
    const box = page.locator(`#plan-sheet .pw-day[data-day="${OTHER}"] input[data-add="${OTHER}"]`);
    await box.click();
    await box.fill('Edit the gallery photos');
    await box.press('Enter');
    const toast = page.locator('.toast button', { hasText: 'Project…' });
    await toast.waitFor();
    const id = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('writing'); r.onsuccess = () => { const q = r.result.transaction('entries').objectStore('entries').getAll(); q.onsuccess = () => res(q.result.find((x) => x.text === 'Edit the gallery photos')?.id); }; }));
    assert.equal((await get(page, id)).parent_id, 'page-tasks');
    await toast.click();
    await page.locator('.pop-menu .pop-item', { hasText: 'Camping' }).waitFor();
    const notes = (await page.locator('.pop-menu .pop-note').allTextContents()).map((x) => x.trim());
    assert.ok(notes.includes('Filmmaking') && notes.includes('Personal'), notes.join('|'));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/project-menu.png` });
    await page.locator('.pop-menu .pop-item', { hasText: 'Camping' }).click();
    await page.waitForFunction(async (x) => true, id);
    await settle(page);
    assert.equal((await get(page, id)).parent_id, 'steps-wd_camp');
    assert.equal((await get(page, id)).fields.task.day, OTHER, 'keeps its day');
    // Picked on the Week (right-click, or hold on a phone): Project… on the bar.
    await page.locator(`#plan-sheet .pw-task[data-task="${id}"]`).click({ button: 'right' });
    await page.locator('.zm-movebar [data-mb="proj"]').click();
    await page.locator('.pop-menu .pop-item', { hasText: 'The Ninja Bunch' }).click();
    await settle(page);
    assert.equal((await get(page, id)).parent_id, 'steps-wd_nb');
    await page.mouse.move(5, 5);
    await page.keyboard.press('Control+z');
    await settle(page);
    assert.equal((await get(page, id)).parent_id, 'steps-wd_camp', 'Undo puts it back');
    await page.keyboard.press('Escape');
    assert.deepEqual(page.errors, []);
  });

  await check('One column: the days as a list on top, the shelf under them', async () => {
    await page.locator('[data-act="one-column"]').click();
    await settle(page);
    assert.ok(await page.locator('.pw-planner.one').count());
    const a = await page.locator('.pw-planner .pw-main').boundingBox();
    const b = await page.locator('.pw-planner .sf').boundingBox();
    assert.ok(b.y >= a.y + a.height - 2, 'shelf under the week');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/planner-one.png` });
    await page.locator('[data-act="one-column"]').click();
    await settle(page);
    assert.deepEqual(page.errors, []);
  });

  // ---------- Month: a calendar grid ----------
  await check('Month: a grid of whole weeks from Sunday; other months faint; today in the accent', async () => {
    await page.evaluate(() => localStorage.removeItem('ssZoom')); // the shelf at All areas
    await go(page, { view: 'plan', tab: 'ahead' });
    await page.waitForSelector('#plan-sheet .pm-grid');
    await settle(page);
    const n = await page.locator('#plan-sheet .pm-cell').count();
    assert.ok(n % 7 === 0 && n >= 28 && n <= 42, `${n} days`);
    assert.equal(await page.locator('#plan-sheet .pm-names span').first().innerText(), 'Sun');
    assert.equal(await page.locator('#plan-sheet .pm-cell.today').getAttribute('data-day'), TODAY);
    assert.ok(await page.locator('#plan-sheet .pm-cell.today .pw-task', { hasText: 'Call Dana' }).count());
    assert.ok(await page.locator('#plan-sheet .sf').count(), 'the same shelf under it');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/planner-month.png` });
  });

  await check('Month: a step dragged from the shelf onto a day; ‹ › go month to month', async () => {
    const other = await page.evaluate((t) => { const c = document.querySelector('#plan-sheet .pm-cell.today'); return (c.nextElementSibling?.matches('.pm-cell') ? c.nextElementSibling : c.previousElementSibling).dataset.day; }, TODAY);
    const was = page.viewportSize();
    await page.setViewportSize({ width: was.width, height: 1500 }); // grid and shelf both in sight, as on a big screen
    await settle(page);
    const row = page.locator('#plan-sheet .sf-row', { hasText: 'Headlamp for Arrow' }).first();
    await row.dragTo(page.locator(`#plan-sheet .pm-cell[data-day="${other}"]`), { targetPosition: { x: 40, y: 60 } });
    await settle(page);
    assert.equal((await get(page, 't_any')).fields.task.day, other);
    await page.setViewportSize(was);
    await page.locator('#plan-sheet [data-act="month-next"]').click();
    await page.waitForFunction(() => /-01$/.test(history.state?.week || ''));
    await page.locator('#plan-sheet [data-act="month-now"]').click();
    await page.waitForFunction(() => !history.state?.week);
    await page.waitForFunction((t) => document.querySelector('#plan-sheet .pm-cell.today')?.dataset.day === t, TODAY);
    await settle(page);
    assert.deepEqual(page.errors, []);
  });

  await check('Month: Add under the grid puts a line loose in the month', async () => {
    await page.waitForSelector('#plan-sheet .pm-any .pl-add input');
    const input = page.locator('#plan-sheet .pm-any .pl-add input');
    await input.fill('Plan the shoot days');
    await input.press('Enter');
    await page.waitForFunction(() => /Plan the shoot days/.test(document.querySelector('#plan-sheet .pm-any')?.textContent || ''));
    await go(page, { view: 'plan', tab: 'week' });
    await page.waitForSelector('#plan-sheet .pw-week');
    await settle(page);
  });

  // ---------- Part 3: area colours ----------
  await check('Colours: a task wears its area’s colour on its circle; pick an area’s colour from its menu', async () => {
    await page.evaluate(() => localStorage.removeItem('ssZoom'));
    await go(page, { view: 'plan', tab: 'week' });
    await page.waitForSelector('#plan-sheet .sf-cols');
    await settle(page);
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains('tc-circle')), 'Circle is the default');
    const ring = () => page.evaluate(() => { const t = [...document.querySelectorAll('#plan-sheet .pw-task')].find((x) => /Work out the family/.test(x.textContent)); return t && getComputedStyle(t.querySelector('.pw-ring')).borderTopColor; });
    assert.equal(await ring(), 'rgb(31, 111, 100)', 'Filmmaking’s colour');
    await page.locator('#plan-sheet .sf-ch', { hasText: 'Filmmaking' }).click({ button: 'right' });
    await page.locator('.pop-menu .pop-item', { hasText: 'Colour' }).click();
    await page.locator('.pop-menu .cp-sw[title="#D9822B"]').click();
    await page.waitForFunction(() => { const t = [...document.querySelectorAll('#plan-sheet .pw-task')].find((x) => /Work out the family/.test(x.textContent)); return t && getComputedStyle(t.querySelector('.pw-ring')).borderTopColor === 'rgb(217, 130, 43)'; });
    assert.equal((await get(page, 'area-filmmaking')).fields.color, '#D9822B');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/planner-colours.png` });
    await page.locator('.toast button', { hasText: 'Undo' }).click();
    await settle(page);
    assert.equal(await ring(), 'rgb(31, 111, 100)', 'Undo puts it back');
  });

  await check('Colours: Not in a project gets its own colour, Custom takes a hex', async () => {
    await page.locator('#plan-sheet [data-sf="loosecolour"]').click();
    await page.locator('.pop-menu .cp-custom input').fill('#e8e2d6');
    await page.locator('.pop-menu .cp-custom button').click();
    await settle(page);
    const c = await page.evaluate(() => { const t = [...document.querySelectorAll('#plan-sheet .pw-task')].find((x) => /Call Dana/.test(x.textContent)); return getComputedStyle(t.querySelector('.pw-ring')).borderTopColor; });
    assert.equal(c, 'rgb(232, 226, 214)');
    // Any colour: the hue strip, then a press at the square's top right corner, then Use.
    await page.locator('#plan-sheet .sf-ch', { hasText: 'Filmmaking' }).click({ button: 'right' });
    await page.locator('.pop-menu .pop-item', { hasText: 'Colour' }).click();
    assert.equal(await page.locator('.pop-menu .cp-more .cp-sw').count(), 24);
    await page.locator('.pop-menu .cp-hue').evaluate((r) => { r.value = '210'; r.dispatchEvent(new Event('input', { bubbles: true })); });
    const pad = await page.locator('.pop-menu .cp-pad').boundingBox();
    await page.mouse.move(pad.x + pad.width - 1, pad.y + 1);
    await page.mouse.down();
    await page.mouse.move(pad.x + pad.width * 0.6, pad.y + pad.height * 0.3, { steps: 4 });
    await page.mouse.up();
    const hex = await page.locator('.pop-menu .cp-custom input').inputValue();
    assert.match(hex, /^#[0-9A-F]{6}$/);
    assert.notEqual(hex, '#1F6F64');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/colour-picker.png` });
    await page.locator('.pop-menu .cp-custom button').click();
    await page.waitForFunction((h) => true, hex);
    await settle(page);
    assert.equal((await get(page, 'area-filmmaking')).fields.color, hex);
    await page.keyboard.press('Control+z');
    await settle(page);
    assert.equal((await get(page, 'area-filmmaking')).fields.color, '#1F6F64');
  });

  await check('Look panel: Colour on tasks (Edge) and Weeks start on (Monday)', async () => {
    await page.locator('.topbar [aria-label*="Look"], .topbar .aa-btn, #page-settings-btn').first().click().catch(() => {});
    if (!(await page.locator('.page-settings:not([hidden])').count())) await page.keyboard.press('Alt+KeyL');
    await page.waitForSelector('.page-settings:not([hidden]) .cp-styles');
    await page.locator('.page-settings .cp-opt', { hasText: 'Edge' }).click();
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains('tc-edge')));
    await page.locator('.page-settings .cp-opt', { hasText: 'Monday' }).click();
    await page.waitForFunction(() => document.querySelector('#plan-sheet .pw-day')?.querySelector('.pw-dn')?.textContent === 'Mon' || document.querySelector('#plan-sheet .pw-day .pw-dn')?.textContent === 'Today');
    assert.equal((await get(page, 'settings-plan'))?.fields.weekStart, 1);
    await page.locator('.page-settings .cp-opt', { hasText: 'Sunday' }).click();
    await page.locator('.page-settings .cp-opt', { hasText: 'Circle' }).click();
    await page.waitForFunction(() => /Sun|Today/.test(document.querySelector('#plan-sheet .pw-day .pw-dn')?.textContent || ''));
    await page.keyboard.press('Alt+KeyL');
    assert.deepEqual(page.errors, []);
  });

  // ---------- Part 4: everything zooms ----------
  await check('Zoom: a day’s header opens that day; the month’s name opens Month; its week opens Week', async () => {
    await go(page, { view: 'plan', tab: 'week' });
    await page.waitForSelector('#plan-sheet .pw-week');
    await settle(page);
    await page.locator(`#plan-sheet .pw-day[data-day="${OTHER}"] .pw-h`).click();
    await page.waitForFunction((d) => history.state?.day === d || document.querySelector('#plan-sheet')?.dataset.tab === 'day', OTHER);
    await page.keyboard.press('Alt+ArrowLeft');
    await page.waitForFunction(() => history.state?.tab === 'week');
    await page.waitForSelector('#plan-sheet .pw-month');
    await settle(page);
    await page.locator('#plan-sheet .pw-month').click();
    await page.waitForFunction(() => history.state?.tab === 'ahead');
    await page.waitForSelector('#plan-sheet .pm-grid');
    await settle(page);
    const wk = await page.locator('#plan-sheet .pm-wk').nth(2).getAttribute('data-week');
    await page.locator('#plan-sheet .pm-wk').nth(2).click();
    await page.waitForFunction((w) => history.state?.tab === 'week' && (history.state?.week === w || !history.state?.week), wk);
    await page.waitForSelector('#plan-sheet .pw-week');
    await settle(page);
    assert.deepEqual(page.errors, []);
  });

  await check('Zoom: Ctrl + click on an area in the shelf opens it in the Library', async () => {
    await page.evaluate(() => localStorage.removeItem('ssZoom'));
    await go(page, { view: 'plan', tab: 'week' });
    await page.waitForSelector('#plan-sheet .sf-cols');
    await settle(page);
    await page.locator('#plan-sheet .sf-ch', { hasText: 'Business' }).locator('.sf-zn').click({ modifiers: ['Control'] });
    await page.waitForFunction(() => history.state?.view === 'library' && history.state?.area === 'area-business');
    assert.deepEqual(page.errors, []);
    await go(page, { view: 'plan', tab: 'week' });
    await page.waitForSelector('#plan-sheet .pw-week');
    await settle(page);
  });

  // ---------- the phone ----------
  const phone = await open(undefined, { ...devices['Galaxy S9+'] });
  await check('Phone: split screen, a step held and slid up turns the week into strips', async () => {
    assert.ok(await phone.locator('.pw-planner.one').count());
    await srow(phone, 'The Ninja Bunch').locator('.sf-zoom').tap();
    await zoomedTo(phone, 'The Ninja Bunch');
    const r = srow(phone, 'Book the sound stage');
    await r.scrollIntoViewIfNeeded();
    const b = await r.locator('.sf-meta').boundingBox();
    const x = b.x - 10;
    const y = b.y + b.height / 2;
    const cdp = await phone.context().newCDPSession(phone);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    await touch('touchStart', [{ x, y }]);
    await sleep(600);
    await touch('touchMove', [{ x, y: y - 20 }]);
    await phone.waitForSelector('.pw-planner.strips');
    await sleep(200);
    assert.ok(await phone.locator('.pw-planner.strips').count(), 'strips while dragging from the shelf');
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/planner-phone-strips.png` });
    const strip = await phone.locator(`.pw-day[data-day="${OTHER2}"]`).boundingBox();
    await touch('touchMove', [{ x: strip.x + 40, y: strip.y + strip.height / 2 }]);
    await sleep(100);
    await touch('touchEnd', []);
    await settle(phone);
    assert.equal((await get(phone, 's_loose2')).fields.task.day, OTHER2);
    assert.equal(await phone.locator('.pw-planner.strips').count(), 0);
    assert.deepEqual(phone.errors, []);
  });
  await check('Phone: Month shows dots; a tap on a day goes into it', async () => {
    await go(phone, { view: 'plan', tab: 'ahead' });
    await phone.waitForSelector('#plan-sheet .pm-grid.dots');
    await settle(phone);
    assert.ok(await phone.locator('#plan-sheet .pm-cell.today .pm-dots i').count() >= 1);
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/planner-phone-month.png` });
    await phone.locator('#plan-sheet .pm-cell.today').tap();
    await phone.waitForFunction(() => history.state?.tab === 'day' || history.state?.tab === 'now' || history.state?.day);
    assert.deepEqual(phone.errors, []);
  });
} finally {
  await browser.close();
  server.kill();
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nPlanner: all good');
