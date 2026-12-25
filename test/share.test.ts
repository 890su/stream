import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { SHARE_FIELDS } from '../web/sharefields.js';
import { splitChange } from '../src/share/split.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';
import { readUntil } from './helpers.ts';
import { taskEvent, textEvent, world, type Any } from './shareworld.ts';

// A task given to a person of the tasks app (CONCEPT.md §2.16) over real HTTP. Made-up people and tasks.
const WORK = JSON.parse(readFileSync('registry/works.json', 'utf8')).types as { id: string; title: string; role?: string }[];
const typeId = (title: string) => WORK.find((type) => type.title === title)!.id;
const answer = (user: string, state: string, reason?: string) => ({ share_set: [{ user, state, ...(reason ? { reason } : {}) }] });

test('every field of a task has its place in the table: what is seen and where a change goes', () => {
  const schema = JSON.parse(readFileSync('contracts/event.schema.json', 'utf8'));
  const contract = Object.keys(schema.properties.payload.properties.data.properties.task.properties).sort();
  assert.deepEqual(Object.keys(SHARE_FIELDS).sort(), contract, 'a new field of the contract is decided in web/sharefields.js');
});

test('given, accepted, done, checked: one task, both see it, each is told of the other', () => world(async (w) => {
  const anna = await w.person('Анна');
  const id = await w.give(w.owner, anna);
  assert.deepEqual(await w.told(), ['Анна ← Олег: новая задача | Поставить камеру']);
  const { me, people, tasks } = await anna.shared();
  assert.deepEqual([me, people.map((item) => item.name)], [anna.id, ['Олег']]);
  assert.deepEqual([tasks[0]!.title, tasks[0]!.status, tasks[0]!.given.state, tasks[0]!.roles.executors, tasks[0]!.roles.controller], ['Поставить камеру', 'inbox', 'offered', ['me'], `user:${w.owner.id}`]);

  assert.equal((await anna.change(id, answer(anna.id, 'accepted'))).status, 201);
  assert.deepEqual(await w.told(), ['Олег ← Анна: принято | Поставить камеру']);
  await anna.change(id, { status: 'done' });
  assert.deepEqual(await w.told(), ['Олег ← Анна: на проверке | Поставить камеру']);
  assert.equal((await anna.shared()).tasks[0]!.status, 'review', 'under control the work is shown for checking');
  await w.owner.change(id, { status: 'todo' });
  assert.deepEqual(await w.told(), ['Анна ← Вернули в работу | Поставить камеру']);
  await anna.change(id, { status: 'done' });
  await w.told();
  await w.owner.change(id, { status: 'done' });
  assert.deepEqual(await w.told(), ['Анна ← Работа принята | Поставить камеру']);
  await w.owner.change(id, { due: '2026-12-25' });
  assert.deepEqual(await w.told(), ['Анна ← Новый срок: 25.12 | Поставить камеру']);
}));

test('a refusal returns the task with the reason; taken back, it is gone and closed to changes', () => world(async (w) => {
  const anna = await w.person('Анна');
  const id = await w.give(w.owner, anna);
  await w.told();
  await anna.change(id, answer(anna.id, 'declined', 'в отъезде'));
  assert.deepEqual(await w.told(), ['Олег ← Анна: отказ | Поставить камеру — в отъезде']);
  assert.deepEqual((await anna.shared()).tasks, []);
  const events = w.store.triage.taskEvents(id);
  const last = events.at(-1)!;
  assert.deepEqual([last.author, (last.payload.data!.task as Any).status, (last.payload.data!.task as Any).roles.executors], [`contact:user:${anna.id}`, 'inbox', ['me']]);

  const second = await w.give(w.owner, anna, 'Вторая');
  await anna.change(second, answer(anna.id, 'accepted'));
  await w.owner.change(second, { ...answer(anna.id, 'revoked'), roles: { executors: ['me'], controller: null } });
  assert.ok((await w.told()).includes('Анна ← Задачу забрали | Вторая'));
  assert.deepEqual((await anna.shared()).tasks, []);
  const late = await anna.change(second, { status: 'done' });
  assert.equal(late.status, 410);
  assert.match(late.body.error, /Задача больше не у вас/);
  assert.equal((await anna.put(textEvent('поздно', { comment: { task: second, shared: true } }))).status, 410);
}));

// Every field of the contract is filled with a mark; what the person may see carries «видно», all the rest «СЕКРЕТ».
test('nothing of the keeper leaks: marks in every field, the history, the notes, the correspondence, the money', () => world(async (w) => {
  const anna = await w.person('Анна');
  const ids = { project: randomUUID(), context: randomUUID(), goal: randomUUID(), counterparty: randomUUID(), type: randomUUID() };
  const base = (kind: string, ref: string, key: string, refId: string, data: Any) => ({ ...taskEvent(refId, {}), kind, payload: { ref: { type: ref, id: refId }, data: { [key]: { op: 'create', ...data } } } });
  for (const event of [base('project_change', 'project', 'project', ids.project, { title: 'СЕКРЕТ проект' }), base('context_change', 'context', 'context', ids.context, { title: 'СЕКРЕТ контекст' }),
    base('goal_change', 'goal', 'goal', ids.goal, { title: 'СЕКРЕТ цель' }), base('counterparty_change', 'counterparty', 'counterparty', ids.counterparty, { title: 'СЕКРЕТ клиент' }),
    base('work_type_change', 'work_type', 'work_type', ids.type, { title: 'Видно: свой вид', role: 'line', params: [{ id: 'sum', title: 'СЕКРЕТ', kind: 'money' }, { id: 'model', title: 'Модель', kind: 'text' }] })]) assert.equal((await w.owner.put(event)).status, 201, JSON.stringify(event.payload));
  const note = textEvent('СЕКРЕТ заметка');
  await w.owner.put(note);
  const id = randomUUID();
  const line = (type: string | null, text: string, extra: Any = {}) => ({ id: randomUUID(), at: new Date().toISOString(), type, text, ...extra });
  await w.owner.put(taskEvent(id, { op: 'create', title: 'СЕКРЕТ прежнее название', status: 'todo', add: [note.id], note: 'СЕКРЕТ прежнее описание', roles: { author: 'me', responsible: 'me', executors: ['me'], members: ['name:СЕКРЕТ участник', 'tel:+375290000077'], counterparty: 'name:СЕКРЕТ' },
    project: ids.project, section: 'secret-section', context: ids.context, goal: ids.goal, counterparty: ids.counterparty, tags_add: ['#секрет'], draft: 'СЕКРЕТ черновик', resume_note: 'СЕКРЕТ остановка', counterparty_hint: 'СЕКРЕТ', person: 'СЕКРЕТ',
    waiting_for: { party: 'name:СЕКРЕТ', since: '2026-12-01T10:00:00Z' }, report: { note: 'видно: итог', cost: 777001, expenses: 777002, currency: 'PLN' },
    works_set: [line(typeId('Работа'), 'видно: монтаж', { cost: 777003, price: 777004, currency: 'PLN', act: true, said: 'СЕКРЕТ фраза', qty: 90, unit: 'min' }), line(null, 'СЕКРЕТ камера за 777005'),
      line(typeId('Договорённость'), 'СЕКРЕТ договорились', { price: 777006, currency: 'PLN' }), line(typeId('Оплата'), 'СЕКРЕТ аванс', { price: 777007, currency: 'PLN' }), line(ids.type, 'видно: кабель', { fields: { sum: 777008, model: 'видно: UTP' } })] }));
  await w.owner.change(id, { title: 'видно: название', note: 'видно: описание', items_add: [{ id: 'i1', text: 'видно: пункт' }] });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const gave = await w.owner.change(id, { share: { mode: 'one', client: { phone: 'видно: +375290000088' } }, share_set: [{ user: anna.id, state: 'offered' }], roles: { executors: [`user:${anna.id}`], controller: 'me' } });
  assert.equal(gave.status, 201, gave.body.error);
  await w.owner.change(id, { tags_add: ['#секрет2'], priority: 3, note: 'видно: новое описание', start: { date: '2031-01-01', time: null }, works_set: [line(typeId('Расходники'), 'видно: коннекторы', { cost: 777009, currency: 'PLN' })] });
  const own = textEvent('СЕКРЕТ комментарий только мне');
  await w.owner.put(own);
  await w.owner.change(id, { add: [own.id] });
  await w.owner.put(textEvent('видно: общий комментарий', { comment: { task: id, shared: true } }));

  for (const path of ['/api/shared', '/api/events', '/api/directory', '/api/me', '/api/push']) {
    const text = await (await anna.call(path)).text();
    for (const secret of ['СЕКРЕТ', 'секрет', 'secret', '7770', '375290000077', note.id, own.id, ...Object.values(ids)]) assert.ok(!text.includes(secret), `${path} shows ${secret}: …${text.slice(Math.max(0, text.indexOf(secret) - 80), text.indexOf(secret) + 40)}`);
  }
  const [seen] = (await anna.shared()).tasks as [Any];
  assert.deepEqual([seen.title, seen.note, seen.items[0].text, seen.report.note, seen.given.client.phone], ['видно: название', 'видно: новое описание', 'видно: пункт', 'видно: итог', 'видно: +375290000088']);
  assert.deepEqual([seen.start, seen.priority], [{ date: '2031-01-01', time: null }, 3], 'the day and the priority are the task\'s, seen by both (design 2026-12-25-tasks-app-manager)');
  assert.deepEqual(seen.works.map((item: Any) => [item.text, item.type_name ?? null, item.fields?.model ?? null]), [['видно: монтаж', null, null], ['видно: кабель', 'Видно: свой вид', 'видно: UTP'], ['видно: коннекторы', null, null]]);
  assert.deepEqual(seen.comments.map((item: Any) => item.payload.text), ['видно: общий комментарий']);
  assert.ok((await w.told()).every((line2) => !/СЕКРЕТ|7770|375290/.test(line2)));
}));

test('the day, someday and priority are the task\'s, the reminder stays theirs; the title, the term and another\'s lines are not theirs to change', () => world(async (w) => {
  const anna = await w.person('Анна');
  const id = await w.give(w.owner, anna, 'Поставить камеру', { works_set: [{ id: 'mine', at: '2026-12-14T10:00:00Z', type: typeId('Работа'), text: 'Осмотр', price: 100, currency: 'PLN' }], report: { cost: 500, currency: 'PLN' } });
  const day = await anna.change(id, { start: { date: '2027-03-03', time: null }, priority: 2, someday: false, status: 'todo', remind_at: '2027-03-02T08:00:00.000Z' });
  assert.deepEqual(Object.keys(day.body.event.payload.data.task).sort(), ['op', 'remind_at'], 'the device keeps only the reminder');
  const written = w.store.triage.taskEvents(id).at(-1)!.payload.data!.task as Any;
  assert.deepEqual([written.start, written.priority, written.someday, written.remind_at], [{ date: '2027-03-03', time: null }, 2, false, undefined], 'the owner has the day she planned');
  assert.deepEqual([(await anna.shared()).tasks[0]!.start, (await anna.shared()).tasks[0]!.priority], [{ date: '2027-03-03', time: null }, 2]);
  assert.equal((await anna.shared()).tasks[0]!.given.state, 'accepted', 'planning a task is accepting it');

  for (const [change, words] of [[{ title: 'x' }, /название/], [{ due: '2027-01-01' }, /срок/], [{ status: 'cancelled' }, /отказаться/], [{ roles: { executors: ['name:Пётр'] } }, /Поручить другому/], [{ share: { mode: 'one' } }, /кто поручил/],
    [{ works_remove: ['mine'] }, /другой человек/], [{ works_set: [{ id: 'mine', at: '2026-12-14T10:00:00Z', type: null, text: 'x' }] }, /другой человек/], [answer(w.owner.id, 'accepted'), /за себя/]] as const) {
    const refused = await anna.change(id, change);
    assert.equal(refused.status, 403, JSON.stringify(change));
    assert.match(refused.body.error, words);
  }

  await anna.change(id, { works_set: [{ id: 'hers', at: '2026-12-14T12:00:00Z', type: typeId('Расходники'), text: 'Коннекторы', cost: 40, currency: 'BYN' }], report: { note: 'Поставила', currency: 'BYN' } });
  const lines = (await anna.shared()).tasks[0]!.works as Any[];
  assert.deepEqual(lines.map((line) => [line.text, line.cost ?? null, line.price ?? null, line.by]), [['Осмотр', null, null, `user:${w.owner.id}`], ['Коннекторы', 40, null, 'me']]);
  const last = w.store.triage.taskEvents(id).at(-1)!.payload.data!.task as Any;
  assert.equal(last.works_set[0].by, `user:${anna.id}`);
  assert.deepEqual(last.report, { note: 'Поставила', currency: 'PLN', cost: 500 }, 'the amounts she does not see are not lost');
}));

test('a comment goes to both with its photo; private notes and others\' comments stay as they are', () => world(async (w) => {
  const anna = await w.person('Анна');
  const petr = await w.person('Пётр');
  const id = await w.give(w.owner, anna);
  await anna.change(id, answer(anna.id, 'accepted'));
  await w.told();
  const bytes = Buffer.from('not really a photo');
  const media = createHash('sha256').update(bytes).digest('hex');
  await anna.call(`/api/media/${media}`, 'PUT', bytes);
  const comment: Any = { ...textEvent('Готово, смотрите', { comment: { task: id, shared: true } }), kind: 'photo' };
  comment.payload.media = [{ media_id: media, mime: 'image/png' }];
  const put = await anna.put(comment as JournalEvent);
  assert.deepEqual([put.status, put.body], [201, { routed: true, event: null }]);
  assert.deepEqual(await w.told(), ['Олег ← Анна · Задачи | Готово, смотрите'], 'once, as her chat «Задачи» (project app stage 3)');
  assert.equal((await w.owner.call(`/api/media/${media}`)).status, 200);
  const stored = w.store.getEvent(comment.id)!;
  assert.deepEqual([stored.author, (stored.payload.data!.comment as Any).name], [`contact:user:${anna.id}`, 'Анна']);
  assert.equal(w.store.triage.pending('2020-01-01T00:00:00.000Z').some((event) => event.id === comment.id), false, 'not a message for the AI');

  const reply = textEvent('Спасибо', { comment: { task: id, shared: true } });
  await w.owner.put(reply);
  const photo = Buffer.from('the owner\'s photo');
  const photoId = createHash('sha256').update(photo).digest('hex');
  await w.owner.call(`/api/media/${photoId}`, 'PUT', photo);
  assert.equal((await anna.call(`/api/media/${photoId}`)).status, 404, 'a file no shared comment names');
  const withPhoto: Any = { ...textEvent('Вот схема', { comment: { task: id, shared: true } }), kind: 'photo' };
  withPhoto.payload.media = [{ media_id: photoId, mime: 'image/png' }];
  await w.owner.put(withPhoto as JournalEvent);
  assert.equal((await anna.call(`/api/media/${photoId}`)).status, 200);
  assert.equal((await petr.call(`/api/media/${photoId}`)).status, 404);

  const fix = (target: string, op: string, text?: string) => ({ ...textEvent(''), kind: 'correction', payload: { ref: { type: 'event', id: target }, data: { op }, ...(text ? { text } : {}) } });
  assert.equal((await anna.put(fix(comment.id, 'edit', 'Готово!'))).status, 201);
  assert.equal((await anna.put(fix(reply.id, 'delete'))).status, 403, 'not her comment');
  assert.deepEqual((await anna.shared()).tasks[0]!.comments.map((item: Any) => [item.author === 'me', item.payload.text]), [[true, 'Готово!'], [false, 'Спасибо'], [false, 'Вот схема']]);
  // Given on to another person, the talk with the first one is not shown.
  await w.owner.change(id, { share_set: [{ user: anna.id, state: 'revoked' }, { user: petr.id, state: 'offered' }], roles: { executors: [`user:${petr.id}`] } });
  assert.deepEqual((await petr.shared()).tasks[0]!.comments, []);
}));

test('a retry after a lost answer writes nothing twice; the other journals are told at once', () => world(async (w) => {
  const anna = await w.person('Анна');
  const id = await w.give(w.owner, anna);
  const live = await anna.call('/api/live');
  const heard = readUntil(live, (text) => text.includes('event: shared'));
  const event = taskEvent(id, { op: 'update', status: 'doing', start: { date: '2027-01-05', time: null }, remind_at: '2027-01-05T07:00:00.000Z' });
  const first = await anna.put(event);
  const again = await anna.put(event);
  assert.deepEqual([first.status, again.status, again.body.event.id], [201, 201, event.id]);
  assert.equal(w.store.triage.taskEvents(id).filter((item) => item.id === event.id).length, 1);
  assert.match(await heard, /event: shared/);
}));

test('a person gives the owner a task the same way, and only to whom they know', () => world(async (w) => {
  const anna = await w.person('Анна');
  const petr = await w.person('Пётр');
  const id = await w.give(anna, w.owner, 'Прислать договор');
  assert.deepEqual(await w.told(), ['Олег ← Анна: новая задача | Прислать договор']);
  const { tasks, people } = await w.owner.shared();
  assert.deepEqual([tasks[0]!.title, people.map((item) => item.name).sort()], ['Прислать договор', ['Анна', 'Пётр']]);
  await w.owner.change(id, answer(w.owner.id, 'accepted'));
  assert.deepEqual(await w.told(), ['Анна ← Олег: принято | Прислать договор']);
  assert.ok(!(await (await w.owner.call('/api/directory')).text()).includes('Прислать договор'), 'it is kept by Анна');

  const mine = randomUUID();
  await anna.put(taskEvent(mine, { op: 'create', title: 'Личное', status: 'todo' }));
  assert.equal((await anna.change(mine, { share: { mode: 'one' }, ...answer(petr.id, 'offered') })).status, 403);
  assert.equal((await anna.change(mine, answer(w.owner.id, 'accepted'))).status, 403, 'nobody is accepted for');
  assert.equal((await petr.change(id, { status: 'done' })).status, 201, 'an unknown task is one\'s own empty change');
  assert.equal((await anna.shared()).tasks.length, 0);
  assert.equal((await w.owner.shared()).tasks[0]!.status, 'todo', 'and changes nothing of another\'s');
  // A task laid over the owner's own by its id does not hide it.
  const own = randomUUID();
  await w.owner.put(taskEvent(own, { op: 'create', title: 'Моя', status: 'todo' }));
  await anna.put(taskEvent(own, { op: 'create', title: 'Подмена', status: 'todo' }));
  await anna.change(own, { share: { mode: 'one' }, ...answer(w.owner.id, 'offered') });
  assert.deepEqual((await w.owner.shared()).tasks.map((item) => item.title), ['Прислать договор']);
}));

test('a person who deletes their data returns what they held; the index is the same after a restart', () => world(async (w) => {
  const anna = await w.person('Анна');
  const id = await w.give(w.owner, anna);
  const { ShareHub } = await import('../src/share/hub.ts');
  const again = new ShareHub({ space: (user) => (user === w.owner.id ? { store: w.store, live: w.live } : w.spaces.of(user)), users: () => [w.owner.id, anna.id], nameOf: () => '', acquaintances: () => [] });
  again.start();
  assert.deepEqual(again.snapshot(anna.id).tasks.map((item) => item.id), [id]);
  await w.told();
  assert.equal((await anna.call('/api/me', 'DELETE', { confirm: true })).status, 200);
  const last = w.store.triage.taskEvents(id).at(-1)!.payload.data!.task as Any;
  assert.deepEqual([last.share_set[0].state, last.status, last.roles.executors], ['declined', 'inbox', ['me']]);
}));

test('without control «Готово» closes the task; a money field of the report is kept by who wrote it', () => {
  const task = { share: { people: [{ user: 'a', state: 'accepted' }] }, roles: { controller: null }, report: { cost: 5 }, history: [{ author: 'contact:user:a', change: { report: { cost: 5 } } }], works: [] };
  const split = (change: Any) => splitChange({ change: { op: 'update', ...change }, task, user: 'a', types: [], own: [] });
  assert.equal(split({ status: 'done' }).shared!.status, 'done');
  assert.deepEqual(split({ report: { cost: 7 } }).shared!.report, { cost: 7 });
  assert.deepEqual(split({ status: 'inbox', someday: true }), { shared: { someday: true }, personal: null }, '«когда-нибудь» is the task\'s now');
  assert.deepEqual(split({ add: ['n1'] }), { shared: null, personal: { add: ['n1'] } }, '«Только мне»: the note joins the task in the person\'s own journal, nothing to the keeper');
});
