// Small parts of the task card shared with task rows: ⚡ and the row of tabs.
import { icon } from './icons.js';

// The drawn icons are the app's one set (icons.js).
export { icon };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

// ⚡ beside the title: in work now, or a pause.
export function boltButton(task, onToggle, className = 'task-now') {
  const doing = task.status === 'doing';
  const node = button(`${className}${doing ? ' on' : ''}`, '', onToggle, doing ? `Пауза: ${task.title}` : `В работу сейчас: ${task.title}`);
  node.title = doing ? 'В работе — пауза' : 'В работу сейчас (Doit Now)';
  node.setAttribute('aria-pressed', String(doing));
  node.append(icon('bolt', 'bolt'));
  return node;
}

// The tabs: [{ key (null — the conversation), title, count }]; `open` — the open key.
export function cardTabs(tabs, open, onPick) {
  const row = element('div', 'card-pages');
  row.setAttribute('role', 'tablist');
  for (const tab of tabs) {
    const on = (open ?? null) === tab.key;
    const node = button(`card-page${on ? ' on' : ''}`, '', () => onPick(tab.key));
    node.setAttribute('role', 'tab');
    node.setAttribute('aria-selected', String(on));
    // An icon tab (owner, 2026-12-19: «только иконки»): the name is its tooltip and accessible name, the count a badge.
    if (tab.icon) {
      node.classList.add('icon-tab');
      node.title = tab.title;
      node.setAttribute('aria-label', tab.count ? `${tab.title}: ${tab.count}` : tab.title);
      node.append(icon(tab.icon, 'ui-icon'));
      if (tab.count) node.append(element('span', 'card-page-badge', tab.count));
    } else {
      node.append(element('span', 'card-page-title', tab.title));
      if (tab.count) node.append(element('span', 'card-page-count', tab.count));
    }
    row.append(node);
  }
  return row;
}
