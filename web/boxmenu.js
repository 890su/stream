// The list switch of the «Задачи» tab (owner, 2026-12-02, after Doit.im: «long-press to trigger list menu»): a long press
// on the tab lifts a column of the boxes — Входящие · Сегодня · Следующие · Завтра · Запланировано · Когда-нибудь · Жду,
// each with its icon and count — one tap puts that list in front, without the left panel. A tap outside, Escape or the
// system back closes it. `boxMenuItems` is pure — tested in node.
import { icon } from './icons.js';
import { backStack } from './backclose.js';

// The column's rows, the soonest first as Doit has them: [{ id, title, icon, count, current }]. `boxes` — boxShortcuts().
const ORDER = ['today', 'inbox', 'next', 'tomorrow', 'scheduled', 'someday', 'waiting', 'control'];
export function boxMenuItems(boxes, currentBox = null) {
  return ORDER.map((id) => boxes.find((box) => box.id === id)).filter(Boolean).map((box) => ({ id: box.id, title: box.title, icon: box.icon, count: box.count, late: box.late ?? 0, current: box.id === currentBox, view: box.view }));
}

// The menu's history entry is popped before the picked list opens, so that list's entry is the newest (as popmenu.js).
const settled = () => new Promise((resolve) => {
  const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
  const timer = setTimeout(done, 350);
  window.addEventListener('popstate', done);
});

export function openBoxMenu(anchor, { items, onPick }) {
  document.querySelector('.box-menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'box-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Списки');
  let release = null;
  const close = () => {
    release?.();
    release = null;
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape);
  };
  const outside = (event) => { if (!menu.contains(event.target)) close(); };
  const escape = (event) => { if (event.key === 'Escape') close(); };
  for (const item of items) {
    const row = document.createElement('button');
    row.type = 'button';
    row.setAttribute('role', 'menuitem');
    row.className = `box-menu-item${item.current ? ' current' : ''}`;
    const mark = document.createElement('span');
    mark.className = 'box-menu-icon';
    mark.append(icon(item.icon));
    const title = document.createElement('span');
    title.className = 'box-menu-title';
    title.textContent = item.title;
    row.append(mark, title);
    if (item.count) { const count = document.createElement('span'); count.className = 'box-menu-count'; count.textContent = String(item.count); row.append(count); }
    if (item.late) { const red = document.createElement('span'); red.className = 'box-menu-count late'; red.textContent = String(item.late); red.setAttribute('aria-label', `просрочено ${item.late}`); row.append(red); }
    row.onclick = async (event) => { event.stopPropagation(); const waiting = release ? settled() : null; close(); await waiting; onPick(item); };
    menu.append(row);
  }
  document.body.append(menu);
  const box = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(box.left + box.width / 2 - menu.offsetWidth / 2, window.innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.bottom = `${window.innerHeight - box.top + 8}px`;
  release = backStack?.opened(() => { release = null; close(); }) ?? null;
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escape); });
  return { close };
}
