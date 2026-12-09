import { make } from './dom.js';
export { make };
// Small pieces shared by the Library, a book's home and the sidebar: a menu
// that drops from a ⋯ button (or a right-click, or a long press on a phone),
// a question to answer before anything big happens, and a note at the bottom
// of the screen with an Undo.


let openMenu = null;
export function closeMenu() { openMenu?.remove(); openMenu = null; }

// items: [{ label, run, danger, sub: [...items] }], { note }, { el } or 'sep'.
export function popMenu(anchor, items, at) {
  closeMenu();
  const menu = make('div', 'pop-menu');
  menu.setAttribute('role', 'menu');
  const fill = (list, back) => {
    menu.replaceChildren();
    if (back) {
      const b = make('button', 'pop-back', `‹ ${back.label}`);
      b.addEventListener('click', () => fill(back.items));
      menu.append(b);
    }
    for (const it of list) {
      if (it === 'sep') { menu.append(make('div', 'pop-sep')); continue; }
      if (it.note) { menu.append(make('div', 'pop-note' + (it.plain ? ' plain' : ''), it.note)); continue; }
      // Something drawn by whoever opened the menu (a habit's last weeks).
      if (it.el) { menu.append(it.el); continue; }
      // Something that can't happen from here (Move up on the top one) isn't offered.
      if (it.off) continue;
      const b = make('button', 'pop-item' + (it.danger ? ' danger' : '') + (it.current ? ' current' : ''), it.label);
      b.setAttribute('role', 'menuitem');
      if (it.sub) b.append(make('span', 'pop-more', '›'));
      else if (it.keys && matchMedia('(hover: hover)').matches) b.append(make('span', 'pop-keys', it.keys));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (it.sub) { fill(it.sub, { label: it.label, items: list }); return keepIn(); }
        closeMenu();
        it.run?.();
      });
      menu.append(b);
    }
    menu.querySelector('button')?.focus({ preventScroll: true });
  };
  // A sub-list can be wider or taller than the first: it stays on screen.
  const keepIn = () => {
    const b = menu.getBoundingClientRect();
    if (b.right > window.innerWidth - 8) menu.style.left = `${Math.max(8, window.innerWidth - b.width - 8)}px`;
    if (b.bottom > window.innerHeight - 8) menu.style.top = `${Math.max(8, window.innerHeight - b.height - 8)}px`;
  };
  fill(items);
  document.body.append(menu);
  openMenu = menu;
  const r = at || anchor.getBoundingClientRect();
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const left = Math.min(Math.max(8, (at ? r.left : r.right - w)), window.innerWidth - w - 8);
  const below = (at ? r.top : r.bottom + 4);
  menu.style.left = `${left}px`;
  menu.style.top = `${below + h > window.innerHeight - 8 ? Math.max(8, (at ? r.top : r.top - 4) - h) : below}px`;
  menu.addEventListener('keydown', (e) => {
    const btns = [...menu.querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); anchor?.focus?.(); }
  });
}
document.addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }, true);
window.addEventListener('resize', closeMenu);

// A ⋯ button that opens a menu, and the same menu on right-click (a long
// press on a phone) anywhere on `target`.
export function menuButton(items, label = 'More') {
  const b = make('button', 'more-btn', '⋯');
  b.setAttribute('aria-label', label);
  b.setAttribute('aria-haspopup', 'menu');
  b.addEventListener('click', async (e) => { e.stopPropagation(); e.preventDefault(); popMenu(b, await items()); });
  b.menuItems = items; // a right-click or a hold on its row opens the same menu (listkit.js)
  return b;
}
export function onContextMenu(target, items) {
  target.addEventListener('contextmenu', async (e) => {
    if (target.contentEditable === 'true') return;
    e.preventDefault();
    popMenu(target, await items(), { left: e.clientX, top: e.clientY });
  });
}

// Ask first. Resolves true for the main button, false for Cancel, Escape or a
// click outside. The safe choice (Cancel) has the focus, so Enter can't do harm.
export function ask({ title, body, ok = 'OK', danger = false, cancel = 'Cancel' }) {
  return new Promise((resolve) => {
    const back = make('div', 'ask-backdrop');
    const box = make('div', 'ask');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    const h = make('h2', '', title);
    const p = make('p', '', body);
    const row = make('div', 'ask-actions');
    const no = make('button', 'ghost-btn', cancel);
    const yes = make('button', 'pill' + (danger ? ' danger' : ' primary'), ok);
    row.append(no, yes);
    box.append(h, ...(body ? [p] : []), row);
    back.append(box);
    document.body.append(back);
    const done = (v) => { back.remove(); resolve(v); };
    no.addEventListener('click', () => done(false));
    yes.addEventListener('click', () => done(true));
    back.addEventListener('pointerdown', (e) => { if (e.target === back) done(false); });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
      if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === no ? yes : no).focus(); }
    });
    no.focus();
  });
}

// A short note at the bottom, with an action or two (like Undo), gone after a while.
let toastTimer;
export function toast(text, action, extra) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const t = make('div', 'toast');
  t.setAttribute('role', 'status');
  t.append(make('span', '', text));
  for (const a of [action, extra]) {
    if (!a) continue;
    const b = make('button', 'toast-action', a.label);
    b.addEventListener('click', () => { t.remove(); a.run(); });
    t.append(b);
  }
  document.body.append(t);
  toastTimer = setTimeout(() => t.remove(), 9000);
}

// Ask for a name. Resolves the new text, or null if left alone.
// `list` offers earlier answers to pick from as you type.
export function askText({ title, value = '', ok = 'Save', placeholder = '', body = '', list = null, type = 'text' }) {
  return new Promise((resolve) => {
    const back = make('div', 'ask-backdrop');
    const box = make('form', 'ask');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const input = make('input', 'ask-input');
    input.type = type;
    // Half hours are numbers too.
    if (type === 'number') input.step = 'any';
    input.value = value;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', title);
    input.autocomplete = 'off';
    const extra = [];
    if (list?.length) {
      const dl = make('datalist');
      dl.id = `ask-list-${Date.now()}`;
      dl.append(...list.map((v) => Object.assign(make('option'), { value: v })));
      input.setAttribute('list', dl.id);
      extra.push(dl);
    }
    const row = make('div', 'ask-actions');
    const no = make('button', 'ghost-btn', 'Cancel');
    const yes = make('button', 'pill primary', ok);
    yes.type = 'submit';
    row.append(no, yes);
    box.append(make('h2', '', title), ...(body ? [make('p', '', body)] : []), input, ...extra, row);
    back.append(box);
    document.body.append(back);
    const done = (v) => { back.remove(); resolve(v); };
    no.addEventListener('click', () => done(null));
    box.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value.trim(); done(t && t !== value ? t : null); });
    back.addEventListener('pointerdown', (e) => { if (e.target === back) done(null); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } });
    input.focus();
    input.select();
  });
}

// A new piece: its name, what it is in your own words, and how it's written.
// Resolves { title, label, type } or null.
export function askPiece({ title, labels = [], formats, label: preset = '', name: suggested = '', type: preferred }) {
  return new Promise((resolve) => {
    const back = make('div', 'ask-backdrop');
    const box = make('form', 'ask ask-piece');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const name = make('input', 'ask-input');
    name.placeholder = 'Name, like “Reel 4: The Dentist”';
    name.setAttribute('aria-label', 'Name');
    name.autocomplete = 'off';
    name.value = suggested;
    const label = make('input', 'ask-input');
    label.placeholder = 'What it is: Gag, Short, Episode, Season…';
    label.setAttribute('aria-label', 'What it is');
    label.autocomplete = 'off';
    label.value = preset;
    const dl = make('datalist');
    dl.id = `piece-labels-${Date.now()}`;
    dl.append(...labels.map((v) => Object.assign(make('option'), { value: v })));
    label.setAttribute('list', dl.id);
    const how = make('div', 'ask-choices');
    how.setAttribute('role', 'radiogroup');
    how.setAttribute('aria-label', 'Written as');
    let type = formats.some(([id]) => id === preferred) ? preferred : formats[0][0];
    for (const [id, text, hint] of formats) {
      const b = make('button', 'chip' + (id === type ? ' on' : ''), text);
      b.title = hint || '';
      b.dataset.type = id;
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => { type = id; how.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.type === id)); });
      how.append(b);
    }
    const row = make('div', 'ask-actions');
    const no = make('button', 'ghost-btn', 'Cancel');
    const yes = make('button', 'pill primary', 'Create');
    yes.type = 'submit';
    row.append(no, yes);
    box.append(make('h2', '', title), name, label, dl, make('p', 'hint', 'Written as'), how, row);
    back.append(box);
    document.body.append(back);
    const done = (v) => { back.remove(); resolve(v); };
    no.addEventListener('click', () => done(null));
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const t = name.value.trim();
      if (!t) { name.focus(); return; }
      done({ title: t, label: label.value.trim(), type });
    });
    back.addEventListener('pointerdown', (e) => { if (e.target === back) done(null); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } });
    name.focus();
  });
}

// Something to copy, like an address: shown once, with a Copy button.
export function showCopy({ title, body, value, ok = 'Copy', extra = null }) {
  return new Promise((resolve) => {
    const back = make('div', 'ask-backdrop');
    const box = make('div', 'ask');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const input = make('input', 'ask-input');
    input.readOnly = true;
    input.value = value;
    input.setAttribute('aria-label', title);
    const row = make('div', 'ask-actions');
    const no = make('button', 'ghost-btn', 'Done');
    const yes = make('button', 'pill primary', ok);
    if (extra) {
      const x = make('button', 'ghost-btn' + (extra.danger ? ' danger' : ''), extra.label);
      x.addEventListener('click', () => { back.remove(); resolve('extra'); });
      row.append(x);
    }
    row.append(no, yes);
    box.append(make('h2', '', title), ...(body ? [make('p', '', body)] : []), input, row);
    back.append(box);
    document.body.append(back);
    const done = (v) => { back.remove(); resolve(v); };
    no.addEventListener('click', () => done(false));
    yes.addEventListener('click', async () => {
      input.select();
      try { await navigator.clipboard.writeText(value); } catch { document.execCommand?.('copy'); }
      yes.textContent = 'Copied';
    });
    back.addEventListener('pointerdown', (e) => { if (e.target === back) done(false); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } });
    input.focus();
    input.select();
  });
}

// Bringing in a script: pick a file, or paste the text (straight Fountain, or
// a bullet list copied out of an outliner). `places` are where it can go, as
// [[id, label]]; the first is chosen. Resolves { text, name, into } or null.
export function askScript({ places }) {
  return new Promise((resolve) => {
    const back = make('div', 'ask-backdrop');
    const box = make('form', 'ask ask-script');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const area = make('textarea', 'ask-input ask-paste');
    area.rows = 8;
    area.placeholder = 'Paste a script here: Fountain text, or the bullets copied out of Workflowy or Tana.';
    area.setAttribute('aria-label', 'Script text');
    area.spellcheck = false;
    let fileName = '';
    const file = make('button', 'ghost-btn', 'Choose a file…');
    file.type = 'button';
    file.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.fountain,.spmd,.txt,.md,text/plain';
      input.addEventListener('change', async () => {
        const f = input.files?.[0];
        if (!f) return;
        fileName = f.name.replace(/\.[^.]+$/, '');
        area.value = await f.text();
        file.textContent = f.name;
        yes.disabled = false;
      });
      input.click();
    });
    const where = make('select', 'ask-input');
    where.setAttribute('aria-label', 'Where it goes');
    for (const [id, label] of places) where.add(new Option(label, id));
    const whereRow = make('label', 'ask-where');
    whereRow.append(document.createTextNode('Goes in '), where);
    const row = make('div', 'ask-actions');
    const no = make('button', 'ghost-btn', 'Cancel');
    no.type = 'button';
    const yes = make('button', 'pill primary', 'Bring it in');
    yes.type = 'submit';
    yes.disabled = true;
    area.addEventListener('input', () => { yes.disabled = !area.value.trim(); });
    row.append(no, yes);
    const pick = make('div', 'ask-file');
    pick.append(file, make('span', 'hint', 'A .fountain file, or a WriterDuet or Final Draft script exported as Fountain'));
    box.append(make('h2', '', 'Bring in a script'), pick, area, whereRow, row);
    back.append(box);
    document.body.append(back);
    const done = (v) => { back.remove(); resolve(v); };
    no.addEventListener('click', () => done(null));
    box.addEventListener('submit', (e) => { e.preventDefault(); if (area.value.trim()) done({ text: area.value, name: fileName, into: where.value }); });
    back.addEventListener('pointerdown', (e) => { if (e.target === back) done(null); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } });
    area.focus();
  });
}
