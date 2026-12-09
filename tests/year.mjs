// The Year (Dec 2026): the calendar year in the planner's style. Three faces
// (Twelve months, Month rows, Week rows), steps dropped from the shelf onto a
// day or a month, a day into its week, a month into Month, and on a phone the
// year turning into twelve month strips while a step comes up.
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { withoutSync } from './nosync.mjs';
import { serve } from './kit.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const PORT = 4363;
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
  await yearView(page);
  return page;
}
const go = (p, place) => p.evaluate((pl) => { history.pushState(pl, ''); dispatchEvent(new PopStateEvent('popstate', { state: pl })); }, place);
const yearView = async (p) => {
  await go(p, { view: 'plan', tab: 'year' });
  await p.waitForSelector('#plan-sheet[data-tab="year"] .yr-body');
  await p.waitForSelector('#plan-sheet .sf-cols');
  await sleep(300);
};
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
const Y = TODAY.slice(0, 4);
// A day this year, a few days on (or back, at the very end of December).
const DAY = add(TODAY, 3).slice(0, 4) === Y ? add(TODAY, 3) : add(TODAY, -3);
const cell = (p, d) => p.locator(`#plan-sheet .yd[data-day="${d}"]`);

try {
  const page = await open({ width: 1800, height: 1300 });

  await check('Twelve months, six a row on a wide screen; today ringed; dots on a day with lines', async () => {
    assert.equal(await page.locator('#plan-sheet .yr-mm').count(), 12);
    assert.equal(await page.locator('#plan-sheet .yr-title').innerText(), Y);
    const tops = await page.locator('#plan-sheet .yr-mm').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, 2, 'two rows of six');
    assert.ok(await cell(page, TODAY).evaluate((c) => c.classList.contains('today')));
    assert.equal(await cell(page, TODAY).locator('.yd-pips b').count(), 2, 'Call Dana and Order the drive');
    assert.match(await cell(page, TODAY).getAttribute('title'), /Call Dana/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/year-months.png` });
  });

  await check('Four months a row on a middling screen', async () => {
    await page.setViewportSize({ width: 1440, height: 1300 });
    await sleep(200);
    const tops = await page.locator('#plan-sheet .yr-mm').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, 3, 'three rows of four');
    await page.setViewportSize({ width: 1800, height: 1300 });
  });

  await check('A step from the shelf onto a day sets that day; onto a month’s name, sometime that month', async () => {
    await srow(page, 'The Ninja Bunch').locator('.sf-zoom').click();
    await zoomedTo(page, 'The Ninja Bunch');
    await srow(page, 'Call the composer').dragTo(cell(page, DAY));
    await settle(page);
    assert.equal((await get(page, 's_loose1')).fields.task.day, DAY);
    assert.ok(await cell(page, DAY).locator('.yd-pips b').count() >= 1);
    const m = `${Y}-${DAY.slice(5, 7)}`;
    await srow(page, 'Book the sound stage').dragTo(page.locator(`#plan-sheet .yr-mm[data-month="${m}"] .yr-name`));
    await settle(page);
    const t = (await get(page, 's_loose2')).fields.task;
    assert.equal(t.span?.kind, 'month');
    assert.equal(t.span.start.slice(0, 7), m);
    assert.match(await page.locator(`#plan-sheet .yr-mm[data-month="${m}"] .yr-cnt`).innerText(), /1 sometime/);
  });

  await check('Sometime this year: a step dropped there; Add puts one there', async () => {
    await srow(page, 'Find the script').dragTo(page.locator('#plan-sheet .yr-later'));
    await settle(page);
    assert.equal((await get(page, 's_script')).fields.task.span?.kind, 'later');
    await page.locator('#plan-sheet .yr-later .pw-chip, #plan-sheet .yr-later .pw-task', { hasText: 'Find the script' }).first().waitFor();
    const input = page.locator('#plan-sheet .yr-later input[data-add]');
    await input.fill('Plan the summer shoot');
    await input.press('Enter');
    await page.locator('#plan-sheet .yr-later .pw-task', { hasText: 'Plan the summer shoot' }).waitFor();
  });

  await check('Month rows: twelve rows of 31 days; Week rows: the first line in words; kept on this device', async () => {
    await page.locator('#plan-sheet .yr-face[data-face="rows"]').click();
    await page.waitForSelector('#plan-sheet .yr-rows');
    assert.equal(await page.locator('#plan-sheet .yr-rows .yr-ml').count(), 12);
    assert.equal(await page.locator('#plan-sheet .yr-rows .yd').count(), 12 * 31);
    assert.equal(await page.locator('#plan-sheet .yr-rows .yd:not(.blank)').count(), Number(Y) % 4 === 0 ? 366 : 365);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/year-rows.png` });
    await page.locator('#plan-sheet .yr-face[data-face="weeks"]').click();
    await page.waitForSelector('#plan-sheet .yr-weeks');
    assert.match(await cell(page, TODAY).locator('.yd-w').innerText(), /Call Dana/);
    assert.match(await cell(page, TODAY).locator('.yd-more').innerText(), /\+1 more/);
    assert.equal(await page.evaluate(() => localStorage.getItem('yearFace')), 'weeks');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/year-weeks.png` });
  });

  await check('Week rows: a week’s number opens that week', async () => {
    const no = page.locator('#plan-sheet .yr-wk').nth(5);
    const w = await no.getAttribute('data-week');
    await no.click();
    await page.waitForFunction((x) => history.state?.tab === 'week' && (history.state?.week === x || !history.state?.week), w);
    await yearView(page);
    await page.locator('#plan-sheet .yr-face[data-face="months"]').click();
    await page.waitForSelector('#plan-sheet .yr-wall');
  });

  await check('A click on a day opens its week with the day flashing; a month’s name opens Month', async () => {
    await cell(page, DAY).click();
    await page.waitForSelector(`#plan-sheet .pw-day[data-day="${DAY}"]`);
    await page.waitForSelector(`#plan-sheet .pw-day[data-day="${DAY}"].pw-flash`);
    await yearView(page);
    const m = `${Y}-${DAY.slice(5, 7)}`;
    await page.locator(`#plan-sheet .yr-mm[data-month="${m}"] .yr-name`).click();
    await page.waitForFunction(() => history.state?.tab === 'ahead');
    await page.waitForSelector('#plan-sheet .pm-grid');
    await yearView(page);
  });

  await check('‹ › go year to year; This year comes back', async () => {
    await page.locator('#plan-sheet [data-act="year-next"]').click();
    await page.waitForFunction((y) => document.querySelector('#plan-sheet .yr-title')?.textContent === String(Number(y) + 1), Y);
    assert.equal(await page.locator('#plan-sheet .yd.today').count(), 0);
    await page.locator('#plan-sheet [data-act="year-now"]').click();
    await page.waitForFunction((y) => document.querySelector('#plan-sheet .yr-title')?.textContent === y, Y);
    assert.deepEqual(page.errors, []);
  });

  // ---------- blocked-out days ----------
  const A = `${Y}-03-09`, B = `${Y}-03-20`, C = `${Y}-03-12`;
  const blocks = async (p) => (await all(p)).filter((r) => r.kind === 'dayblock' && !r.deleted && !r.fields.trashed);
  const centre = async (p, d) => { const b = await cell(p, d).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const sweep = async (p, d1, d2) => {
    const [x1, y1] = await centre(p, d1);
    const [x2, y2] = await centre(p, d2);
    await p.mouse.move(x1, y1);
    await p.mouse.down();
    for (let k = 1; k <= 6; k++) await p.mouse.move(x1 + ((x2 - x1) * k) / 6, y1 + ((y2 - y1) * k) / 6);
    await p.mouse.up();
  };

  await check('Blocks: press on a day and drag to another; name it, Enter saves; one band with its name, and a pill', async () => {
    await yearView(page);
    await page.mouse.move(5, 5);
    await sweep(page, A, B);
    await page.waitForSelector('.bk-pop .bk-name');
    assert.match(await page.locator('.bk-pop .bk-when').innerText(), /Mar 9 – Mar 20/);
    await page.keyboard.type('Hawaii');
    await page.keyboard.press('Enter');
    await page.waitForSelector(`#plan-sheet .yd.bkd[data-day="${A}"]`);
    const r = await blocks(page);
    assert.equal(r.length, 1);
    assert.deepEqual([r[0].fields.from, r[0].fields.to, r[0].fields.label], [A, B, 'Hawaii']);
    assert.equal(await page.locator('#plan-sheet .yd.bkd').count(), 12);
    assert.equal(await cell(page, A).locator('.bl').innerText(), 'Hawaii');
    assert.match(await page.locator('#plan-sheet .bk-pill').innerText(), /Hawaii/);
    // A plain click on a day still opens its week (no box).
    assert.equal(await page.locator('.bk-pop').count(), 0);
  });

  await check('Blocks: the button picks the first day then the last; a shorter block inside fills its days, the longer runs as a bar on top', async () => {
    await page.locator('#plan-sheet .yr-blockb').click();
    assert.match(await page.locator('#plan-sheet .yr-blockb').innerText(), /first day/);
    await cell(page, C).click();
    await page.waitForSelector('.bk-pop .bk-name');
    await page.locator('.bk-pop .bk-name').fill('Shoot');
    await page.locator('.bk-pop [data-b="ok"]').click();
    await page.waitForFunction((d) => document.querySelector(`#plan-sheet .yd[data-day="${d}"] .bl`)?.textContent === 'Shoot', C);
    assert.equal(await cell(page, C).locator('.ub').count(), 1, 'Hawaii as a thin bar');
    assert.equal((await blocks(page)).length, 2);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/year-blocks.png` });
  });

  await check('Blocks: drag an end to another day; Undo puts it back', async () => {
    const h = cell(page, B).locator('.bh.r');
    const hb = await h.boundingBox();
    const [x2, y2] = await centre(page, `${Y}-03-24`);
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    for (let k = 1; k <= 6; k++) await page.mouse.move(hb.x + ((x2 - hb.x) * k) / 6, hb.y + ((y2 - hb.y) * k) / 6);
    await page.mouse.up();
    await page.waitForFunction((d) => document.querySelector(`#plan-sheet .yd[data-day="${d}"]`)?.classList.contains('bkd'), `${Y}-03-24`);
    assert.equal((await blocks(page)).find((b) => b.fields.label === 'Hawaii').fields.to, `${Y}-03-24`);
    await page.keyboard.press('Control+z');
    await page.waitForFunction((d) => !document.querySelector(`#plan-sheet .yd[data-day="${d}"]`)?.classList.contains('bkd'), `${Y}-03-24`);
  });

  await check('Blocks: in Month and Week, a strip with the name across the top; a click opens its box', async () => {
    await go(page, { view: 'plan', tab: 'ahead', week: `${Y}-03-01` });
    await page.waitForSelector('#plan-sheet .pm-grid .tb');
    assert.ok(await page.locator('#plan-sheet .pm-cell .tb span', { hasText: 'Hawaii' }).count() >= 2, 'one name a row');
    assert.ok(await page.locator('#plan-sheet .pm-cell .tb span', { hasText: 'Shoot' }).count() >= 1);
    if (SHOTS) { await sleep(900); await page.screenshot({ path: `${SHOTS}/month-blocks.png` }); }
    await go(page, { view: 'plan', tab: 'week', week: C });
    await page.waitForSelector('#plan-sheet .pw-day .tb');
    assert.equal(await page.locator(`#plan-sheet .pw-day[data-day="${C}"] .tb`).count(), 2, 'two lanes');
    if (SHOTS) { await sleep(900); await page.screenshot({ path: `${SHOTS}/week-blocks.png` }); }
    await page.locator(`#plan-sheet .pw-day[data-day="${C}"] .tb[data-block]`).last().click();
    await page.waitForSelector('.bk-pop');
    assert.equal(await page.locator('.bk-pop .bk-name').inputValue(), 'Shoot');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.bk-pop').count(), 0);
  });

  await check('Blocks: the box changes From, and Remove takes it to the Trash with Undo', async () => {
    await yearView(page);
    await page.locator('#plan-sheet .bk-pill', { hasText: 'Shoot' }).click();
    await page.waitForSelector('.bk-pop');
    await page.locator('.bk-pop [data-d="from"]').fill(`${Y}-03-11`);
    // Any colour: + opens the same picker as an area's Colour menu.
    await page.locator('.bk-pop .bk-more').click();
    await page.locator('.bk-pop .cp-more .cp-sw[title="#2F7DB5"]').click();
    assert.equal(await page.locator('.bk-pop .bk-more[aria-pressed="true"]').count(), 1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/year-block-picker.png` });
    await page.locator('.bk-pop [data-b="ok"]').click();
    await page.waitForFunction(() => true);
    await page.waitForFunction(async () => true);
    await page.waitForFunction((d) => document.querySelector(`#plan-sheet .yd[data-day="${d}"] .bl`)?.textContent === 'Shoot', `${Y}-03-11`);
    assert.ok((await blocks(page)).some((x) => x.fields.label === 'Shoot' && x.fields.color === '#2F7DB5'), 'its new colour');
    await page.locator('#plan-sheet .bk-pill', { hasText: 'Shoot' }).click();
    await page.locator('.bk-pop [data-b="del"]').click();
    await page.waitForFunction(() => ![...document.querySelectorAll('#plan-sheet .bk-pill')].some((x) => /Shoot/.test(x.textContent)));
    assert.equal((await blocks(page)).length, 1);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => [...document.querySelectorAll('#plan-sheet .bk-pill')].some((x) => /Shoot/.test(x.textContent)));
    assert.deepEqual(page.errors, []);
  });

  // ---------- the phone ----------
  const phone = await open(undefined, { ...devices['Galaxy S9+'] });
  await check('Phone: two months a row; a step held and slid up turns the year into month strips', async () => {
    const tops = await phone.locator('#plan-sheet .yr-mm').evaluateAll((els) => els.slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, 2, 'two a row');
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/year-phone.png` });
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
    await phone.waitForSelector('.pw-planner.strips .yr-strip');
    await sleep(200);
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/year-phone-strips.png` });
    const m = TODAY.slice(0, 7);
    const strip = await phone.locator(`.yr-strip[data-drop="month:${m}"]`).boundingBox();
    await touch('touchMove', [{ x: strip.x + 40, y: strip.y + strip.height / 2 }]);
    await sleep(100);
    await touch('touchEnd', []);
    await settle(phone);
    const t = (await get(phone, 's_loose2')).fields.task;
    assert.equal(t.span?.kind, 'month');
    assert.equal(t.span.start.slice(0, 7), m);
    assert.equal(await phone.locator('.pw-planner.strips').count(), 0);
    assert.deepEqual(phone.errors, []);
  });
  await check('Phone: Block out days, a tap on the first day and one on the last, then the box', async () => {
    await yearView(phone);
    await phone.locator('#plan-sheet .yr-blockb').tap();
    await cell(phone, `${Y}-01-05`).scrollIntoViewIfNeeded();
    await cell(phone, `${Y}-01-05`).tap();
    await cell(phone, `${Y}-01-09`).tap();
    await phone.waitForSelector('.bk-pop .bk-name');
    await phone.locator('.bk-pop .bk-name').fill('Camp');
    await phone.locator('.bk-pop [data-b="ok"]').tap();
    await phone.waitForSelector(`#plan-sheet .yd.bkd[data-day="${Y}-01-07"]`);
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/year-phone-blocks.png` });
    assert.equal(await phone.evaluate(() => history.state?.tab), 'year', 'the taps picked days, not opened a week');
    assert.deepEqual(phone.errors, []);
  });
  await check('Phone: a tap on a day opens its week', async () => {
    await phone.locator('#plan-sheet .yr-face[data-face="months"]').tap().catch(() => {});
    await cell(phone, TODAY).scrollIntoViewIfNeeded();
    await cell(phone, TODAY).tap();
    await phone.waitForSelector(`#plan-sheet .pw-day[data-day="${TODAY}"]`);
    assert.deepEqual(phone.errors, []);
  });
} finally {
  await browser.close();
  server.kill();
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nYear: all good');
