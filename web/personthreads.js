// Project raw chat queues into personal conversations without rewriting any message or address.
import { chatOwners } from './contactlinks.js';
import { queueList } from './queue.js';
import { latestReply } from './conversations.js';

const ordered = (views) => views.sort((a, b) => a.event.ts.localeCompare(b.event.ts));
const tasksOf = (parts) => [...new Map(parts.flatMap((p) => p.tasks).map((task) => [task.id, task])).values()];

export function actionParts(thread) {
  const parts = thread.parts ?? [thread];
  const waiting = parts.filter((p) => p.queue?.waiting);
  return waiting.length ? waiting : parts;
}

function combine(person, parts) {
  if (parts.length === 1) {
    const tile = { ...parts[0], person, parts, title: person.name || parts[0].title };
    return { tile, history: tile };
  }
  const active = actionParts({ parts });
  const lead = active[0]; // conversations() orders the raw list newest first
  const views = ordered(active.flatMap((p) => p.views));
  const priority = queueList(active)[0] ?? lead;
  const queue = { ...priority.queue,
    unread: active.reduce((sum, p) => sum + p.queue.unread, 0),
    pending: ordered(active.flatMap((p) => p.queue.pending)),
  };
  const tile = { ...lead, person, parts, queue, views, title: person.name || lead.title,
    tasks: tasksOf(active), channels: [...new Set(active.flatMap((p) => p.channels))],
    reply: latestReply(views), archived: parts.every((p) => p.archived) };
  const history = active.length === parts.length ? tile : { ...tile,
    views: ordered(parts.flatMap((p) => p.views)), tasks: tasksOf(parts),
    channels: [...new Set(parts.flatMap((p) => p.channels))] };
  return { tile, history };
}

export function personThreads(chats, people) {
  const owners = chatOwners(people);
  const groups = new Map();
  const byKey = new Map();
  const list = [];
  for (const chat of chats) {
    const person = !chat.group && /^(tg:\d+|tel:.+|mail:.+|wa:.+|viber:.+|user:.+)$/.test(chat.key) && owners.get(chat.key);
    if (!person) {
      list.push(chat);
      byKey.set(chat.key, chat);
      continue;
    }
    if (!groups.has(person)) groups.set(person, []);
    groups.get(person).push(chat);
  }
  for (const [person, parts] of groups) {
    const { tile, history } = combine(person, parts);
    list.push(tile);
    for (const { key } of parts) byKey.set(key, { ...history, key });
  }
  list.sort((a, b) => Date.parse(b.last) - Date.parse(a.last));
  return { list, byKey };
}
