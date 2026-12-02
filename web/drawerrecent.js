// Shows conversations ordered by their newest message in the left drawer.
import { snippet } from './projection.js';
import { conversationRow } from './contactspanel.js';
import { searchConversations } from './favourites.js';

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
