// Members of a project over real HTTP (project app design 2026-12-25, stage 2): the owner opens a project to people, they see its tasks by
// their rights, change and add them in the owner's journal; one taken out loses everything at once. Made-up people and texts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { shareWorld, taskEvent, textEvent, type Any } from './shareworld.ts';

const projectEvent = (id: string, project: Any) => ({ id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(), kind: 'project_change',
  payload: { ref: { type: 'project', id }, data: { project } } }) as never;

async function setUp() {
  const w = await shareWorld();
  const anna = await w.person('Анна');
  const piotr = await w.person('Пётр');
  const site = randomUUID();
  const other = randomUUID();
  assert.equal((await w.owner.put(projectEvent(site, { op: 'create', title: 'Сайт мастерской', status: 'active' }))).status, 201);
  assert.equal((await w.owner.put(projectEvent(other, { op: 'create', title: 'Личное', status: 'active' }))).status, 201);
  const task = async (title: string, extra: Any = {}) => {
    const id = randomUUID();
    assert.equal((await w.owner.put(taskEvent(id, { op: 'create', title, status: 'todo', project: site, roles: { author: 'me', responsible: 'me', executors: ['me'] }, ...extra }))).status, 201);
    return id;
  };
  const hers = await task('Тексты для «Услуг»', { roles: { author: 'me', responsible: 'me', executors: [`user:${anna.id}`] }, note: 'SECRET-NOTE-ok' });
  const theirs = await task('Фото мастерской');
  const priced = await task('Цены на ремонт');
  assert.equal((await w.owner.change(priced, { works_set: [{ id: 'w1', at: new Date().toISOString(), type: null, type_name: 'Закупка', text: 'кабель', fields: { cost: 45 } }] })).status, 201);
  const secret = randomUUID();
  assert.equal((await w.owner.put(taskEvent(secret, { op: 'create', title: 'SECRET-OTHER-PROJECT', status: 'todo', project: other, roles: { author: 'me', responsible: 'me', executors: ['me'] } }))).status, 201);
  assert.equal((await w.owner.put(projectEvent(site, { op: 'update', members: [{ user: anna.id, sees: 'own', money: false }, { user: piotr.id, sees: 'all', money: true }] }))).status, 201);
  return { w, anna, piotr, site, other, hers, theirs, priced, secret };
}

test('members see the project by their rights; nothing of another project', async () => {
  const { w, anna, piotr, site, hers, theirs, priced } = await setUp();
  try {
    const her = await anna.shared() as Any;
    assert.deepEqual(her.tasks.map((task: Any) => task.id), [hers], '«Только свои»: only her task');
    assert.deepEqual(her.projects.map((project: Any) => [project.id, project.title, project.sees, project.lead]), [[site, 'Сайт мастерской', 'own', 'Олег']]);
    assert.equal(her.tasks[0].project, site);
    assert.equal(her.tasks[0].given.via, 'project');
    const his = await piotr.shared() as Any;
    assert.deepEqual(his.tasks.map((task: Any) => task.id).sort(), [hers, theirs, priced].sort());
    const text = JSON.stringify([her, his]);
    assert.ok(!text.includes('SECRET-OTHER-PROJECT'));
    assert.ok(!text.includes('Личное'));
    // The sums of the owner's line: hidden from Анна (not hers anyway), seen by Пётр with «Видит деньги».
    assert.equal(his.tasks.find((task: Any) => task.id === priced).works[0].fields?.cost, 45);
    assert.deepEqual((await w.told()).filter((line) => line.includes('вы в проекте')).sort(), ['Анна ← Олег: вы в проекте | Сайт мастерской', 'Пётр ← Олег: вы в проекте | Сайт мастерской']);
  } finally { await w.stop(); }
});

test('what a member may change goes into the owner\'s journal in their name; what not — 403', async () => {
  const { w, anna, piotr, site, other, hers, theirs } = await setUp();
  try {
    assert.equal((await piotr.change(theirs, { due: '2027-01-15', status: 'doing' })).status, 201);
    const written = w.store.triage.taskEvents(theirs).at(-1)!;
    assert.equal(written.author, `contact:user:${piotr.id}`);
    assert.equal((written.payload.data!.task as Any).due, '2027-01-15');
    assert.equal((await anna.change(hers, { due: '2027-01-20' })).status, 403, '«Только свои» does not change the term of the owner\'s task');
    assert.equal((await anna.change(hers, { status: 'doing' })).status, 201);
    assert.equal((await anna.change(hers, { priority: 3, someday: true, someday_year: 2027 })).status, 201, 'her task: priority and «когда-нибудь» are the task\'s');
    assert.deepEqual(['priority', 'someday', 'someday_year'].map((key) => (w.store.triage.taskEvents(hers).at(-1)!.payload.data!.task as Any)[key]), [3, true, 2027]);
    assert.equal((await anna.change(theirs, { priority: 1 })).status, 410, 'nor of a task she does not see');
    // «Только мне» in a task of the project: the note joins it in her own journal, nothing to the owner (review 2026-12-25, C1).
    const added = await anna.change(hers, { add: [randomUUID()] });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.ok(!w.store.triage.taskEvents(hers).some((event) => (event.payload.data!.task as Any).add), 'the owner gets nothing of it');
    // The view carries when the task was made and changed: lists of closed tasks sort by it (review 2026-12-25).
    const seen = (await anna.shared()).tasks.find((task: Any) => task.id === hers)!;
    assert.ok(seen.createdAt && seen.updatedAt, JSON.stringify([seen.createdAt, seen.updatedAt]));
    assert.equal((await anna.change(theirs, { status: 'doing' })).status, 410, 'a task she does not see');
    assert.equal((await piotr.change(theirs, { project: other })).status, 403, 'a task is not moved out by a member');
    assert.equal((await piotr.change(theirs, { trashed: true })).status, 403, 'nor deleted');
    assert.equal((await piotr.change(theirs, { roles: { executors: [`user:${anna.id}`] } })).status, 201, '«Все задачи» gives a task to another member');
    assert.equal((await piotr.change(theirs, { roles: { executors: [`user:${randomUUID()}`] } })).status, 403);
    // A new task of Анна in the project: the owner's, made by her, done by her.
    const made = randomUUID();
    assert.equal((await anna.put(taskEvent(made, { op: 'create', title: 'Проверить форму заявки', status: 'todo', project: site, roles: { author: 'me', responsible: 'me', executors: ['me'] } }))).status, 201);
    const create = w.store.triage.taskEvents(made)[0]!;
    assert.deepEqual([create.author, (create.payload.data!.task as Any).roles.executors], [`contact:user:${anna.id}`, [`user:${anna.id}`]]);
    assert.ok((await anna.shared()).tasks.some((task: Any) => task.id === made));
    assert.equal((await anna.change(made, { due: '2027-01-10' })).status, 201, 'her own new task: she sets its term');
    assert.equal((await anna.put(taskEvent(randomUUID(), { op: 'create', title: 'В чужой проект', status: 'todo', project: other, roles: { author: 'me', responsible: 'me', executors: ['me'] } }))).status, 201);
    assert.equal(w.store.triage.taskEvents().filter((event) => (event.payload.data!.task as Any)?.title === 'В чужой проект').length, 0, 'a project not open to her: not the owner\'s task');
    // A message in a task of the project reaches the owner and is seen by the members who see the task.
    assert.equal((await anna.put(textEvent('Тексты готовы', { comment: { task: hers, shared: true } }))).status, 201);
    assert.equal(w.store.triage.comments(hers).length, 1);
    assert.ok((await piotr.shared()).tasks.find((task: Any) => task.id === hers)!.comments.some((event: Any) => event.payload.text === 'Тексты готовы'));
  } finally { await w.stop(); }
});

test('taken out of the project: nothing left, writing is refused', async () => {
  const { w, anna, piotr, site, hers } = await setUp();
  try {
    assert.equal((await w.owner.put(projectEvent(site, { op: 'update', members: [{ user: piotr.id, sees: 'all', money: false }] }))).status, 201);
    const her = await anna.shared() as Any;
    assert.deepEqual([her.tasks.length, her.projects.length], [0, 0]);
    assert.equal((await anna.change(hers, { status: 'done' })).status, 410);
    assert.equal((await anna.put(textEvent('Ещё тут?', { comment: { task: hers, shared: true } }))).status, 410);
    assert.ok((await w.told()).includes('Анна ← Вас убрали из проекта | Сайт мастерской'));
  } finally { await w.stop(); }
});
