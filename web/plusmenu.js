// Opens the unified creation/send menu and supplies history-aware modal helpers for sheets and editors.
import { backStack } from './backclose.js';
import { icon } from './icons.js';
import { has } from './features.js';

// The first stands nearest the button.
export const PLUS_ITEMS = [
  { id: 'task', title: 'Задача', icon: 'task', feature: 'own' },
  { id: 'note', title: 'Заметка', icon: 'note', feature: 'own' },
  { id: 'project', title: 'Проект', icon: 'folder', feature: 'own' },
  { id: 'contact', title: 'Контакт', icon: 'person', feature: 'chat' },
  { id: 'chat', title: 'Чат', icon: 'chat', feature: 'chat' },
];
export const plusItems = () => PLUS_ITEMS.filter((item) => !item.feature || has(item.feature));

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
export function setupPlusMenu({ run, extra = () => [] }) {
  const dialog = document.createElement('dialog'); dialog.className = 'composer-menu';
  dialog.setAttribute('aria-label', 'Создание и отправка'); const window_ = popup(dialog);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) window_.close(); });
  document.body.append(dialog);
  return { open() {
    if (dialog.open) return;
    const added = extra();
    const items = [...added.filter((item) => item.first), ...(has('ai') ? [{ id: 'ai', title: 'Обработать с ИИ', icon: 'sparkle' }] : []), ...plusItems(), ...added.filter((item) => !item.first)];
    const list = document.createElement('div'); list.className = 'composer-menu-items';
    for (const item of items) {
      const row = button('composer-menu-item', item.title, async () => { await window_.close(); run(item.id); });
      row.append(icon(item.icon), document.createTextNode(item.title)); list.append(row);
    }
    const cancel = button('link-button', 'Отмена', () => window_.close()); cancel.textContent = 'Отмена';
    dialog.replaceChildren(list, cancel); window_.show();
  } };
}
