// Closing a task with open subtasks (owner, 2026-12-24): close them too, leave them as tasks of their own, or not now.
import { openLayer } from './worksheet.js';

const words = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'подзадача ещё открыта' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'подзадачи ещё открыты' : 'подзадач ещё открыто'}`;
// `onPick('all' | 'free')`; closing the window does nothing.
export function askKids(task, kids, onPick) {
  const { sheet, close } = openLayer('field-sheet', 'Что делать с подзадачами', 'div');
  const title = Object.assign(document.createElement('p'), { className: 'field-sheet-title', textContent: words(kids.length) });
  const list = Object.assign(document.createElement('p'), { className: 'details-meta', textContent: kids.slice(0, 4).map((kid) => kid.title).join(' · ') + (kids.length > 4 ? ` и ещё ${kids.length - 4}` : '') });
  const row = document.createElement('div');
  row.className = 'kids-choices';
  const choice = (className, text, key) => { const node = Object.assign(document.createElement('button'), { type: 'button', className, textContent: text }); node.onclick = () => { close(); if (key) onPick(key); }; return node; };
  row.append(choice('primary', 'Закрыть вместе с ними', 'all'), choice('chip suggest', 'Оставить их отдельными', 'free'), choice('link-button', 'Не закрывать', null));
  sheet.append(title, list, row);
  row.querySelector('button').focus();
}
