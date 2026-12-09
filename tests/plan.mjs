// Today with tasks. A task is an ordinary line with a day; the plan on top of
// a day's page gathers them, Week shows seven days and the tray, Pace looks
// back at planned against real.
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { withoutSync } from './nosync.mjs';
import { serve } from './kit.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 4264;
const server = await serve(PORT);
const URL = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS;
const NOW = '2026-11-09T14:04:00-08:00'; // a Monday

// The switch is lit at the very end of a move: wait for it rather than read it at once.
const TAB = { Today: 'day', Day: 'calday', Week: 'week', Month: 'ahead' };
// Calendar, then a zoom (Week, Pace…), the way a click gets there.
// A stop on the ruler (the zoom): Week is { view: 'plan', tab: 'week' }.
const zoomTo = async (p, label) => {
  const pl = { view: 'plan', tab: TAB[label] };
  await p.evaluate((x) => { history.pushState(x, ''); dispatchEvent(new PopStateEvent('popstate', { state: x })); }, pl);
  await p.waitForFunction((x) => document.documentElement.dataset.view === 'plan' && document.querySelector('#plan-sheet')?.dataset.tab === x.tab, pl);
};
const lit = (p, sel, text) => p.waitForFunction(([s, t]) => document.querySelector(s)?.innerText.trim() === t, [sel, text]);

const browser = withoutSync(await chromium.launch());
async function open(viewport, extra = {}) {
  const ctx = await browser.newContext({ colorScheme: 'dark', timezoneId: 'America/Los_Angeles', viewport, ...extra });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('planRest') === null) localStorage.setItem('planRest', '1'); } catch { /* no storage */ } }); // the rest of Plan shown, as before its line
  await ctx.addInitScript(() => { try { localStorage.setItem('weekStart', '1'); } catch { /* no storage */ } }); // these weeks start on Monday (the setting; Sunday is the default)
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(URL);
  await page.waitForFunction(() => document.documentElement.dataset.started === '1');
  return page;
}
const all = (p) => p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('writing');
  r.onsuccess = () => { const q = r.result.transaction('entries').objectStore('entries').getAll(); q.onsuccess = () => res(q.result); };
}));
const tasks = async (p) => (await all(p)).filter((r) => r.fields?.task && !r.deleted);
const taskNamed = async (p, text) => (await tasks(p)).find((r) => r.text === text);
const viewOf = (p) => p.evaluate(() => document.documentElement.dataset.view || 'write');
const still = (p) => p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
// Today, Tomorrow and the rest of the times are in the When picker (from "When…" in the menu).
const WHEN = { Today: 'Today', Tomorrow: 'Tomorrow', 'Not on a day yet': 'Not planned' };
const pick = async (p, label) => {
  if (WHEN[label]) {
    // A step's label opens the picker straight away; a menu has "When…".
    await p.waitForSelector('.when-pick, .pop-menu');
    if (!(await p.locator('.when-pick').count())) await p.locator('.pop-menu .pop-item', { hasText: 'When' }).first().click();
    await p.waitForSelector('.when-pick');
    await p.locator('.when-pick .wp-opt', { hasText: WHEN[label] }).first().click();
  } else await p.locator('.pop-menu .pop-item', { hasText: label }).first().click();
  await sleep(300);
};
const words = (p, root = '#plan-sheet') => p.locator(`${root} .pl-task .pl-words`).allTextContents();
// Only the ones still to do (a done one stays at its place among them).
const todo = (p, root = '#plan-sheet') => p.locator(`${root} .pl-task:not(.done) .pl-words`).allTextContents();
const row = (p, text) => p.locator('#plan-sheet .pl-task', { hasText: text });
// Today's list (the day's List face), where the plan is (Nov 28 2026: the
// Page face has no plan block any more).
const today = async (p) => {
  await zoomTo(p, 'Today');
  await still(p);
  await sleep(300);
};
// Today's page (the day's Page face): the lines, no plan.
const dayPage = async (p) => {
  await p.evaluate(() => { const d = new Date(); const day = `day-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; history.pushState({ view: 'notebook', pageId: day }, ''); dispatchEvent(new PopStateEvent('popstate', { state: { view: 'notebook', pageId: day } })); });
  await p.waitForFunction(() => document.documentElement.dataset.view === 'notebook' && /^day-/.test(history.state?.pageId || ''));
  await still(p);
  await sleep(300);
};
const add = async (p, text, box = '#plan-sheet input[data-add]') => {
  const input = p.locator(box).first();
  await input.fill(text);
  await input.press('Enter');
  await sleep(350);
};

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed += 1; console.log(`FAIL ${name}\n     ${e.message}`); }
}

try {
  const page = await open({ width: 1440, height: 900 });
  await today(page);

  await check('a day’s List has the plan; its Page has none', async () => {
    await dayPage(page);
    assert.equal(await page.locator('#plan .pl-task, #plan input[data-add]').count(), 0, 'no plan block on the Page face');
    assert.ok(await page.locator('#plan').isHidden());
    await today(page);
    assert.ok(await page.locator('#plan-sheet').isVisible());
    assert.equal(await page.locator('#plan-sheet .pl-label').innerText(), 'PLAN');
    assert.equal(await page.locator('#plan-sheet input[data-add]').getAttribute('placeholder'), 'Add a task');
  });

  await check('a task typed into the plan lands on today, on the Tasks page', async () => {
    // The very same box stays (a phone keyboard closes if the focused box is swapped for a new one).
    await page.evaluate(() => { document.querySelector('#plan-sheet input[data-add]').__kept = true; });
    assert.equal(await page.locator('#plan-sheet input[data-add]').getAttribute('enterkeyhint'), 'enter', 'a phone keyboard shows Enter, not Done');
    await add(page, 'Call Dana about the storyboards 30m');
    await add(page, 'Board Reel 2 1h 30m');
    await add(page, 'Order the storage drive');
    assert.equal(await page.evaluate(() => document.activeElement?.__kept === true), true, 'the same box, still with the caret');
    assert.deepEqual(await words(page), ['Call Dana about the storyboards', 'Board Reel 2', 'Order the storage drive']);
    assert.ok(await row(page, 'Call Dana').evaluate((el) => el.classList.contains('next')), 'the first one is what’s next');
    const t = await taskNamed(page, 'Call Dana about the storyboards');
    assert.equal(t.kind, 'line');
    assert.equal(t.parent_id, 'page-tasks', 'it lives on the Tasks page');
    assert.equal(t.fields.task.day, '2026-11-09');
    assert.equal(t.fields.box, true);
    const home = (await all(page)).find((r) => r.id === 'page-tasks');
    assert.equal(home.title, 'Tasks');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.add), '2026-11-09', 'the caret stays in the box for the next one');
  });

  await check('ticking a task just ticks it; unticking brings it back', async () => {
    await row(page, 'Call Dana').locator('.pl-check').click();
    await sleep(350);
    assert.equal(await page.locator('#plan-sheet .pl-took').count(), 0, 'no “how long did it take?”');
    assert.ok((await taskNamed(page, 'Call Dana about the storyboards')).fields.task.done_at > 0);
    assert.deepEqual(await words(page), ['Call Dana about the storyboards', 'Board Reel 2', 'Order the storage drive'], 'done stays where it was');
    await row(page, 'Call Dana').locator('.pl-check').click();
    await sleep(350);
    const t = await taskNamed(page, 'Call Dana about the storyboards');
    assert.equal(t.fields.done, false);
    assert.equal(t.fields.task.done_at, null);
    assert.ok(!(await row(page, 'Call Dana').evaluate((el) => el.classList.contains('done'))));
    await row(page, 'Call Dana').locator('.pl-check').click();
    await sleep(350);
  });

  await check('Ctrl + Shift + Enter makes any line a task where it’s written, with a quiet label after its words', async () => {
    await dayPage(page);
    // The page starts with its Journal line: write beside it, not under it.
    await page.locator('#outline-editor').click();
    await page.keyboard.type('Email the storyboard notes');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Control+Shift+Enter');
    await sleep(600);
    const li = page.locator('#outline-editor li', { hasText: 'Email the storyboard notes' });
    assert.equal(await li.locator('.task-chip').innerText(), 'Today');
    assert.equal(await li.locator('.line-box').count(), 1, 'it has a box to tick');
    const t = await taskNamed(page, 'Email the storyboard notes');
    assert.equal(t.parent_id, 'day-2026-11-09', 'it stays where it was written');
    assert.equal(t.fields.task.day, '2026-11-09');
    // The words are still ordinary words.
    await page.keyboard.type(' to Dana');
    await sleep(700);
    assert.equal((await taskNamed(page, 'Email the storyboard notes to Dana')).fields.task.day, '2026-11-09');
    await today(page);
    assert.ok((await words(page)).includes('Email the storyboard notes to Dana'), 'and it’s on the plan');
    assert.equal(await row(page, 'Email the storyboard notes').locator('.pl-place').count(), 0, 'no “where” for a line on today’s own page');
  });

  await check('ticking its box on the page ticks it on the plan, and the other way round', async () => {
    await dayPage(page);
    const li = page.locator('#outline-editor li', { hasText: 'Email the storyboard notes to Dana' });
    await li.locator('.line-box').click();
    await sleep(800);
    let t = await taskNamed(page, 'Email the storyboard notes to Dana');
    assert.equal(t.fields.done, true);
    assert.ok(t.fields.task.done_at > 0, 'done on the page says when, too');
    assert.equal(await li.locator('.task-chip').innerText(), 'Done');
    await today(page);
    assert.ok(await row(page, 'Email the storyboard notes').evaluate((el) => el.classList.contains('done')));
    await row(page, 'Email the storyboard notes').locator('.pl-check').click();
    await sleep(800);
    t = await taskNamed(page, 'Email the storyboard notes to Dana');
    assert.equal(t.fields.done, false);
    await dayPage(page);
    assert.equal(await li.locator('.line-box').getAttribute('aria-checked'), 'false');
    assert.equal(await li.locator('.task-chip').innerText(), 'Today');
  });

  await check('the label on the page opens the same menu: Tomorrow takes it off today’s plan', async () => {
    const li = page.locator('#outline-editor li', { hasText: 'Email the storyboard notes to Dana' });
    await li.locator('.task-chip').click();
    await sleep(300);
    await pick(page, 'Tomorrow');
    await sleep(400);
    assert.equal(await li.locator('.task-chip').innerText(), 'Tomorrow');
    assert.equal((await taskNamed(page, 'Email the storyboard notes to Dana')).fields.task.day, '2026-11-10');
    await today(page);
    assert.ok(!(await words(page)).includes('Email the storyboard notes to Dana'));
  });

  await check('a click on a task’s words changes them in place', async () => {
    await row(page, 'Order the storage drive').locator('.pl-words').click();
    const input = page.locator('#plan-sheet .pl-rename');
    await input.fill('Order the 8 TB storage drive');
    await input.press('Enter');
    await sleep(400);
    assert.ok((await words(page)).includes('Order the 8 TB storage drive'));
    const t = await taskNamed(page, 'Order the 8 TB storage drive');
    assert.deepEqual(t.content, [{ type: 'text', text: 'Order the 8 TB storage drive' }]);
    assert.equal(t.fields.task.day, '2026-11-09', 'the rest of the task is as it was');
    await sleep(400);
    assert.equal(await page.locator('.pane').count(), 0, 'a click doesn’t open it as well');
  });

  await check('no six dots (one way everywhere); Alt + Up and Alt + Down move a task with the keyboard', async () => {
    const r = row(page, 'Order the 8 TB');
    const op = () => r.locator('.pl-grip').evaluate((g) => getComputedStyle(g).opacity);
    await page.mouse.move(5, 5);
    await sleep(200);
    assert.equal(await op(), '0');
    await r.hover();
    await sleep(200);
    assert.equal(await op(), '0', 'none under the pointer either');
    // Done ones move like open ones (Nov 27 2026), so they have the same hidden grip.
    assert.equal(await row(page, 'Call Dana').locator('.pl-grip').count(), 1, 'a done task moves too');
    assert.deepEqual((await todo(page)).slice(0, 2), ['Board Reel 2', 'Order the 8 TB storage drive']);
    await r.locator('.pl-words').focus();
    // One press, one place: a done one counts as a place (Nov 27 2026).
    const before = await words(page);
    const at = before.indexOf('Order the 8 TB storage drive');
    await page.keyboard.press('Alt+ArrowUp');
    await page.waitForFunction((n) => [...document.querySelectorAll('#plan-sheet .pl-task .pl-words')].map((x) => x.textContent)[n] === 'Order the 8 TB storage drive', at - 1);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Order the 8 TB storage drive', 'the keyboard stays on it');
    for (let k = at - 1; k > 0; k -= 1) { await page.keyboard.press('Alt+ArrowUp'); await sleep(350); }
    assert.equal((await words(page))[0], 'Order the 8 TB storage drive', 'to the very top');
    await page.keyboard.press('Alt+ArrowUp');
    await sleep(300);
    assert.equal((await words(page))[0], 'Order the 8 TB storage drive', 'and no further');
    for (let k = 0; k < at; k += 1) { await page.keyboard.press('Alt+ArrowDown'); await sleep(350); }
    await page.waitForFunction(() => document.querySelector('#plan-sheet .pl-task:not(.done) .pl-words')?.textContent === 'Board Reel 2');
    assert.equal((await taskNamed(page, 'Board Reel 2')).fields.task.order < (await taskNamed(page, 'Order the 8 TB storage drive')).fields.task.order, true, 'the order is saved');
  });

  await check('a click on a task zooms into it (Now), Alt + Left goes back out to the day’s list, Ctrl + click opens it beside', async () => {
    // Today as an outline (Nov 25 2026): a click on the words takes the cursor, a double-click zooms in.
    await row(page, 'Order the 8 TB').locator('.pl-words').dblclick();
    await page.waitForFunction(() => document.documentElement.dataset.view === 'notebook' && /Order the 8 TB/.test((window.__plan.items || []).find((i) => i.row.id === history.state?.zoom)?.row.text || ''));
    assert.equal(await page.locator('.pane-frame').count(), 0, 'nothing opened beside');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Alt+ArrowLeft');
    // Out to the day: the face he came from (here, the day's list).
    await page.waitForFunction(() => document.querySelectorAll('#plan-sheet .pl-task').length >= 2);
    await row(page, 'Order the 8 TB').locator('.pl-words').click({ modifiers: ['Control'] });
    await page.waitForFunction(() => {
      const d = [...document.querySelectorAll('.pane-frame')].at(-1)?.contentDocument;
      return d?.documentElement?.dataset.started === '1' && /Order the 8 TB/.test(d.querySelector('#outline-editor li.zoom-root')?.textContent || '');
    }, null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.view === 'plan' && document.querySelector('#plan-sheet')?.dataset.tab), 'day', 'the main view stays on the day');
    await page.evaluate(() => window.__panes.closeAll());
    await page.waitForFunction(() => !document.querySelector('.pane'));
  });

  await check('dragging a task up changes the day’s order, and it holds after a reload', async () => {
    assert.deepEqual((await todo(page)).slice(0, 2), ['Board Reel 2', 'Order the 8 TB storage drive']);
    await row(page, 'Order the 8 TB').dragTo(row(page, 'Board Reel 2'), { targetPosition: { x: 200, y: 4 } });
    await sleep(500);
    assert.deepEqual((await todo(page)).slice(0, 2), ['Order the 8 TB storage drive', 'Board Reel 2']);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.started === '1');
    await today(page);
    assert.deepEqual((await todo(page)).slice(0, 2), ['Order the 8 TB storage drive', 'Board Reel 2']);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-day.png` });
  });

  await check('the ⋯ menu: “Open it where it’s written” goes to the Tasks page, which has no plan of its own', async () => {
    await row(page, 'Board Reel 2').hover();
    await row(page, 'Board Reel 2').locator('.pl-words').click({ button: 'right' }); // the menu: a right-click on the dots
    await sleep(250);
    await pick(page, 'Open it where it’s written');
    await page.waitForFunction(() => document.querySelector('#nb-title')?.textContent === 'Tasks');
    await sleep(400);
    assert.ok(await page.locator('#plan-sheet').isHidden());
    const li = page.locator('#outline-editor li', { hasText: 'Board Reel 2' });
    assert.equal(await li.locator('.task-chip').innerText(), 'Today');
    await today(page);
    assert.ok(await page.locator('#plan-sheet').isVisible());
  });

  await check('Week: seven days from Monday, today’s tasks under today', async () => {
    await zoomTo(page, 'Week');
    await still(page);
    await sleep(300);
    assert.equal(await page.locator('#plan-sheet h1').innerText(), 'November 2026');
    assert.equal(await page.locator('#plan-sheet .pw-wkno').innerText(), 'Week 46');
    assert.equal(await page.locator('.pw-day').count(), 7);
    assert.equal(await page.locator('.pw-day').first().getAttribute('data-day'), '2026-11-09');
    // A done one keeps its place in the day's order, as on Today's list.
    assert.deepEqual(await page.locator('.pw-day.today .pw-t').allInnerTexts(), ['Call Dana about the storyboards', 'Order the 8 TB storage drive', 'Board Reel 2']);
    assert.deepEqual(await page.locator('.pw-day[data-day="2026-11-10"] .pw-t').allInnerTexts(), ['Email the storyboard notes to Dana']);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-week.png` });
  });

  await check('Week: drag a task to another day, or to “Not on a day yet”', async () => {
    await page.locator('.pw-task', { hasText: 'Board Reel 2' }).dragTo(page.locator('.pw-day[data-day="2026-11-11"]'), { targetPosition: { x: 40, y: 120 } });
    await sleep(500);
    assert.deepEqual(await page.locator('.pw-day[data-day="2026-11-11"] .pw-t').allInnerTexts(), ['Board Reel 2']);
    assert.equal((await taskNamed(page, 'Board Reel 2')).fields.task.day, '2026-11-11');
    await page.locator('.pw-task', { hasText: 'Order the 8 TB' }).dragTo(page.locator('.pw-tray'));
    await sleep(500);
    assert.deepEqual(await page.locator('.pw-tray .pw-t').allInnerTexts(), ['Order the 8 TB storage drive']);
    assert.equal((await taskNamed(page, 'Order the 8 TB storage drive')).fields.task.day, null);
  });

  await check('Week: add straight to a day or to the tray; Alt + W moves a task', async () => {
    await add(page, 'Film the tumbling class', '.pw-day[data-day="2026-11-13"] input[data-add]');
    assert.deepEqual(await page.locator('.pw-day[data-day="2026-11-13"] .pw-t').allInnerTexts(), ['Film the tumbling class']);
    await add(page, 'Headlamp for Arrow', '.pw-tray input[data-add]');
    assert.deepEqual(await page.locator('.pw-tray .pw-t').allInnerTexts(), ['Order the 8 TB storage drive', 'Headlamp for Arrow']);
    // In the zoom a click opens the task and a right-click picks it; Alt + W asks when.
    await page.locator('.pw-task', { hasText: 'Headlamp for Arrow' }).focus();
    await page.keyboard.press('Alt+w');
    await sleep(250);
    await pick(page, 'Today');
    await sleep(300);
    assert.ok((await page.locator('.pw-day.today .pw-t').allInnerTexts()).includes('Headlamp for Arrow'));
  });

  await check('Week: drag a task onto another day at a place, and up or down within its day', async () => {
    const open = () => page.locator('.pw-day.today .pw-task:not(.done) .pw-t').allInnerTexts();
    assert.deepEqual(await open(), ['Headlamp for Arrow']);
    await page.locator('.pw-task', { hasText: 'Film the tumbling class' }).dragTo(page.locator('.pw-task', { hasText: 'Headlamp for Arrow' }), { targetPosition: { x: 20, y: 2 } });
    await sleep(500);
    assert.deepEqual(await open(), ['Film the tumbling class', 'Headlamp for Arrow']);
    await page.locator('.pw-task', { hasText: 'Headlamp for Arrow' }).dragTo(page.locator('.pw-task', { hasText: 'Film the tumbling class' }), { targetPosition: { x: 20, y: 2 } });
    await sleep(500);
    assert.deepEqual(await open(), ['Headlamp for Arrow', 'Film the tumbling class']);
    assert.deepEqual((await tasks(page)).filter((r) => r.fields.task.day === '2026-11-09' && !r.fields.done).sort((x, y) => x.fields.task.order - y.fields.task.order).map((r) => r.text), ['Headlamp for Arrow', 'Film the tumbling class']);
  });

  await check('Week: the steps shelf sits under the week; drag onto it and from it onto a day, at a place', async () => {
    const box = await page.locator('#plan-sheet .sf').boundingBox();
    const grid = await page.locator('.pw-week').boundingBox();
    assert.ok(box.y >= grid.y + grid.height - 1, 'under the week');
    await page.locator('.pw-task', { hasText: 'Film the tumbling class' }).dragTo(page.locator('#plan-sheet .sf-bar'));
    await sleep(500);
    const t = (await taskNamed(page, 'Film the tumbling class')).fields.task;
    assert.equal(t.day, null);
    assert.equal(t.span, null);
    // It's on the Tasks page, so it's in "Not in a project".
    const row = page.locator('#plan-sheet .sf-row', { hasText: 'Film the tumbling class' });
    assert.equal(await row.count(), 1);
    const h = await page.locator('.pw-task', { hasText: 'Headlamp for Arrow' }).boundingBox();
    await row.dragTo(page.locator('.pw-task', { hasText: 'Headlamp for Arrow' }), { targetPosition: { x: 20, y: h.height - 2 } });
    await sleep(500);
    assert.deepEqual(await page.locator('.pw-day.today .pw-task:not(.done) .pw-t').allInnerTexts(), ['Headlamp for Arrow', 'Film the tumbling class']);
    assert.equal((await taskNamed(page, 'Film the tumbling class')).fields.task.day, '2026-11-09');
    // It stays in the shelf, with its day.
    assert.equal(await row.locator('.sf-pill').innerText(), 'Mon 9');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-week-np.png` });
    // And back to Friday, where it was.
    await page.locator('.pw-task', { hasText: 'Film the tumbling class' }).dragTo(page.locator('.pw-day[data-day="2026-11-13"]'), { targetPosition: { x: 40, y: 60 } });
    await sleep(500);
    assert.equal((await taskNamed(page, 'Film the tumbling class')).fields.task.day, '2026-11-13');
  });

  await check('Week: the week after and back; a click on a date opens that day with its plan', async () => {
    await page.locator('#plan-sheet [data-act="week-next"]').click();
    await sleep(500);
    assert.equal(await page.locator('#plan-sheet .pw-wkno').innerText(), 'Week 47');
    assert.equal(await page.locator('.pw-day').first().getAttribute('data-day'), '2026-11-16');
    await page.locator('#plan-sheet [data-act="week-now"]').click();
    await sleep(500);
    assert.equal(await page.locator('#plan-sheet .pw-wkno').innerText(), 'Week 46');
    await page.locator('.pw-day[data-day="2026-11-11"] .pw-h').click();
    // The zoom goes in to that day's list.
    await page.waitForFunction(() => document.querySelector('#plan-sheet')?.dataset.tab === 'day' && history.state?.day === '2026-11-11');
    await still(page);
    await sleep(400);
    assert.match(await page.locator('#plan-sheet h1').innerText(), /Wednesday|November 11/);
    assert.deepEqual(await words(page, '#plan-sheet'), ['Board Reel 2']);
    assert.equal(await page.locator('#plan-sheet .pl-task', { hasText: 'Board Reel 2' }).evaluate((el) => el.classList.contains('next')), false, '“next” is only for today');
  });

  await check('the next morning, what’s still open waits at the top of today’s plan, marked with its day', async () => {
    await page.clock.setFixedTime(new Date('2026-11-10T08:30:00-08:00'));
    await today(page);
    await sleep(600);
    assert.match(await page.locator('#plan-sheet .zm-title').innerText(), /Tuesday, November 10/);
    const list = await words(page);
    // What's left from yesterday waits on one quiet line on top; a click on ▸ shows it.
    assert.deepEqual(list, ['Email the storyboard notes to Dana']);
    assert.match(await page.locator('#plan-sheet .pl-early-n').innerText(), /^1 left from earlier days/);
    await page.locator('#plan-sheet .pl-early-tri').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#plan-sheet .pl-task.carried .pl-words')].some((w) => w.textContent === 'Headlamp for Arrow'));
    await page.locator('#plan-sheet .pl-early-tri').click();
    // Yesterday's page still shows what was done that day.
    await page.locator('#plan-sheet [data-act="day-prev"]').click();
    await sleep(600);
    assert.deepEqual(await page.locator('#plan-sheet .pl-task.done .pl-words').allTextContents(), ['Call Dana about the storyboards']);
    await page.clock.setFixedTime(new Date(NOW));
    await today(page);
  });

  await check('“Not a task any more” leaves a plain line where it was', async () => {
    await dayPage(page);
    await page.locator('#outline-editor li', { hasText: 'Email the storyboard notes to Dana' }).locator('.task-chip').click();
    await sleep(250);
    await pick(page, 'Not a task any more');
    await sleep(500);
    const li = page.locator('#outline-editor li', { hasText: 'Email the storyboard notes to Dana' });
    assert.equal(await li.count(), 1);
    assert.equal(await li.locator('.task-chip').count(), 0);
    const r = (await all(page)).find((x) => x.text === 'Email the storyboard notes to Dana');
    assert.equal(r.fields.task, undefined);
    assert.equal(r.deleted, false);
  });

  await check('deleting a task’s line takes it off the plan', async () => {
    await page.locator('#outline-editor').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Water the ferns');
    await page.keyboard.press('Control+Shift+Enter');
    await sleep(600);
    assert.ok(await taskNamed(page, 'Water the ferns'));
    await today(page);
    assert.ok((await words(page)).includes('Water the ferns'));
    await dayPage(page);
    await page.locator('#outline-editor li p', { hasText: 'Water the ferns' }).click();
    await page.keyboard.press('Control+Shift+Backspace');
    await sleep(900);
    assert.equal(await taskNamed(page, 'Water the ferns'), undefined);
    await today(page);
    assert.ok(!(await words(page)).includes('Water the ferns'));
  });

  await check('a task inside a project says which, and opens there', async () => {
    await page.evaluate(() => document.querySelector('#library-toggle').click());
    await page.waitForFunction(() => document.documentElement.dataset.view === 'library');
    await sleep(300);
    await page.evaluate(() => document.querySelector('[data-cmd="new-book"], #lib-new-btn')?.click());
    await page.evaluate(() => { document.querySelector('#lib-new').hidden = false; });
    await page.locator('.lib-shape[data-shape="life"]').click();
    await page.fill('#lib-new-title', 'The Ninja Bunch');
    await page.locator('#lib-new .pill').click();
    await page.waitForFunction(() => document.documentElement.dataset.view === 'world');
    await sleep(300);
    const world = (await all(page)).find((r) => r.kind === 'world' && r.title === 'The Ninja Bunch');
    // A page of the project, with one line.
    await page.evaluate(async (wid) => {
      const put = (rows) => new Promise((res) => { const r = indexedDB.open('writing'); r.onsuccess = () => { const tx = r.result.transaction('entries', 'readwrite'); for (const x of rows) tx.objectStore('entries').put(x); tx.oncomplete = res; }; });
      const now = Date.now();
      const base = { title: '', text: '', content: null, tags: [], type: null, fields: {}, area_id: null, links: [], deleted: false, created_at: now, updated_at: now, sort: 1 };
      await put([
        { ...base, id: 'pg_nb_notes', kind: 'page', parent_id: wid, title: 'Reel 3 notes' },
        { ...base, id: 'li_nb_1', kind: 'line', parent_id: 'pg_nb_notes', text: 'Pick Kenji’s second verse', content: [{ type: 'text', text: 'Pick Kenji’s second verse' }], fields: { done: false, gather: null, gathered: null, mirror: null } }
      ]);
    }, world.id);
    await page.evaluate(() => { history.pushState({ view: 'notebook', pageId: 'pg_nb_notes' }, ''); dispatchEvent(new PopStateEvent('popstate', { state: { view: 'notebook', pageId: 'pg_nb_notes' } })); });
    await page.waitForFunction(() => document.querySelector('#nb-title')?.textContent === 'Reel 3 notes');
    await sleep(400);
    await page.locator('#outline-editor li p').first().click();
    await page.keyboard.press('Control+Shift+Enter');
    await sleep(600);
    assert.equal(await page.locator('#outline-editor .task-chip').innerText(), 'Today');
    await today(page);
    const r = row(page, 'Pick Kenji’s second verse');
    await r.locator('.pl-words').click({ button: 'right' });
    await page.waitForSelector('.pop-menu');
    assert.match(await page.locator('.pop-menu').innerText(), /In The Ninja Bunch/i);
    await pick(page, 'Open it where it’s written');
    await page.waitForFunction(() => document.querySelector('#nb-title')?.textContent === 'Reel 3 notes');
    await today(page);
  });

  await check('all five looks keep the plan readable; no page errors', async () => {
    for (const look of ['lamplight', 'ember', 'candle', 'night', 'graphite', 'typewriter', 'paper', 'midnight']) {
      await page.evaluate((l) => document.querySelector(`.look-opt[data-look="${l}"]`).click(), look);
      await sleep(150);
      const c = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('#plan-sheet .pl-words')); return [s.color, getComputedStyle(document.body).backgroundColor]; });
      assert.notEqual(c[0], c[1], look);
    }
    assert.deepEqual(page.errors, []);
  });
  await page.context().close();

  // ---------- a narrow window ----------
  const mid = await open({ width: 1000, height: 800 });
  await today(mid);
  await add(mid, 'Board Reel 2');
  await check('1000 px: the week keeps seven equal columns without spilling', async () => {
    await zoomTo(mid, 'Week');
    await still(mid);
    const w = await mid.evaluate(() => [document.documentElement.scrollWidth, innerWidth, getComputedStyle(document.querySelector('.pw-week')).gridTemplateColumns.split(' ').length]);
    assert.ok(w[0] <= w[1], `no sideways scroll (${w[0]} in ${w[1]})`);
    assert.equal(w[2], 7);
    assert.deepEqual(mid.errors, []);
  });
  await mid.context().close();

  // ---------- phone ----------
  const phone = await open({ width: 412, height: 915 }, { hasTouch: true, isMobile: true, todayPage: false });
  await today(phone);
  await phone.waitForFunction(() => { document.activeElement?.blur(); return !document.body.classList.contains('kb-up'); });
  await check('phone: Today’s list takes tasks, and ⋯ shows without hovering', async () => {
    await zoomTo(phone, 'Today');
    await add(phone, 'Call Dana', '#plan-sheet input[data-add]');
    await add(phone, 'Order the storage drive', '#plan-sheet input[data-add]');
    assert.deepEqual(await words(phone, '#plan-sheet'), ['Call Dana', 'Order the storage drive']);
    // No ⋯ on Today's lines (Nov 25 2026): a hold brings up the line's options.
    assert.equal(await phone.locator('#plan-sheet .pl-task', { hasText: 'Call Dana' }).locator('.pl-more').isVisible(), false);
    const w = await phone.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(w[0] <= w[1], `no sideways scroll (${w[0]} in ${w[1]})`);
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/plan-phone-day.png` });
  });
  await check('phone: tick, and move a task with the ⋯ menu', async () => {
    await phone.locator('#plan-sheet .pl-task', { hasText: 'Call Dana' }).locator('.pl-check').tap();
    await sleep(400);
    assert.equal((await taskNamed(phone, 'Call Dana')).fields.done, true);
    await phone.locator('#plan-sheet .pl-task', { hasText: 'Order the storage drive' }).locator('.pl-more').evaluate((b) => b.click());
    await sleep(300);
    await pick(phone, 'Tomorrow');
    await sleep(400);
    assert.equal((await taskNamed(phone, 'Order the storage drive')).fields.task.day, '2026-11-10');
  });
  await check('phone: Week has every day open with its tasks, and nothing spills', async () => {
    await zoomTo(phone, 'Week');
    await still(phone);
    await sleep(300);
    assert.equal(await phone.locator('.pw-week .pw-day').count(), 7);
    assert.equal(await phone.locator('.pw-day[data-day="2026-11-10"] .pw-list .pw-t').first().innerText(), 'Order the storage drive');
    const w = await phone.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(w[0] <= w[1], `no sideways scroll (${w[0]} in ${w[1]})`);
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/plan-phone-week.png` });
    assert.deepEqual(phone.errors, []);
  });
  await check('phone: hold a task and slide it onto the shelf, then from there onto a day', async () => {
    const cdp = await phone.context().newCDPSession(phone);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const centre = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const slide = async (from, to) => {
      const a = await centre(from);
      await touch('touchStart', a.x, a.y);
      await sleep(550); // held: it lifts
      await touch('touchMove', a.x, a.y - 20); // past the touch slop (from the shelf, the week turns into strips)
      await sleep(800); // the strips settle in view
      const b = await centre(to);
      for (let k = 1; k <= 8; k++) { await touch('touchMove', a.x + ((b.x - a.x) * k) / 8, a.y + ((b.y - a.y) * k) / 8); await sleep(30); }
      await touch('touchEnd', 0, 0);
      await sleep(600);
    };
    await slide(phone.locator('.pw-task', { hasText: 'Order the storage drive' }), phone.locator('#plan-sheet .sf-bar'));
    assert.equal((await taskNamed(phone, 'Order the storage drive')).fields.task.day, null);
    const row = phone.locator('#plan-sheet .sf-row', { hasText: 'Order the storage drive' });
    assert.equal(await row.count(), 1);
    await slide(row.locator('.sf-tx'), phone.locator('#plan-sheet .pw-day[data-day="2026-11-12"]'));
    assert.equal((await taskNamed(phone, 'Order the storage drive')).fields.task.day, '2026-11-12');
    assert.deepEqual(phone.errors, []);
  });
  await phone.context().close();
} finally {
  await browser.close();
  server.kill();
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nToday with tasks: all good');
