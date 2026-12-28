// The channel «Задачи» in Stream's «Чат» (project app stage 3): a person's comments in my tasks are their conversation with me, my comment
// in a task stands in the conversations of its people, an answer goes to one of their tasks, the comment rings. Made-up names.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatNotices, type ChatNotice } from '../src/push/chatnotices.ts';
import { LiveFeed } from '../src/server/live.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversationOf, conversations } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatOf, project } from '../web/projection.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks, tasksByMessage } from '../web/taskfold.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldProjects } from '../web/projects.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { projectReaders } from '../web/projectaccess.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { readerIds } from '../web/given.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { commentLine, personTasks } from '../web/taskchat.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { defaultRoute, routesFor } from '../web/channelpicker.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { personThreads } from '../web/personthreads.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { reachRows } from '../web/reachicons.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { messengerLabel } from '../web/tgbubble.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { rememberUsers } from '../web/parties.js';

const ANNA = '5301e4ca-6f5d-45e6-8892-009886a4c928';
const PETR = '7a1b2c3d-1111-4222-8333-944455556666';
let n = 0;
const at = (minute: number) => `2026-12-25T10:${String(minute).padStart(2, '0')}:00.000Z`;
const comment = (task: string, author: string, minute: number, text: string, name?: string) => ({ id: `m${++n}`, schema_version: 1, source: 'app', author, ts: at(minute), received_at: at(minute), kind: 'text',
  payload: { text, data: { comment: { task, shared: true, ...(name ? { name } : {}) } } } });
const make = (id: string, data: Record<string, unknown>, minute = 0) => ({ id: `c${++n}`, schema_version: 1, source: 'app', author: 'me', ts: at(minute), kind: 'task_change', payload: { ref: { type: 'task', id }, data: { task: { op: 'create', ...data } } } });
const build = (events: any[]) => {
  const tasks = foldTasks(events);
  const byMessage = tasksByMessage(tasks);
  for (const event of events) if (event.payload.data?.comment) tasks.find((task: any) => task.id === event.payload.data.comment.task)?.messages.push(event.id);
  const views = project(events).map((view: any) => ({ ...view, taskIds: [...(byMessage.get(view.id) ?? []), ...(view.event.payload.data?.comment ? [view.event.payload.data.comment.task] : [])] }));
  return { tasks, views };
};

test('a person\'s comment is their conversation «Задачи»; mine stays in the task', () => {
  const theirs = comment('t1', `contact:user:${ANNA}`, 1, 'Буду в 14:00', 'Анна');
  const ours = comment('t1', 'me', 2, 'Хорошо');
  assert.equal(conversationOf(theirs), `user:${ANNA}`);
  assert.equal(conversationOf(ours), 'task:t1');
  assert.deepEqual(chatOf(theirs), { key: `tasks|${ANNA}|t1`, account: 'tasks', chat_id: ANNA, task: 't1', title: 'Анна', group: false });
  assert.equal(chatOf(ours), null);
});

test('my comment in a task stands in the conversation of each of its people; the newest is the answer', () => {
  const events = [
    make('t1', { title: 'Камера на складе', roles: { executors: [`user:${ANNA}`, `user:${PETR}`] } }),
    make('t2', { title: 'Роутер в офисе', roles: { executors: [`user:${ANNA}`] } }),
    comment('t1', `contact:user:${ANNA}`, 1, 'Буду в 14:00', 'Анна'),
    comment('t2', `contact:user:${PETR}`, 2, 'А мне туда?', 'Пётр'),
    comment('t1', 'me', 3, 'Хорошо, жду фото'),
  ];
  const { tasks, views } = build(events);
  const list = conversations(views, tasks, { now: new Date(at(30)), config: { queue: { since: '2026-12-01T00:00:00' } } });
  const anna = list.find((item: any) => item.key === `user:${ANNA}`);
  const petr = list.find((item: any) => item.key === `user:${PETR}`);
  assert.equal(anna.title, 'Анна');
  assert.deepEqual(anna.channels, ['tasks']);
  assert.deepEqual(anna.views.map((view: any) => view.event.payload.text), ['Буду в 14:00', 'Хорошо, жду фото']);
  assert.equal(anna.reply.key, `tasks|${ANNA}|t1`, 'answered in the task of their message');
  assert.deepEqual(petr.views.map((view: any) => view.event.payload.text), ['А мне туда?', 'Хорошо, жду фото'], 'an executor of t1 sees my comment there too');
  assert.equal(anna.queue.unread, 0, 'my answer after theirs: nothing waits');
});

test('the answer goes to one of their open tasks, the one they wrote in last first', () => {
  const events = [
    make('t1', { title: 'Камера на складе', roles: { executors: [`user:${ANNA}`] } }),
    make('t2', { title: 'Роутер в офисе', roles: { executors: [`user:${ANNA}`] } }),
    make('t3', { title: 'Чужая задача', roles: { executors: ['me'] } }),
    make('t4', { title: 'Закрытая', status: 'done', roles: { executors: [`user:${ANNA}`] } }),
    comment('t2', `contact:user:${ANNA}`, 5, 'Готово, фото в задаче', 'Анна'),
  ];
  const { tasks, views } = build(events);
  assert.deepEqual(personTasks(ANNA, tasks, views).map((task: any) => task.id), ['t2', 't1']);
  const thread = { key: `user:${ANNA}`, title: 'Анна', views, reply: chatOf(events.at(-1)) };
  const routes = routesFor(thread, [], [], [], tasks);
  assert.deepEqual(routes.map((route: any) => [route.task, route.taskTitle]), [['t2', 'Роутер в офисе'], ['t1', 'Камера на складе']]);
  assert.equal(defaultRoute(thread, routes, null).task, 't2');
  const closed = { ...thread, reply: { key: `tasks|${ANNA}|t4`, account: 'tasks' } };
  assert.equal(defaultRoute(closed, routes, null).task, 't2', 'their task is closed: another of theirs');
});

test('members of the project read my comments in its tasks: «Все задачи» every one, «Только свои» their own', () => {
  const project = { id: 'p1', schema_version: 1, source: 'app', author: 'me', ts: at(0), kind: 'project_change', payload: { ref: { type: 'project', id: 'p1' }, data: { project: { op: 'create', title: 'Сайт мастерской',
    members: [{ user: ANNA, sees: 'all', money: false }, { user: PETR, sees: 'own', money: false }] } } } };
  const events = [project, make('t1', { title: 'Тексты для главной', project: 'p1' }), make('t2', { title: 'Форма заявки', project: 'p1', roles: { executors: [`user:${PETR}`] } })];
  const tasks = foldTasks(events);
  const byId = new Map(foldProjects(events).map((item: any) => [item.id, item]));
  for (const task of tasks) task.readers = projectReaders(task, byId);
  const t1 = tasks.find((task: any) => task.id === 't1');
  const t2 = tasks.find((task: any) => task.id === 't2');
  assert.deepEqual(readerIds(t1), [ANNA]);
  assert.deepEqual(readerIds(t2).sort(), [ANNA, PETR].sort());
  assert.equal(commentLine({ ...t2, stageNow: { title: 'В работе' }, works: [{ note: 'm9' }, { note: 'm9' }, { note: 'x' }] }, foldProjects(events), 'm9').rows, '→ 2 строки в ходе работы');
  assert.equal(commentLine({ ...t2, stageNow: { title: 'В работе' } }, foldProjects(events)).text, 'Форма заявки · Сайт мастерской · В работе');
});

test('a person\'s comment rings as their chat «Задачи»; my comment in that task stops it', () => {
  let now = Date.parse(at(10));
  const store = new Map<string, JournalEvent>();
  const live = new LiveFeed();
  const sent: ChatNotice[] = [];
  const notices = new ChatNotices({ store: { getEvent: (id: string) => store.get(id), readSync: { isRead: () => false } } as never, live, send: (notice) => sent.push(notice), quiet: () => ({ on: false, from: '22:00', to: '08:00', tz: 'UTC' }), now: () => now });
  const publish = (event: any) => { const full = { ...event, ts: new Date(now).toISOString(), received_at: new Date(now).toISOString() } as JournalEvent; store.set(full.id, full); live.publish(full); };
  const message = comment('t1', `contact:user:${ANNA}`, 10, 'Буду в 14:00', 'Анна');
  publish(message);
  assert.deepEqual(sent[0], { title: 'Анна · Задачи', body: 'Буду в 14:00', tag: `chat:user:${ANNA}`, chat: `user:${ANNA}`, message: message.id, badge: 1, urgent: false });
  now += 61_000; notices.tick();
  assert.equal(sent.length, 2, 'repeats while unread');
  publish(comment('t2', 'me', 11, 'Другая задача'));
  assert.equal(notices.unread, 1, 'a comment in another task does not answer');
  publish(comment('t1', 'me', 12, 'Хорошо'));
  assert.equal(notices.unread, 0);
});

test('a person with the app: the conversation joins their card, and the card has the icon «Задачи»', () => {
  const person = { id: 'p1', name: 'Анна Тестова', points: ['tel:+48500000001', `user:${ANNA}`], user: ANNA };
  const chat = (key: string, last: string) => ({ key, title: key, views: [], tasks: [], channels: [], last, group: false, queue: { unread: 1, pending: [], waiting: true } });
  const { list } = personThreads([chat(`user:${ANNA}`, at(5)), chat('tel:+48500000001', at(3))], [person]);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].parts.map((part: any) => part.key), [`user:${ANNA}`, 'tel:+48500000001']);
  const rows = reachRows(person, { conversations: list, people: [person] }).rows;
  assert.deepEqual(rows.at(-1), { number: null, title: 'Задачи', items: [{ kind: 'tasks', user: ANNA, used: true }] });
  assert.deepEqual(reachRows(person, { conversations: [], people: [person] }).rows.at(-1).items[0].used, false);
});

test('an answer a person of the app wrote to a client says whose it is (tasks app manager, stage 2)', () => {
  rememberUsers([{ id: ANNA, name: 'Анна' }]);
  const answer = { id: 'o1', author: 'me', kind: 'text', payload: { text: 'Завтра в 10', data: { outbound: { connector: 'viber', chat_id: '+48500000077', chat_title: 'Иван', by: `user:${ANNA}` } } } };
  assert.equal(messengerLabel(answer).by, 'Анна');
  assert.equal(messengerLabel({ ...answer, payload: { text: 'x', data: { outbound: { connector: 'viber', chat_id: '+48500000077' } } } }).by, null, 'the owner\'s own answer');
});
