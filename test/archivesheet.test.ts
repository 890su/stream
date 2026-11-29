import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { archiveDecisions } from '../web/archivesheet.js';

// What 🗄 asks before archiving (design 2026-11-25). Names and texts are made up.
const view = (id: string, author: string, ts: string) => ({ id, deleted: false, event: { id, author, ts, kind: 'text', source: 'telegram', payload: {} } });
const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `Дело ${id}`, status: 'inbox', unconfirmed: true, createdAt: '2026-11-18T10:00:00Z', updatedAt: '2026-11-18T10:00:00Z', history: [], ...extra });
const conversation = (tasks: any[]) => ({ key: 'tg:1', views: [view('m1', 'contact:tg:by:1', '2026-11-18T09:00:00Z')], tasks });
const none = { questions: new Map(), proposals: new Map(), tasksById: new Map() };

test('an unconfirmed open task is one decision; a closed or confirmed one is none; empty is []', () => {
  const open = task('t1');
  const found = archiveDecisions(conversation([open]), none);
  assert.deepEqual(found.map((item: any) => [item.kind, item.id, item.title]), [['task', 't1', 'Дело t1']]);
  assert.equal(found[0].item, open);
  assert.deepEqual(archiveDecisions(conversation([task('t2', { status: 'done' })]), none), []);
  assert.deepEqual(archiveDecisions(conversation([task('t3', { unconfirmed: false })]), none), []);
  assert.deepEqual(archiveDecisions(conversation([]), none), []);
});

test('a v21 question and proposal are decisions, each once; an old v20 proposal is not', () => {
  const question = { id: 'q1', text: 'Это задача?', ts: '2026-11-18T09:10:00Z', processor: 'triage-ai-v21', options: [{ label: 'Нет', nothing: true }], messageIds: ['m1'] };
  const proposal = { id: 'p1', task: 't9', reason: 'новый пункт', ts: '2026-11-18T09:10:00Z', processor: 'triage-ai-v21', messageIds: ['m1'], change: { op: 'update' } };
  const old = { ...proposal, id: 'p0', processor: 'triage-ai-v20' };
  const tasksById = new Map([['t9', task('t9', { unconfirmed: false, status: 'todo', title: 'Принтер' })]]);
  const ai = { questions: new Map([['m1', question]]), proposals: new Map([['m1', proposal]]), tasksById };
  const found = archiveDecisions(conversation([]), ai);
  assert.deepEqual(found.map((item: any) => [item.kind, item.id]), [['question', 'q1'], ['proposal', 'p1']]);
  assert.equal(found[0].choices.length, 1);
  assert.equal(found[1].title, 'Принтер');
  assert.deepEqual(archiveDecisions(conversation([]), { ...ai, questions: new Map(), proposals: new Map([['m1', old]]) }), []);
});

test('a decision made before the conversation was last cleared is not asked again', () => {
  const cleared = { ...conversation([task('t1')]), views: [{ ...view('m1', 'contact:tg:by:1', '2026-11-18T09:00:00Z'), answered: true, answeredAt: '2026-11-18T11:00:00Z' }] };
  assert.deepEqual(archiveDecisions(cleared, none), []);
});

// «Ждут решения ИИ» in Задачи (design 2026-11-25): the AI's waiting questions and proposals, oldest first.
test('aiDecisionsList: waiting v21 items oldest first, once each; skips old, and those on closed tasks', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { aiDecisionsList } = await import('../web/archivesheet.js');
  const q = (id: string, ts: string, extra: Record<string, unknown> = {}) => ({ id, text: `Вопрос ${id}`, ts, processor: 'triage-ai-v21', options: [{ label: 'Нет', nothing: true }], messageIds: [`m-${id}`], ...extra });
  const p = (id: string, ts: string, taskId: string, extra: Record<string, unknown> = {}) => ({ id, task: taskId, reason: 'пункт', ts, processor: 'triage-ai-v21', messageIds: [`m-${id}`], change: { op: 'update' }, ...extra });
  const newer = q('q2', '2026-11-18T12:00:00Z');
  const older = q('q1', '2026-11-18T09:00:00Z');
  const open = p('p1', '2026-11-18T10:00:00Z', 't1');
  const closed = p('p2', '2026-11-18T08:00:00Z', 't2');
  const tasksById = new Map([['t1', task('t1', { unconfirmed: false, status: 'todo', title: 'Принтер' })], ['t2', task('t2', { unconfirmed: false, status: 'done' })]]);
  const questions = new Map([['m-q2', newer], ['m-q1', older], ['x', older]]); // the same question under two messages: once
  const proposals = new Map([['m-p1', open], ['m-p2', closed], ['m-p0', p('p0', '2026-11-18T07:00:00Z', 't1', { processor: 'triage-ai-v20' })]]);
  const found = aiDecisionsList(questions, proposals, tasksById);
  assert.deepEqual(found.map((item: any) => [item.kind, item.id]), [['question', 'q1'], ['proposal', 'p1'], ['question', 'q2']]);
  assert.equal(found[1].title, 'Принтер');
  assert.deepEqual(aiDecisionsList(new Map(), new Map(), tasksById), []);
});
