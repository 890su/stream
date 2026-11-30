import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { interlocutorOf, quickDraft, applyDraft, quickCreate } from '../web/msgtask.js';

// The quick task under a message (CONCEPT.md §5, 2026-11-30). Names, numbers and texts are made up.
const tg = (author: string, text: string, chatType = 'private', chat = '501') => ({ id: `m-${text}`, deleted: false, text, tags: [],
  event: { id: `m-${text}`, author, source: author === 'me' ? 'app' : 'telegram', ts: '2026-11-30T09:00:00Z', kind: 'text',
    payload: { text, data: author === 'me' ? { outbound: { connector: 'telegram_by', chat_id: chat } } : { telegram: { account: 'by', chat_id: chat, chat_type: chatType, chat_title: 'Анна' } } } } });
const people = [{ id: 'p1', name: 'Анна Тестова', status: 'active', createdAt: '2026-11-01T00:00:00Z', points: ['tg:7001'], roles: [{ counterparty: 'c1', title: 'директор' }] }];

test('the interlocutor: the author of their message; for mine — the other person of a private conversation; none for mine in a group', () => {
  const theirs = tg('contact:tg:by:7001', 'Нужно поставить камеры');
  const mine = tg('me', 'Приеду в четверг');
  const conversation = { key: 'tg:501', group: false, views: [theirs, mine] };
  assert.equal(interlocutorOf(theirs, conversation), 'tg:7001');
  assert.equal(interlocutorOf(mine, conversation), 'tg:7001');
  const inGroup = tg('contact:tg:by:7002', 'Кто возьмёт заявку?', 'group', '-900');
  const mineInGroup = tg('me', 'Я возьму', 'group', '-900');
  const group = { key: 'tg:-900', group: true, views: [inGroup, mineInGroup, tg('contact:tg:by:7003', 'ок', 'group', '-900')] };
  assert.equal(interlocutorOf(inGroup, group), 'tg:7002', 'in a group — who wrote it');
  assert.equal(interlocutorOf(mineInGroup, group), null);
  assert.equal(interlocutorOf(tg('me', 'купить кабель'), { key: 'me', views: [] }), null, 'my own note');
  assert.equal(interlocutorOf(tg('me', 'x'), null), null);
});

test('the draft: the message start as the title, me in my roles, the interlocutor as Участник, their counterparty', () => {
  const theirs = tg('contact:tg:by:7001', 'Нужно поставить камеры в салоне');
  const draft = quickDraft(theirs, { conversation: { key: 'tg:501', views: [theirs] }, people });
  assert.equal(draft.title, 'Нужно поставить камеры в салоне');
  assert.deepEqual(draft.roles, { author: 'me', responsible: 'me', executors: ['me'], members: ['tg:7001'] });
  assert.equal(draft.counterparty, 'c1', 'the directory counterparty of the interlocutor');
  assert.equal(quickDraft(theirs, { conversation: { key: 'tg:501', views: [theirs] }, people: [] }).counterparty, null, 'not in the directory — none');
  assert.deepEqual(quickDraft(tg('me', 'купить кабель'), { conversation: { key: 'me', views: [] }, people }).roles.members, []);
});

test('changes made on the tiles apply to the draft; the task is created with the message and what is left', () => {
  const theirs = tg('contact:tg:by:7001', 'Камеры');
  let draft = quickDraft(theirs, { conversation: { key: 'tg:501', views: [theirs] }, people });
  draft = applyDraft(draft, { op: 'update', roles: { counterparty: 'tg:7001', members: ['tg:7001'] } });
  assert.equal(draft.roles.counterparty, 'tg:7001', 'the role changed by the tile icon');
  assert.deepEqual(draft.roles.executors, ['me'], 'the rest kept');
  draft = applyDraft(draft, { op: 'update', counterparty: null });
  assert.equal(draft.counterparty, null, 'the counterparty tile removed');
  draft = applyDraft(draft, { op: 'update', muted: ['tg:7001'] });
  const change = quickCreate(draft, theirs.id, '  Салон: камеры  ');
  assert.deepEqual(change, { op: 'create', title: 'Салон: камеры', status: 'todo', add: [theirs.id],
    roles: { author: 'me', responsible: 'me', executors: ['me'], members: ['tg:7001'], counterparty: 'tg:7001' } });
  assert.equal(quickCreate(applyDraft(draft, { op: 'update', counterparty: 'c2' }), theirs.id, 'x').counterparty, 'c2');
  assert.equal(quickCreate(draft, theirs.id, '   '), null, 'no title — nothing');
});
