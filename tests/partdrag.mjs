// Dragging tasks between Morning, Afternoon and Evening on Today (Dec 17 2026):
// a task dropped under the Afternoon or Evening divider stays there, with the mouse
// on a computer and with a hold-and-slide on a phone.
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { withoutSync } from './nosync.mjs';
import { serve } from './kit.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const PORT = 4291;
const server = await serve(PORT);
const URL = `http://localhost:${PORT}/`;
const browser = withoutSync(await chromium.launch());
const errors = [];
let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed += 1; console.log(`FAIL ${name}\n     ${e.message}`); if (process.env.STACK) console.log(e.stack); }
}
// Today, in his time zone, with two events on the calendar (they sit among the tasks).
const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const at = (t) => new Date(`${TODAY}T${t}:00-08:00`).toISOString();
const EVENTS = [
  { id: 'c1:standup', title: 'Standup with Nate', start: at('09:30'), end: at('10:00'), allDay: false, calendar: 'Acro' },
  { id: 'c1:dana', title: 'Call with Dana', start: at('18:00'), end: at('18:30'), allDay: false, calendar: 'Michael' },
];
const open = async (ctx) => {
  await ctx.addInitScript((events) => { window.__calendar = async () => ({ connected: true, events }); }, EVENTS);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(at('08:00')));
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(URL);
  await p.waitForFunction(() => document.documentElement.dataset.started === '1');
  await sleep(600);
  return p;
};
async function add(p, text) {
  await p.keyboard.press('Control+K');
  await p.waitForFunction(() => document.activeElement?.id === 'palette-input');
  await p.keyboard.type(text);
  await sleep(350);
  await p.keyboard.press('Enter');
  await sleep(500);
}
const listText = (p) => p.evaluate(() => [...document.querySelectorAll('#plan-sheet .pl-list > [data-task], #plan-sheet .pl-list > .pl-morn, #plan-sheet .pl-list > .pl-wev')].map((el) => (el.classList.contains('pl-morn') ? '[morn]' : el.classList.contains('pl-wev') ? `@ ${el.querySelector('.ev-w')?.textContent}` : el.dataset.part ? `[${el.dataset.part}]` : el.querySelector('.pl-words')?.textContent.trim())));
const partOf = (rows, words) => {
  const at = rows.findIndex((r) => r && r.includes(words));
  const a = rows.indexOf('[aft]');
  const e = rows.indexOf('[eve]');
  return at > e ? 'eve' : at > a ? 'aft' : 'morn';
};

try {
  const ctx = await browser.newContext({ colorScheme: 'dark', timezoneId: 'America/Los_Angeles', viewport: { width: 1280, height: 800 } });
  const p = await open(ctx);
  await p.keyboard.press('Control+Shift+O');
  await p.waitForFunction(() => document.documentElement.dataset.view === 'library');
  for (const t of ['Pay the rent', 'Board scene 3', 'Call the grader', 'Walk the dog']) await add(p, t);
  await p.evaluate(() => document.activeElement?.blur());
  await p.keyboard.press('4');
  await p.waitForSelector('#plan-sheet .pl-part[data-part="eve"]');
  await sleep(400);
  console.log('before', (await listText(p)).join(' | '));

  const dropAt = async (words, part, below) => {
    const row = p.locator('#plan-sheet .pl-task', { hasText: words }).first();
    const div = p.locator(`#plan-sheet .pl-part[data-part="${part}"]`);
    const b = await div.boundingBox();
    await row.dragTo(div, { targetPosition: { x: 30, y: below ? b.height - 1 : 1 } });
    await sleep(900);
    return listText(p);
  };

  await check('with the mouse: a task dragged under Afternoon stays in the afternoon (events woven in)', async () => {
    const rows = await dropAt('Pay the rent', 'aft', true);
    assert.equal(partOf(rows, 'Pay the rent'), 'aft', rows.join(' | '));
  });
  await check('with the mouse: a task dragged under Evening stays in the evening', async () => {
    const rows = await dropAt('Walk the dog', 'eve', true);
    assert.equal(partOf(rows, 'Walk the dog'), 'eve', rows.join(' | '));
    assert.equal(partOf(rows, 'Pay the rent'), 'aft', rows.join(' | '));
  });
  await check('with the mouse: and back up above Afternoon, into the morning', async () => {
    const rows = await dropAt('Pay the rent', 'aft', false);
    assert.equal(partOf(rows, 'Pay the rent'), 'morn', rows.join(' | '));
    assert.equal(partOf(rows, 'Walk the dog'), 'eve', rows.join(' | '));
  });
  await check('they stay in their part of the day after a reload', async () => {
    await dropAt('Call the grader', 'aft', true);
    await p.reload();
    await p.waitForFunction(() => document.documentElement.dataset.started === '1');
    await p.waitForSelector('#plan-sheet .pl-part[data-part="eve"]');
    await sleep(500);
    const rows = await listText(p);
    assert.equal(partOf(rows, 'Call the grader'), 'aft', rows.join(' | '));
    assert.equal(partOf(rows, 'Walk the dog'), 'eve', rows.join(' | '));
    assert.equal(partOf(rows, 'Pay the rent'), 'morn', rows.join(' | '));
  });
  await ctx.close();

  // The phone: hold a task, slide it under a divider, let go.
  const pctx = await browser.newContext({ colorScheme: 'dark', timezoneId: 'America/Los_Angeles', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
  const ph = await open(pctx);
  await ph.evaluate(() => { const x = { view: 'plan', tab: 'day' }; history.pushState(x, ''); dispatchEvent(new PopStateEvent('popstate', { state: x })); });
  await ph.waitForFunction(() => document.querySelector('#plan-sheet')?.dataset.tab === 'day');
  for (const t of ['Pay the rent', 'Board scene 3', 'Walk the dog']) {
    const input = ph.locator('#plan-sheet input[data-add]').first();
    await input.fill(t);
    await input.press('Enter');
    await sleep(400);
  }
  await ph.evaluate(() => document.activeElement?.blur());
  await ph.waitForSelector('#plan-sheet .pl-part[data-part="eve"]');
  await sleep(400);
  const cdp = await pctx.newCDPSession(ph);
  const centre = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  const fingerTo = async (words, part, below) => {
    const a = await centre(ph.locator('#plan-sheet .pl-task', { hasText: words }).first().locator('.pl-words'));
    const d = await centre(ph.locator(`#plan-sheet .pl-part[data-part="${part}"]`));
    const to = below ? d.b.y + d.b.height + 4 : d.b.y - 4;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
    await sleep(500);
    for (let k = 1; k <= 10; k += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x, y: a.y + ((to - a.y) * k) / 10 }] });
      await sleep(30);
    }
    await sleep(100);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(900);
    return listText(ph);
  };
  await check('phone: a task held and slid under Afternoon stays in the afternoon', async () => {
    const rows = await fingerTo('Pay the rent', 'aft', true);
    assert.equal(partOf(rows, 'Pay the rent'), 'aft', rows.join(' | '));
  });
  await check('phone: and under Evening, into the evening', async () => {
    const rows = await fingerTo('Board scene 3', 'eve', true);
    assert.equal(partOf(rows, 'Board scene 3'), 'eve', rows.join(' | '));
    assert.equal(partOf(rows, 'Pay the rent'), 'aft', rows.join(' | '));
  });
  await check('no errors on the page', async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
