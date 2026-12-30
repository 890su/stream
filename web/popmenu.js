// A small menu under a button (⋮ of the top bar; review step 4, 2026-12-01): one row per item — a drawn icon, a label
// and an optional quiet hint, 48 px high. A tap outside, Escape, the system back or a pick closes it.
import { setIcon } from './icons.js';
import { backStack } from './backclose.js';

// The menu's history entry is popped before a picked item opens its window, so that window's entry is the newest.
const settled = () => new Promise((resolve) => {
  const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
  const timer = setTimeout(done, 350);
  window.addEventListener('popstate', done);
});

export function popMenu(anchor, items) {
  document.querySelector('.pop-menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'pop-menu';
  menu.setAttribute('role', 'menu');
  let release = null;
  const close = () => {
    release?.();
    release = null;
    menu.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape);
  };
  const outside = (event) => { if (!menu.contains(event.target) && !anchor.contains(event.target)) close(); };
  const escape = (event) => { if (event.key === 'Escape') { close(); anchor.focus(); } };
  for (const { icon, label, hint, run } of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    const mark = setIcon(document.createElement('span'), icon);
    mark.className = 'pop-menu-icon';
    const text = document.createElement('span');
    text.className = 'pop-menu-text';
    text.append(label);
    if (hint) { const quiet = document.createElement('small'); quiet.textContent = hint; text.append(quiet); }
    button.append(mark, text);
    button.onclick = async (event) => {
      event.stopPropagation();
      const waiting = release ? settled() : null;
      close();
      await waiting;
      run();
    };
    menu.append(button);
  }
  document.body.append(menu);
  anchor.setAttribute('aria-expanded', 'true');
  const box = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(box.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8))}px`;
  // Under the anchor; an anchor low on the screen (⋮ at the end of the sections, 2026-12-30) opens it upwards.
  const below = window.innerHeight - box.bottom - 16;
  if (below < menu.offsetHeight && box.top > below) {
    menu.style.top = `${Math.max(8, box.top - 4 - menu.offsetHeight)}px`;
    menu.style.maxHeight = `${Math.max(160, box.top - 16)}px`;
  } else {
    menu.style.top = `${box.bottom + 4}px`;
    menu.style.maxHeight = `${Math.max(160, below)}px`; // a long menu scrolls instead of leaving the screen
  }
  menu.querySelector('button')?.focus({ preventScroll: true });
  release = backStack?.opened(() => { release = null; close(); }) ?? null;
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escape); });
  return { close };
}
