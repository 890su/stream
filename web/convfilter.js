// Shared conversation filters for the sidebar and the centre. Every group is
// one flat list, the conversation with the newest message on top. «Все» is everything but «Архив» (owner, 2026-12-02):
// reading or answering changes a tile's style, never its place there; an archived (or put off) one leaves it until it
// comes back. The choice is kept on this device. Pure but the store.
import { archiveList, handledAt } from './queue.js';
import { isOpen } from './taskfold.js';

export const CONV_FILTERS = [
  { id: 'all', title: 'Все', icon: 'list' },
  { id: 'new', title: 'Непрочитанные', icon: 'chat' },
  { id: 'decide', title: 'Ждут решения', icon: 'sparkle' },
  { id: 'tasks', title: 'С задачами', icon: 'task' },
  { id: 'read', title: 'Прочитанные', icon: 'check' },
  { id: 'archive', title: 'Архив', icon: 'archive' },
];

export const convFilterId = (id) => (CONV_FILTERS.some((item) => item.id === id) ? id : 'all');

const time = (ts) => Date.parse(ts);
const real = (item) => item.key !== 'me' && !item.key.startsWith('task:'); // notes are not conversations (§2.13)
// `chatTasks` — the head's list (chatlinks.js chatTasks, given by the feed): the tasks of its messages and those its person has a role
// in (owner, 2026-12-30: a chat linked to a task makes its contact «Участник», with no message of theirs in it).
const hasTask = (item) => (item.chatTasks ?? item.tasks).some((task) => isOpen(task) && !task.filed && !task.unconfirmed);
const IN_GROUP = {
  all: (item) => Boolean(item.queue?.waiting),
  new: (item) => item.queue?.section === 'new',
  decide: (item) => item.queue?.section === 'decide',
  tasks: hasTask,
  read: (item) => item.queue?.section === 'read',
};

// The conversations of a group: the newest message first (the archive — the last handled first). A conversation that
// waits for nothing carries `handledAt`, which its tile says as «разобрана …».
export function filterConversations(list, id) {
  const real_ = list.filter(real);
  if (id === 'archive') return archiveList(real_);
  const group = IN_GROUP[convFilterId(id)];
  return real_.filter(group).map((item) => (item.queue?.waiting ? item : { ...item, handledAt: handledAt(item) }))
    .sort((a, b) => time(b.last) - time(a.last) || a.key.localeCompare(b.key));
}

// How many conversations each group holds: { all, new, decide, tasks, read, archive }. `reminders` — notes have fired:
// their one tile counts in «Все» and «Непрочитанные».
export function filterCounts(list, { reminders = false } = {}) {
  const tile = (id) => (reminders && (id === 'all' || id === 'new') ? 1 : 0);
  return Object.fromEntries(CONV_FILTERS.map(({ id }) => [id, id === 'archive' ? archiveList(list.filter(real)).length : list.filter((item) => real(item) && IN_GROUP[id](item)).length + tile(id)]));
}

const KEY = 'stream.convFilter';
const listeners = new Set();
let current = (() => { try { return convFilterId(localStorage.getItem(KEY)); } catch { return 'all'; } })();

export const convFilter = {
  get: () => current,
  set(id) {
    const next = convFilterId(id);
    if (next === current) return;
    current = next;
    try { localStorage.setItem(KEY, next); } catch { /* storage may be blocked */ }
    for (const listener of listeners) listener(next);
  },
  onChange: (listener) => { listeners.add(listener); },
};
