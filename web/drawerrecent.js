// Shows conversations and task shortcuts ordered by their newest message in the left drawer.
import { snippet } from './projection.js';
import { conversationRow } from './contactspanel.js';
import { searchConversations } from './favourites.js';

export function recentTasks(tasks, views, limit) {
  const latest = new Map();
  for (const view of views) {
    if (view.deleted) continue;
    for (const id of view.taskIds ?? []) {
      const known = latest.get(id);
      if (!known || Date.parse(view.event.ts) > Date.parse(known.event.ts)) latest.set(id, view);
    }
  }
  return tasks.filter(({ id }) => latest.has(id))
    .map(({ id, title }) => ({ id, title, last: latest.get(id).event.ts, preview: snippet(latest.get(id)) }))
    .sort((a, b) => Date.parse(b.last) - Date.parse(a.last) || a.title.localeCompare(b.title, 'ru'))
    .slice(0, limit);
}

export function recentTaskNodes(tasks, views, limit, onOpen) {
  const recent = recentTasks(tasks, views, limit);
  if (!recent.length) return [];
  const heading = document.createElement('h3');
  heading.className = 'drawer-section';
  heading.textContent = 'Недавние задачи';
  return [heading, ...recent.map((item) => conversationRow(item, () => onOpen(item.id)))];
}

// The conversation projection already puts newest messages first, including conversations outside the queue.
export function recentConversationNodes(conversations, state, onOpen) {
  const search = document.createElement('input');
  search.className = 'view-search contacts-search';
  search.type = 'search';
  search.placeholder = 'Имя или номер';
  search.setAttribute('aria-label', 'Найти беседу по имени или номеру');
  search.value = state.query;
  const rows = document.createElement('div');
  const draw = () => {
    const list = state.query.trim() ? searchConversations(conversations, state.query) : conversations;
    const items = list.map((item) => {
      const message = item.views.at(-1);
      return conversationRow({ ...item, preview: message ? snippet(message) : '' }, () => onOpen(item.key));
    });
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'drawer-empty';
      empty.textContent = state.query.trim() ? 'Беседы не найдены' : 'Пока нет бесед';
      items.push(empty);
    }
    rows.replaceChildren(...items);
  };
  search.oninput = () => { state.query = search.value; draw(); };
  draw();
  return [search, rows];
}
