// The one search of the app (owner, 2026-12-30; CONCEPT.md §5 «Search»): how a query matches a text, and the groups of
// results — the section in front first, then «Чаты» (a chat by its name and a message by its words), «Контакты»,
// «Задачи» (with projects), «Заметки». Pure; the server's search of the whole journal (src/store/search.ts) shares the
// matching (searchtext.js), the field and its results are searchbar.js.
import { contactList } from './contactspanel.js';
import { queryOf, hasQuery, matches, snippet } from './searchtext.js';

export { queryOf, matches, snippet };

export const SHOWN = 5; // rows of a group before «Ещё N»
const TITLES = { chats: 'Чаты', contacts: 'Контакты', tasks: 'Задачи', notes: 'Заметки' };
// The group of the section in front: «Календарь» is tasks with their days.
export const sectionGroup = (mode) => (mode === 'home' || mode === 'conversations' ? 'chats' : mode === 'notes' ? 'notes' : mode === 'tasks' ? 'tasks' : null);

const taskInside = (task) => [task.note, ...(task.items ?? []).map((item) => item.text ?? item.title), ...(task.works ?? []).map((line) => line.text)].filter(Boolean).join(' · ');
const taskText = (task) => `${task.title ?? ''} ${taskInside(task)}`;
const closed = (task) => ['done', 'cancelled'].includes(task.status);
const newest = (a, b) => String(b.ts ?? '').localeCompare(String(a.ts ?? ''));

// `views` — the messages and notes on the device; `remote` — [{ id, key, ts, received_at, author, text }] from the
// server (null: it was not asked or did not answer); `chatOf(key)` — the chat a conversation key belongs to.
export function searchAll({ text, mode = null, views = [], keyOf = () => null, chats = [], chatOf = () => null, people = [], conversations = [], counterparties = [], tasks = [], projects = [], remote = null }) {
  const query = queryOf(text);
  if (!hasQuery(query)) return [];
  const chatRows = chats.filter((chat) => chat.key !== 'me' && !String(chat.key).startsWith('task:')
    && matches([chat.title, ...(chat.parts ?? []).map((part) => part.title)].join(' '), query, (chat.parts ?? [chat]).map((part) => part.key).filter((key) => String(key).startsWith('tel:'))))
    .sort((a, b) => String(b.last ?? '').localeCompare(String(a.last ?? '')))
    .map((chat) => ({ type: 'chat', key: chat.key, title: chat.title, ts: chat.last ?? null }));
  // Messages and notes: the device's with their current text, then the server's it does not have.
  const found = new Map();
  for (const view of views) {
    if (view.deleted || !matches(view.text, query)) continue;
    const key = keyOf(view.id);
    if (!key || String(key).startsWith('task:')) continue;
    found.set(view.id, { id: view.id, key, ts: view.event.ts, received_at: view.event.received_at ?? null, author: view.event.author, text: snippet(view.text, query), loaded: true });
  }
  for (const hit of remote ?? []) if (!found.has(hit.id) && hit.key && !String(hit.key).startsWith('task:')) found.set(hit.id, { ...hit, text: snippet(hit.text, query), loaded: false });
  const messages = [...found.values()].sort(newest);
  const messageRows = messages.filter((hit) => hit.key !== 'me').map((hit) => {
    const chat = chatOf(hit.key);
    return { type: 'message', id: hit.id, key: chat?.key ?? hit.key, title: chat?.title ?? hit.key, text: hit.text, ts: hit.ts, received_at: hit.received_at, loaded: hit.loaded };
  });
  const noteRows = messages.filter((hit) => hit.key === 'me').map((hit) => ({ type: 'note', id: hit.id, text: hit.text, ts: hit.ts, received_at: hit.received_at, loaded: hit.loaded }));
  const contactRows = contactList(people, conversations, text, counterparties).filter((row) => row.id)
    .map((row) => ({ type: 'contact', id: row.id, title: row.name, sub: row.work || row.phone || '' }));
  const taskRows = [
    ...projects.filter((project) => project.status !== 'deleted' && matches(project.title, query)).map((project) => ({ type: 'project', id: project.id, title: project.title, done: project.status !== 'active' })),
    ...tasks.filter((task) => !task.trashed && matches(taskText(task), query))
      .sort((a, b) => Number(closed(a)) - Number(closed(b)) || String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
      .map((task) => ({ type: 'task', id: task.id, title: task.title, sub: matches(task.title, query) ? '' : snippet(taskInside(task), query, 80), done: closed(task) })),
  ];
  const groups = [
    { id: 'chats', rows: [...chatRows, ...messageRows] },
    { id: 'contacts', rows: contactRows },
    { id: 'tasks', rows: taskRows },
    { id: 'notes', rows: noteRows },
  ].map((group) => ({ ...group, title: TITLES[group.id] }));
  const first = sectionGroup(mode);
  return [...groups.filter((group) => group.id === first), ...groups.filter((group) => group.id !== first)].filter((group) => group.rows.length);
}
