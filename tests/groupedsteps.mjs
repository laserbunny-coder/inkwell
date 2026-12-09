// Grouped steps (Dec 2026): a project's Steps page is an outline. A circle is
// a step, no circle a heading, any depth; plain lines under a step are its
// notes (a chip); counts on the right. Steps is the first line of the
// project's home (▸ opens the outline in place, its name zooms in). Switching
// step and heading four ways, Ctrl + G to group, Ungroup, and Ctrl + Shift +
// Enter giving no day here.
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { withoutSync } from './nosync.mjs';
import { serve } from './kit.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 4341;
const server = await serve(PORT);
const URL = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS;

const now = Date.now();
const base = { title: '', text: '', content: null, tags: [], type: null, fields: {}, area_id: null, links: [], deleted: false, created_at: now - 20 * 864e5, updated_at: now - 2 * 36e5 };
const row = (id, kind, parent_id, sort, extra = {}) => ({ ...base, id, kind, parent_id, sort, ...extra });
const line = (id, parent, sort, text, fields = {}) => row(id, 'line', parent, sort, { text, content: [{ type: 'text', text }], fields: { done: false, ...fields } });
const task = (id, parent, sort, text, t = {}, done = false) => line(id, parent, sort, text, { done, box: true, task: { v: 1, day: null, est: null, done_at: done ? now - 864e5 : null, actual: null, log: [], run: null, order: sort, ...t } });
const S = 'steps-wd_nb';
const SEED = [
  row('wd_nb', 'world', null, 1, { title: 'The Ninja Bunch', area_id: 'area-filmmaking', fields: { shape: 'show' }, updated_at: now - 864e5 }),
  row('pr_reel2', 'project', 'wd_nb', 5, { title: 'Reel 2: Breakfast', fields: { type: 'screenplay', stage: 'Boarding', label: 'Reel' } }),
  row('pg_shots', 'page', 'pr_reel2', 1, { title: 'Shot list' }),
  row(S, 'page', 'wd_nb', 2048, { title: 'Steps' }),
  // A heading with steps under it.
  line('h_story', S, 1024, 'Story'),
  task('s_family', 'h_story', 1024, 'Work out the family and the bakery'),
  task('s_script', 'h_story', 2048, 'Find the script', {}, true),
  // A step with notes and steps under it.
  task('s_anime', S, 2048, 'Anime test 1'),
  line('n_1', 's_anime', 1024, 'Try two styles side by side'),
  line('n_2', 's_anime', 2048, 'Ask Elle which one'),
  task('s_sheet', 's_anime', 3072, 'Draw Kenji’s sheet'),
  task('s_bg', 's_anime', 4096, 'Paint the bakery background'),
  // Loose steps at the top level.
  task('s_loose1', S, 3072, 'Call the composer'),
  task('s_loose2', S, 4096, 'Book the sound stage'),
  // A step written on a piece's page.
  task('s_else', 'pg_shots', 1024, 'Star the stills for shot 3'),
  // A life project with nothing on its Steps page yet.
  row('wd_camp', 'world', null, 2, { title: 'Camping', area_id: 'area-personal', fields: { life: true } }),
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
async function open(viewport, extra = {}, rows = SEED) {
  const ctx = await browser.newContext({ colorScheme: 'dark', timezoneId: 'America/Los_Angeles', viewport, ...extra });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(URL);
  await page.waitForFunction(() => document.documentElement.dataset.started === '1');
  await page.evaluate(seed, rows);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.started === '1');
  return page;
}
const all = (p) => p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('writing');
  r.onsuccess = () => { const q = r.result.transaction('entries').objectStore('entries').getAll(); q.onsuccess = () => res(q.result); };
}));
const get = async (p, id) => (await all(p)).find((r) => r.id === id);
const go = (p, place) => p.evaluate((pl) => { history.pushState(pl, ''); dispatchEvent(new PopStateEvent('popstate', { state: pl })); }, place);
const home = async (p, id = 'wd_nb') => {
  await go(p, { view: 'world', id });
  await p.waitForFunction(() => document.documentElement.dataset.view === 'world' && document.querySelector('#wh-outline [data-part="steps"]'));
  await sleep(400);
};
const stepsPage = async (p, id = 'wd_nb') => {
  await go(p, { view: 'world', id, part: 'steps' });
  await p.waitForFunction((pid) => document.documentElement.dataset.view === 'notebook' && document.querySelector('.notebook.nb-steps') && document.querySelector('#nb-title')?.textContent === 'Steps' && history.state?.pageId === pid, `steps-${id}`);
  await sleep(400);
};
const li = (p, text) => p.locator('#outline-editor li', { has: p.locator(':scope > p', { hasText: text }) }).first();
// The caret at the end (or start) of a line's words.
const caretIn = (p, text, at = 'end') => p.evaluate(({ text, at }) => {
  const ed = window.__outline;
  let hit = null;
  ed.state.doc.descendants((n, pos) => { if (hit) return false; if (n.type.name === 'listItem' && n.firstChild.textContent === text) { hit = pos; return false; } return true; });
  const n = ed.state.doc.nodeAt(hit);
  ed.commands.focus();
  ed.commands.setTextSelection(at === 'end' ? hit + 1 + n.firstChild.nodeSize - 1 : hit + 2);
}, { text, at }).then(() => sleep(150));
const isTask = async (p, id) => !!(await get(p, id))?.fields?.task?.v;
const shot = async (p, name) => { if (SHOTS) { await sleep(250); await p.screenshot({ path: `${SHOTS}/${name}.png` }); } };

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed += 1; console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 8).join('\n     ')}`); }
}

try {
  const page = await open({ width: 1280, height: 900 });

  await check('Steps is the first line of the home, story world and life project alike', async () => {
    await home(page);
    const names = await page.locator('#wh-outline > li.wo-line > .wo-row > .wo-name').allInnerTexts();
    assert.equal(names[0], 'Steps');
    assert.ok(names.includes('Ideas'));
    assert.equal(await page.locator('#wh-outline [data-part="steps"] .wo-meta').innerText(), '6 open · 2 groups');
    await home(page, 'wd_camp');
    assert.equal((await page.locator('#wh-outline > li.wo-line > .wo-row > .wo-name').allInnerTexts())[0], 'Steps');
    assert.equal(await page.locator('#wh-outline [data-part="steps"] .wo-meta').innerText(), 'none yet');
  });

  await check('▸ opens the outline in place: headings, circles, counts, a notes chip', async () => {
    await home(page);
    await page.locator('#wh-outline [data-part="steps"] > .wo-row > .wo-tog').click();
    await page.waitForSelector('#wh-outline [data-part="steps"] .st-place');
    const box = page.locator('#wh-outline [data-part="steps"]');
    assert.deepEqual(await box.locator('.st-place > li > .st-pl-row > .st-pl-words').allInnerTexts(), ['Story', 'Work out the family and the bakery', 'Anime test 1', 'Draw Kenji’s sheet', 'Paint the bakery background', 'Call the composer', 'Book the sound stage']);
    assert.equal(await box.locator('.st-pl-head').count(), 1, 'Story is a heading');
    assert.equal(await box.locator('li[data-id="h_story"] > .st-pl-row .st-pl-count').innerText(), '1 of 2');
    assert.equal(await box.locator('li[data-id="s_anime"] > .st-pl-row .st-pl-notes').innerText(), '2 notes');
    assert.equal(await box.locator('li[data-id="s_anime"] > .st-pl-row .st-pl-count').innerText(), '0 of 2');
    await shot(page, 'home-steps-open');
    // Ticking one in place is the real task.
    await box.locator('li[data-id="s_loose1"] .st-pl-ring').click();
    await page.waitForFunction(() => !document.querySelector('#wh-outline [data-part="steps"] li[data-id="s_loose1"]'));
    assert.equal((await get(page, 's_loose1')).fields.done, true);
    // A click on its words writes in it on the Steps page.
    await box.locator('li[data-id="s_bg"] .st-pl-words').click();
    await page.waitForFunction(() => document.documentElement.dataset.view === 'notebook' && history.state?.pageId === 'steps-wd_nb');
  });

  await check('the Steps page: circles on steps, headings bold, notes in a chip, counts, done ones out of sight', async () => {
    await stepsPage(page);
    assert.equal(await li(page, 'Story').evaluate((el) => el.classList.contains('st-head')), true);
    assert.equal(await li(page, 'Anime test 1').evaluate((el) => el.classList.contains('st-step')), true);
    assert.equal(await li(page, 'Try two styles').isVisible(), false, 'notes fold into the chip');
    await li(page, 'Anime test 1').locator(':scope > p .st-notes').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#outline-editor li.st-note')].some((x) => x.offsetParent));
    assert.equal(await li(page, 'Try two styles').isVisible(), true);
    assert.equal(await li(page, 'Story').locator(':scope > p .st-count').innerText(), '1 of 2');
    assert.equal(await li(page, 'Find the script').isVisible(), false, 'done ones are hidden');
    assert.match(await page.locator('#nb-steps .st-showdone').innerText(), /Show done \(2\)/);
    await page.locator('#nb-steps .st-showdone').click();
    assert.equal(await li(page, 'Find the script').isVisible(), true);
    await page.locator('#nb-steps .st-showdone').click();
    // Written elsewhere: at the foot, under its page's name.
    await page.waitForSelector('#nb-steps-else .st-else-row');
    assert.equal(await page.locator('#nb-steps-else .st-else-title').innerText(), 'Shot list');
    await shot(page, 'steps-page');
  });

  await check('Enter makes a new step with no day; under a step’s notes, another note', async () => {
    await caretIn(page, 'Book the sound stage');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Hire a foley artist');
    await sleep(1500);
    const r = (await all(page)).find((x) => x.text === 'Hire a foley artist' && !x.deleted);
    if (process.env.DBG) console.log(JSON.stringify(r), await page.evaluate(() => JSON.stringify(window.__outline.getJSON()).slice(-600)));
    assert.ok(r?.fields?.task?.v, 'it is a task');
    assert.equal(r.fields.task.day, null, 'with no day');
    assert.equal(r.parent_id, S);
    await caretIn(page, 'Ask Elle which one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Elle prefers the second');
    await sleep(1500);
    const n = (await all(page)).find((x) => x.text === 'Elle prefers the second' && !x.deleted);
    assert.ok(!n.fields?.task, 'a note stays a plain line');
    assert.equal(n.parent_id, 's_anime');
  });

  await check('step ↔ heading: Ctrl + Shift + Enter (no day), Backspace at the start, the dashed circle, "[] "', async () => {
    await caretIn(page, 'Call the composer');
    await page.keyboard.press('Control+Shift+Enter');
    await sleep(700);
    assert.equal(await isTask(page, 's_loose1'), false, 'Ctrl + Shift + Enter: a heading');
    await page.keyboard.press('Control+Shift+Enter');
    await sleep(700);
    const t = (await get(page, 's_loose1')).fields.task;
    assert.ok(t?.v, 'and back to a step');
    assert.equal(t.day, null, 'with no day on the Steps page');
    // Backspace at the very start of a step's words drops its circle.
    await caretIn(page, 'Book the sound stage', 'start');
    await page.keyboard.press('Backspace');
    await sleep(700);
    assert.equal(await isTask(page, 's_loose2'), false);
    assert.equal((await get(page, 's_loose2')).text, 'Book the sound stage', 'nothing deleted');
    // The faint dashed circle on a heading makes it a step.
    await li(page, 'Book the sound stage').hover();
    await li(page, 'Book the sound stage').locator(':scope > .st-ghost').click();
    await sleep(700);
    assert.equal(await isTask(page, 's_loose2'), true);
    // "[] " at the start of a heading makes it a step.
    await caretIn(page, 'Story', 'start');
    await page.keyboard.type('[] ');
    await sleep(1500);
    assert.equal(await isTask(page, 'h_story'), true);
    assert.equal((await get(page, 'h_story')).fields.task.day, null);
    await caretIn(page, 'Story', 'start');
    await page.keyboard.press('Backspace');
    await sleep(700);
    assert.equal(await isTask(page, 'h_story'), false);
  });

  await check('Ctrl + G groups the picked lines under a new heading; Ungroup undoes it', async () => {
    await caretIn(page, 'Book the sound stage', 'start');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Control+g');
    await page.keyboard.type('Sound');
    await sleep(1500);
    const rows = await all(page);
    const head = rows.find((x) => x.text === 'Sound' && !x.deleted);
    assert.ok(head && !head.fields?.task, 'a heading');
    assert.equal(head.parent_id, S);
    assert.equal((await get(page, 's_loose2')).parent_id, head.id);
    assert.equal(rows.find((x) => x.text === 'Hire a foley artist' && !x.deleted).parent_id, head.id);
    await shot(page, 'steps-grouped');
    // Ungroup from the line menu (a right-click on a line you're not typing in).
    await caretIn(page, 'Story');
    await li(page, 'Sound').locator(':scope > p').click({ button: 'right' });
    await page.waitForSelector('.handle-menu');
    await shot(page, 'steps-menu');
    await page.locator('.handle-menu button', { hasText: 'Ungroup' }).first().click();
    await sleep(1500);
    assert.equal((await get(page, 's_loose2')).parent_id, S);
    assert.ok((await get(page, head.id))?.deleted !== false || !(await get(page, head.id)), 'the heading goes');
  });

  await check('Backspace on an emptied heading: its lines take its place', async () => {
    await caretIn(page, 'Book the sound stage', 'start');
    await page.keyboard.press('Control+g');
    await sleep(1500);
    assert.notEqual((await get(page, 's_loose2')).parent_id, S);
    await page.keyboard.press('Backspace');
    await sleep(1500);
    assert.equal((await get(page, 's_loose2')).parent_id, S);
  });

  await check('Side by side: the top groups as columns; the choice is kept on this device', async () => {
    await page.locator('#nb-steps .st-faces button[data-face="side"]').click();
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#outline-editor .ProseMirror > ul')).display), 'grid');
    await shot(page, 'steps-side');
    assert.equal(await page.evaluate(() => localStorage.getItem('stepsFace')), '"side"');
    await page.locator('#nb-steps .st-faces button[data-face="outline"]').click();
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector('#outline-editor .ProseMirror > ul')).display), 'grid');
  });

  assert.deepEqual(page.errors, []);

  const phone = await open({ width: 412, height: 915 }, { hasTouch: true, isMobile: true });
  await check('phone: Steps first on the home, the outline in place fits, a double tap zooms in', async () => {
    await home(phone);
    await phone.locator('#wh-outline [data-part="steps"] > .wo-row > .wo-tog').tap();
    await phone.waitForSelector('#wh-outline [data-part="steps"] .st-place');
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(wide <= 0, `sideways by ${wide}px`);
    await shot(phone, 'phone-home-steps');
    const w = phone.locator('#wh-outline li[data-id="s_anime"] > .st-pl-row .st-pl-words');
    await w.tap();
    await sleep(80);
    await w.tap();
    await phone.waitForFunction(() => document.documentElement.dataset.view === 'notebook' && history.state?.zoom === 's_anime');
  });

  await check('phone: ○ / H and Group above the keyboard; the hold menu has the step items', async () => {
    await stepsPage(phone);
    await caretIn(phone, 'Book the sound stage');
    // The row shows above the phone's keyboard; here its buttons are pressed as a tap does.
    const press = (what) => phone.evaluate((what) => {
      const bar = document.querySelector('.outline-bar');
      bar.hidden = false;
      const b = bar.querySelector(`[data-do="${what}"]`);
      const shown = getComputedStyle(b).display !== 'none';
      const r = b.getBoundingClientRect();
      for (const type of ['pointerdown', 'pointerup']) b.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: r.x + 2, clientY: r.y + 2 }));
      return shown;
    }, what);
    assert.equal(await press('step'), true, '○ / H shows on a Steps page');
    await sleep(700);
    assert.equal(await isTask(phone, 's_loose2'), false);
    await press('step');
    await sleep(700);
    assert.equal(await isTask(phone, 's_loose2'), true);
    await caretIn(phone, 'Book the sound stage');
    assert.equal(await press('group'), true, 'Group shows on a Steps page');
    await sleep(1200);
    assert.notEqual((await get(phone, 's_loose2')).parent_id, S);
    await phone.keyboard.type('Booking');
    await shot(phone, 'phone-steps-page');
    assert.deepEqual(phone.errors, []);
  });

  // ---------- Part 2: the group shows wherever a step goes ----------
  const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const SEED2 = SEED.map((r) => (r.id === 's_family' || r.id === 's_sheet' ? { ...r, fields: { ...r.fields, task: { ...r.fields.task, day: TODAY } } } : r));
  const p2 = await open({ width: 1280, height: 900 }, {}, SEED2);

  await check('Part 2: Next step follows the outline and shows its group', async () => {
    await home(p2);
    await p2.waitForSelector('#wh-next-step .wt-trail');
    const t = await p2.locator('#wh-next-step').innerText();
    assert.match(t, /Work out the family and the bakery/);
    assert.equal(await p2.locator('#wh-next-step .wt-trail').innerText(), 'Story');
    await shot(p2, 'next-step-trail');
  });

  await check('Part 2: Today rows say the group after the project', async () => {
    await go(p2, { view: 'plan', tab: 'day' });
    await p2.waitForSelector('.pl-task[data-task="s_family"] .pl-place', { state: 'attached' });
    assert.equal(await p2.locator('.pl-task[data-task="s_family"] .pl-place').first().textContent(), 'The Ninja Bunch › Story');
    assert.equal(await p2.locator('.pl-task[data-task="s_sheet"] .pl-place').first().textContent(), 'The Ninja Bunch › Anime test 1');
    await shot(p2, 'today-crumbs');
  });

  await check('Part 2: Week’s Not planned lists by project, groups folded with counts', async () => {
    await go(p2, { view: 'plan', tab: 'week' });
    await p2.waitForSelector('.pw-np .pw-np-fold');
    const np = p2.locator('.pw-np');
    assert.ok((await np.locator('.pw-np-g').allInnerTexts()).includes('The Ninja Bunch'));
    const fold = np.locator('.pw-np-fold', { hasText: 'Anime test 1' });
    assert.equal(await fold.locator('.pw-np-n').innerText(), '1');
    assert.ok(!(await np.locator('.pw-t').allInnerTexts()).some((x) => /bakery background/.test(x)), 'folded at first');
    assert.ok((await np.locator('.pw-t').allInnerTexts()).some((x) => /Call the composer/.test(x)), 'loose steps show');
    await fold.click();
    await p2.waitForFunction(() => [...document.querySelectorAll('.pw-np .in-group')].some((x) => /bakery background/.test(x.textContent)));
    await shot(p2, 'week-not-planned-groups');
  });

  await check('Part 2: the Not planned shelf groups the same way', async () => {
    await p2.evaluate(() => window.__plan.shelf.toggle());
    await p2.waitForSelector('.zm-shelf:not([hidden]) .zm-shelf-g');
    assert.ok((await p2.locator('.zm-shelf-g').allInnerTexts()).includes('The Ninja Bunch'));
    const f = p2.locator('.zm-shelf-fold', { hasText: 'Anime test 1' });
    assert.equal(await f.locator('.zm-shelf-n').innerText(), '1');
    assert.deepEqual(p2.errors, []);
  });
} finally {
  await browser.close();
  server.kill();
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nGrouped steps: all good');
