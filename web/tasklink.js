// The link of a conversation tile to a task (owner, 2026-12-02): the icon to the left of the tile's task line (or of the
// «+ задача…» field) opens this window — the latest tasks, filters and a search; a pick links the conversation to that
// task (or moves the link from the task it has now); a long press on the icon unlinks (convquick.js does the writing).
// linkCandidates is pure (tested in node); openTaskLink builds the sheet.
import { isOpen, dueState, STATUSES } from './taskfold.js';
import { dueLabel } from './tasklist.js';
import { backStack } from './backclose.js';

export const LINK_FILTERS = [
  { id: 'recent', title: 'Недавние' },
  { id: 'conversation', title: 'Этой беседы' },
  { id: 'today', title: 'Сегодня' },
  { id: 'inbox', title: 'Входящие' },
];
const LIMIT = 30;

// Open tasks a conversation can be linked to, for a filter and a search text: the latest changed first; the task it has
// now (`currentId`) is not offered again. Pure.
export function linkCandidates(tasks, conversation, { filter = 'recent', query = '', currentId = null, now = new Date() } = {}) {
  const own = new Set((conversation.tasks ?? []).map((task) => task.id));
  const text = query.trim().toLowerCase();
  const by = {
    recent: () => true,
    conversation: (task) => own.has(task.id),
    today: (task) => ['today', 'overdue'].includes(dueState(task, now)),
    inbox: (task) => task.status === 'inbox',
  }[filter] ?? (() => true);
  return tasks
    .filter((task) => isOpen(task) && !task.filed && !task.unconfirmed && task.id !== currentId && by(task) && (!text || String(task.title).toLowerCase().includes(text)))
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
    .slice(0, LIMIT);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// `tasks()` — all folded tasks; `current` — the task the conversation is linked to now ({ id, title }) or null;
// `pick(task)` — links; `unlink()` — takes the link off. Esc, the system back and a tap outside close it.
export function openTaskLink({ conversation, tasks, current = null, pick, unlink }) {
  const layer = element('div', 'recipient-sheet-layer tasklink-layer');
  const sheet = element('div', 'recipient-sheet tasklink-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Связь с задачей');
  sheet.append(element('p', 'recipient-sheet-title', current ? `Связь беседы «${conversation.title}»: «${current.title}»` : `Связать беседу «${conversation.title}» с задачей`));

  let filter = 'recent';
  const search = Object.assign(element('input', 'tasklink-search'), { type: 'search', placeholder: 'Найти задачу', autocomplete: 'off', enterKeyHint: 'search' });
  search.setAttribute('aria-label', 'Найти задачу');
  const chips = element('div', 'tasklink-filters');
  const list = element('div', 'tasklink-list');
  const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
  const release = backStack?.opened(remove);
  const close = () => { remove(); release?.(); };
  const onKey = (event) => { if (event.key === 'Escape') close(); };

  function drawChips() {
    chips.replaceChildren(...LINK_FILTERS.map((item) => {
      const chip = element('button', `chip suggest${item.id === filter ? ' active' : ''}`, item.title);
      chip.type = 'button';
      chip.dataset.filter = item.id;
      chip.setAttribute('aria-pressed', String(item.id === filter));
      chip.onclick = () => { filter = item.id; drawChips(); drawList(); };
      return chip;
    }));
  }
  function drawList() {
    const found = linkCandidates(tasks(), conversation, { filter, query: search.value, currentId: current?.id ?? null });
    if (!found.length) { list.replaceChildren(element('p', 'link-empty', search.value.trim() ? 'Ничего не найдено' : 'Подходящих задач нет')); return; }
    list.replaceChildren(...found.map((task) => {
      const row = element('button', 'recipient-sheet-row tasklink-row');
      row.type = 'button';
      row.dataset.task = task.id;
      row.append(element('span', 'link-label', task.title));
      const sub = [dueLabel(task)?.text, STATUSES[task.status]].filter(Boolean).join(' · ');
      if (sub) row.append(element('small', 'link-sub', sub));
      row.onclick = () => { close(); pick(task); };
      return row;
    }));
  }
  search.oninput = drawList;
  drawChips();
  drawList();
  sheet.append(search, chips, list);
  const footer = element('div', 'tasklink-footer');
  if (current) {
    const off = element('button', 'chip suggest muted', 'Убрать связь');
    off.type = 'button';
    off.onclick = () => { close(); unlink(); };
    footer.append(off);
  }
  const done = element('button', 'chip suggest muted', 'Закрыть');
  done.type = 'button';
  done.onclick = close;
  footer.append(done);
  sheet.append(footer);
  layer.onclick = (event) => { if (event.target === layer) close(); };
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  search.focus();
}
