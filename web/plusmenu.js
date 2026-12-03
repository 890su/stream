// The one «+» of every section (owner, 2026-12-02, as in Doit.im): a round button over the bottom right of the screen; a
// tap lifts the list — Задача · Заметка · Проект · Контакт · Чат; a pick, «×», a tap outside or the system back folds it. Where
// it hides (a conversation, a task card, a selection, typing) is CSS (panels.css). `popup` — a dialog the system back
// closes, for the menu and its sheets (plussheets.js).
import { backStack } from './backclose.js';
import { icon } from './icons.js';

// The first stands nearest the button.
export const PLUS_ITEMS = [
  { id: 'task', title: 'Задача', icon: 'task' },
  { id: 'note', title: 'Заметка', icon: 'note' },
  { id: 'project', title: 'Проект', icon: 'folder' },
  { id: 'contact', title: 'Контакт', icon: 'person' },
  { id: 'chat', title: 'Чат', icon: 'chat' },
];

// Resolves once a history step has landed (a closing window gives its entry back), or shortly after.
export const settled = () => new Promise((resolve) => {
  const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
  const timer = setTimeout(done, 350);
  window.addEventListener('popstate', done);
});

// `show()` opens the dialog with a history entry of its own; `close()` closes it and resolves when the entry is gone,
// so the next window or view can push its own.
export function popup(dialog) {
  let release = null;
  const take = () => { const own = release; release = null; own?.(); return Boolean(own); };
  dialog.addEventListener('close', take);
  return {
    show() {
      dialog.showModal();
      release = backStack.opened(() => { release = null; dialog.close(); });
    },
    close() {
      const wait = release ? settled() : Promise.resolve();
      take();
      if (dialog.open) dialog.close();
      return wait;
    },
  };
}

function button(className, label, onClick) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.setAttribute('aria-label', label);
  node.onclick = onClick;
  return node;
}

// `run(id)` — a pick from PLUS_ITEMS, called once the list is folded.
export function setupPlusMenu({ run }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'plus-menu';
  dialog.setAttribute('aria-label', 'Что добавить');
  const window_ = popup(dialog);
  const list = document.createElement('div');
  list.className = 'plus-list';
  const close = button('plus-round', 'Закрыть', () => window_.close());
  close.append(icon('cross'));
  list.append(close, ...PLUS_ITEMS.map((item) => {
    const row = button('plus-item', item.title, async () => { await window_.close(); run(item.id); });
    const label = document.createElement('span');
    label.className = 'plus-item-label';
    label.textContent = item.title;
    const mark = document.createElement('span');
    mark.className = 'plus-item-icon';
    mark.append(icon(item.icon));
    row.append(label, mark);
    return row;
  }));
  dialog.append(list);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) window_.close(); });
  const open = button('plus-round plus-fab', 'Добавить', () => window_.show());
  open.setAttribute('aria-haspopup', 'dialog');
  open.addEventListener('pointerdown', (event) => event.preventDefault()); // the input keeps its focus until the list opens
  open.append(icon('plus'));
  document.body.append(open, dialog);
}
