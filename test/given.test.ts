import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { answerChange, asComment, asNote, unanswered, commentsShared, giveChange, prepareChange, refusedText, setCommentsShared, sharePart, takeBackChange, watchersOf } from '../web/given.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { clientFacts, visibleFacts } from '../web/givesheet.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { buildModel, modelKey } from '../web/feedmodel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxOf } from '../web/boxes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldTasks } from '../web/taskfold.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { partyName, partyOf, rememberUsers } from '../web/parties.js';
import { partyOf as serverPartyOf } from '../src/tasks/parties.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskLog } from '../web/tasklog.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { syncEntries } from '../web/sync.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { pushWay } from '../web/push.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { commentViews, continuable } from '../web/cardtalk.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskParties } from '../web/participants.js';

// The client's side of a task given to a person (CONCEPT.md §2.16). Made-up people.
const OLEG = '10000000-0000-4000-8000-000000000001';
const ANNA = '10000000-0000-4000-8000-000000000002';
const TASK = '20000000-0000-4000-8000-000000000001';
rememberUsers([{ id: OLEG, name: 'Олег' }, { id: ANNA, name: 'Анна' }]);
let tick = 0;
const event = (kind: string, payload: object, extra = {}) => ({ id: crypto.randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date(Date.parse('2026-12-14T10:00:00Z') + 1000 * tick++).toISOString(), kind, payload, ...extra });
const change = (task: object, extra = {}) => event('task_change', { ref: { type: 'task', id: TASK }, data: { task } }, extra);
const given = (extra = {}) => ({ id: TASK, title: 'Поставить камеру', status: 'inbox', due: null, items: [], works: [], roles: { author: `user:${OLEG}`, responsible: `user:${OLEG}`, executors: ['me'], controller: `user:${OLEG}`, watchers: [], counterparty: null, members: [] },
  assignee: 'me', filed: false, messages: [], history: [], createdBy: `contact:user:${OLEG}`, createdAt: '2026-12-14T09:00:00.000Z', updatedAt: '2026-12-14T09:00:00.000Z', given: { keeper: OLEG, state: 'offered', at: '', client: null }, comments: [], ...extra });
const shared = (tasks: object[]) => ({ me: ANNA, name: 'Анна', people: [{ id: OLEG, name: 'Олег' }], tasks });

test('a given task lies in «Входящие»; the day I set shows at once and then is the task\'s', () => {
  const now = new Date('2026-12-14T12:00:00');
  const offered = buildModel([], [], {}, shared([given()])).tasks[0];
  assert.deepEqual([boxOf(offered, now), sharePart(offered), offered.comments, unanswered([offered]).length], ['inbox', 'от: Олег · новая', undefined, 1]);
  const accepted = given({ status: 'todo', given: { keeper: OLEG, state: 'accepted', at: '', client: null } });
  const planned = buildModel([], [{ event: change({ op: 'update', start: { date: '2026-12-14', time: null }, priority: 2 }) }], {}, shared([accepted])).tasks[0];
  const sent = buildModel([], [], {}, shared([{ ...accepted, start: { date: '2026-12-14', time: null }, priority: 2 }])).tasks[0];
  assert.deepEqual([sent.priority, boxOf(sent, now)], [2, 'today'], 'the keeper\'s view carries it once sent');
  assert.deepEqual([planned.title, planned.priority, boxOf(planned, now)], ['Поставить камеру', 2, 'today']);
  assert.equal(boxOf({ ...planned, status: 'review' }, now), 'waiting', 'shown to the keeper: their turn');
  // What waits in the queue shows at once; a task taken back is gone with my plans for it.
  const queued = [{ event: change({ op: 'update', status: 'doing' }) }];
  assert.equal(buildModel([], queued, {}, shared([accepted])).tasks[0].status, 'doing');
  assert.deepEqual(buildModel([change({ op: 'update', priority: 2 })], [], {}, shared([])).tasks, []);
  assert.notEqual(modelKey(1, [], {}, 'd', 1), modelKey(1, [], {}, 'd', 2));
});

test('a shared comment is in its task and in the conversation with its writer, not a note (project app stage 3)', () => {
  const theirs = event('text', { text: 'Когда сможете?', data: { comment: { task: TASK, shared: true } } }, { author: `contact:user:${OLEG}` });
  const model = buildModel([], [], {}, shared([given({ comments: [theirs] })]));
  assert.deepEqual([partyName(partyOf(theirs.author)), serverPartyOf(theirs.author)], ['Олег', `user:${OLEG}`], 'by name, not by a code');
  assert.deepEqual(taskLog({ history: [{ ts: theirs.ts, author: theirs.author, change: { op: 'update', status: 'todo' } }] }, { nameOf: partyName })[0].who, 'Олег');
  assert.deepEqual(model.tasks[0].messages, [theirs.id]);
  assert.equal(model.convKeys.get(theirs.id), `user:${OLEG}`);
  assert.deepEqual(commentViews(model.projected).map((view: { id: string }) => view.id), [theirs.id]);
  const entry = asComment({ event: event('text', { text: 'Завтра', tags: ['#дом'], data: { continuation: { target: 'x', on: true } } }, { reply_to: 'y' }), files: [] }, TASK);
  assert.deepEqual([entry.event.payload, entry.event.reply_to], [{ text: 'Завтра', data: { comment: { task: TASK, shared: true } } }, undefined]);
  assert.deepEqual(asNote(entry, 'new').event.payload, { text: 'Завтра' });
});

test('the day and priority of a given task are the keeper\'s view; an old plan of mine does not cover it, one not sent yet does', () => {
  const old = event('task_change', { ref: { type: 'task', id: TASK }, data: { task: { op: 'update', start: { date: '2026-01-01', time: null }, priority: 1, remind_at: '2026-12-31T08:00:00.000Z' } } });
  const fresh = event('task_change', { ref: { type: 'task', id: TASK }, data: { task: { op: 'update', priority: 3 } } });
  const base = given({ start: { date: '2027-02-02', time: null }, priority: 2 });
  const [kept] = foldTasks([old], { given: [base] });
  assert.deepEqual([kept.start, kept.priority, kept.remindAt], [{ date: '2027-02-02', time: null }, 2, '2026-12-31T08:00:00.000Z']);
  const [queued] = foldTasks([old, fresh], { given: [base], pending: new Set([fresh.id]) });
  assert.equal(queued.priority, 3, 'what I set and the server has not seen yet shows at once');
});

test('a shared comment is not continued by a note: it lives in its writer\'s journal (found 2026-12-25, «Только мне» stuck at 422)', () => {
  const theirs = { id: 'c1', event: event('text', { text: 'Ключ у охраны', data: { comment: { task: TASK, shared: true } } }, { author: `contact:user:${OLEG}` }) };
  const mine = { id: 'n1', event: event('text', { text: 'Заметка', data: { written_in: 'task' } }) };
  assert.equal(continuable(theirs), null);
  assert.equal(continuable(mine), mine);
  assert.equal(continuable(null), null);
});

test('an old plan of mine stays while the task\'s own day was never set; once it was, the task\'s wins (review 2026-12-25, I3)', () => {
  const old = event('task_change', { ref: { type: 'task', id: TASK }, data: { task: { op: 'update', start: { date: '2026-12-20', time: null }, priority: 2 } } });
  const [kept] = foldTasks([old], { given: [given({ history: [] })] });
  assert.deepEqual([kept.start, kept.priority], [{ date: '2026-12-20', time: null }, 2], 'nothing shared yet: my old plan is not lost');
  const cleared = given({ start: null, history: [{ ts: '2026-12-25T10:00:00Z', author: `contact:user:${OLEG}`, change: { op: 'update', start: null } }] });
  assert.equal(foldTasks([old], { given: [cleared] })[0].start, null, 'the day was set and taken away: the old plan does not come back');
});

test('a member\'s «Только мне» in a task of the project is theirs (review 2026-12-25, C1)', () => {
  const member = given({ given: { keeper: OLEG, state: 'accepted', via: 'project', project: 'p1', sees: 'own' } });
  assert.deepEqual(prepareChange(member, { op: 'update', add: ['n1'] }), { change: { op: 'update', add: ['n1'] }, refused: [] });
});

test('what only the keeper changes is taken out of my change, and said', () => {
  const task = given();
  assert.deepEqual(prepareChange(task, { op: 'update', due: '2026-12-20', start: null, status: 'todo', proposed: null }), { change: { op: 'update', start: null, status: 'todo' }, refused: ['срок'] });
  const none = prepareChange(task, { op: 'update', title: 'x', note: 'y' });
  assert.deepEqual([none.change, refusedText(none.refused)], [null, 'Меняет тот, кто поручил: название, описание']);
  assert.match(refusedText(prepareChange(task, { op: 'update', status: 'cancelled', trashed: true }).refused), /можете отказаться/);
  assert.deepEqual(prepareChange(task, { op: 'update', status: 'todo', roles: { executors: ['me'] } }), { change: { op: 'update', status: 'todo' }, refused: [] });
  assert.deepEqual(prepareChange(task, answerChange(ANNA, 'declined', ' занята ')).change, { op: 'update', share_set: [{ user: ANNA, state: 'declined', reason: 'занята' }] });
});

test('my task is given, handed to another, taken back; done by someone else by hand, its holder is let go', () => {
  const mine = { id: TASK, status: 'inbox', roles: { executors: ['me'] } };
  const give = giveChange(mine, ANNA, { phone: '+1' });
  assert.deepEqual(give, { op: 'update', share: { mode: 'one', client: { phone: '+1' } }, share_set: [{ user: ANNA, state: 'offered' }], roles: { executors: [`user:${ANNA}`], controller: 'me' }, status: 'todo' });
  const task = buildModel([change({ op: 'create', title: 'Моя', status: 'todo' }), change(give)], [], {}, null).tasks[0];
  assert.deepEqual([sharePart(task), watchersOf(task), boxOf(task)], ['Анна · ждёт ответа', ['Анна'], 'waiting']);
  assert.deepEqual(taskParties(task, []).external, [], 'no chat tile for a person of the app: the talk is the comments');
  assert.equal(boxOf({ ...task, status: 'review' }), 'today', 'my check is the next step');
  assert.deepEqual(giveChange(task, OLEG).share_set, [{ user: ANNA, state: 'revoked' }, { user: OLEG, state: 'offered' }]);
  assert.deepEqual(takeBackChange(task).share_set, [{ user: ANNA, state: 'revoked' }]);
  assert.deepEqual(prepareChange(task, { op: 'update', roles: { executors: ['name:Пётр'] } }).change.share_set, [{ user: ANNA, state: 'revoked' }]);
  assert.equal(prepareChange(task, { op: 'update', due: null }).change.share_set, undefined);
  assert.equal(commentsShared(task), true);
  setCommentsShared(TASK, false);
  assert.equal(commentsShared(task), false);
  setCommentsShared(TASK, true);
  assert.equal(commentsShared({ id: 'x' }), false, 'nobody to see it');
});

test('the window says what will be seen: no sums, no notes, the client only by choice', () => {
  const types = [{ id: 'w', title: 'Работа', role: 'line' }, { id: 'p', title: 'Оплата', role: 'payment' }];
  const facts = visibleFacts({ title: 'Камера', due: '2026-12-25', note: 'У входа', items: [{}, {}], works: [{ type: 'w', text: 'x', price: 5 }, { type: 'p', text: 'y', price: 9 }, { type: null, text: 'за 280' }] }, { types, notes: 2, messages: 4 });
  assert.deepEqual(facts, { seen: ['Срок: 25.12.2026', 'Описание: У входа', 'Пункты: 2', 'Работы без сумм: 1'], hidden: ['переписку (4)', 'ваши заметки (2)', 'суммы', 'проект, метки и ваши планы'] });
  assert.deepEqual(clientFacts({ counterparty: { title: 'Кафе', address: 'ул. Тестовая, 1' }, person: { name: 'Иван', phones: ['+1'] } }).map((fact: { key: string; value: string }) => [fact.key, fact.value]), [['name', 'Кафе'], ['phone', '+1'], ['address', 'ул. Тестовая, 1']]);
  assert.deepEqual(clientFacts({}), []);
});

test('the queue: the device keeps the personal part and asks for the rest; a change of a task taken back is let go', async () => {
  const entries = [{ event: change({ op: 'update', priority: 1 }), files: [] }, { event: change({ op: 'update', status: 'done' }), files: [] }, { event: change({ op: 'update', status: 'todo' }), files: [] }];
  const kept: unknown[] = [], gone: string[] = [], left = new Map(entries.map((entry) => [entry.event.id, entry]));
  let asked = 0;
  const answers = [[201, { routed: true, event: { id: 'own' } }], [201, { routed: true, event: null }], [410, { error: '410 Задача больше не у вас' }]] as const;
  const ok = await syncEntries({ list: async () => entries, save: async () => {}, remove: async (id: string) => { left.delete(id as never); }, onRouted: async () => { asked += 1; }, onGone: async (_entry: unknown, message: string) => { gone.push(message); } }, 'token',
    (async () => { const [status, body] = answers[kept.length + gone.length + asked - kept.length]!; return new Response(JSON.stringify(body), { status }); }) as never, async (saved: unknown) => { kept.push(saved); });
  assert.deepEqual([ok, kept, asked, gone, left.size], [true, [{ id: 'own' }], 2, ['410 Задача больше не у вас'], 0]);
});

test('a notification can be allowed here, on the home screen, or not at all', () => {
  const at = (over: object) => pushWay({ supported: true, permission: 'default', subscribed: false, ios: false, standalone: false, ...over });
  assert.deepEqual([at({}), at({ permission: 'granted', subscribed: true }), at({ permission: 'granted' }), at({ permission: 'denied' }), at({ supported: false, ios: true }), at({ supported: false })], ['off', 'on', 'off', 'denied', 'install', 'none']);
});
