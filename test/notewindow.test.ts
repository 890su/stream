import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { draftLinks, finished, noteSeed, noteTargets, withoutTarget, withTarget } from '../web/notewindow.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { inputSeed, usedTags } from '../web/notewire.js';

// The note window (CONCEPT.md §2.13). Names are made up.
const message = (id: string, author: string, source = 'telegram') => ({ id, deleted: false, event: { id, author, source, kind: 'text', payload: { text: id } } });
const context = {
  conversations: [
    { key: 'tg:7', title: 'Анна', last: '2026-12-03T09:00:00', views: [message('m1', 'contact:tg:by:7'), message('n1', 'me', 'app')] },
    { key: 'tg:8', title: 'Борис', last: '2026-12-02T09:00:00', views: [message('m2', 'contact:tg:by:8')] },
    { key: 'me', title: 'Заметки', last: '2026-12-03T10:00:00', views: [message('n2', 'me', 'app')] },
    { key: 'tg:9', title: 'Пустой', last: null, views: [] },
  ],
  people: [{ id: 'p1', name: 'Анна Тестова' }, { id: 'p2', name: 'Анна Бывшая', status: 'deleted' }],
  counterparties: [{ id: 'c1', title: 'Фирма Анны', status: 'active' }],
  tasks: [{ id: 't1', title: 'Смета для Анны', status: 'todo', updatedAt: '2026-12-01T09:00:00' }, { id: 't2', title: 'Старая Анна', status: 'done' }],
};

test('a new note starts from the typed words and what it was opened over; a chat is hung on its latest message', () => {
  const draft = noteSeed({ text: 'взять ключи', tags: ['#дом'], chat: 'tg:7', task: 't1' }, context);
  assert.deepEqual(draft.chat, { key: 'tg:7', last: 'm1' });
  assert.deepEqual([draft.text, draft.tags, draft.tasks, draft.remind], ['взять ключи', ['#дом'], ['t1'], null]);
  assert.equal(noteSeed({ chat: 'tg:9' }, context).chat, null);
  assert.deepEqual(draftLinks(draft, context).map((item: any) => [item.kind, item.title]), [['chat', 'Анна'], ['task', 'Смета для Анны']]);
});

test('«Связи»: found by a part of the name, what is linked or gone left out; one chat at a time', () => {
  let draft = noteSeed({}, context);
  assert.deepEqual(noteTargets('', context, draft).map((item: any) => item.id), ['tg:7', 'tg:8', 't1']);
  assert.deepEqual(noteTargets('анн', context, draft).map((item: any) => [item.kind, item.id]), [['chat', 'tg:7'], ['person', 'p1'], ['counterparty', 'c1'], ['task', 't1']]);
  for (const item of noteTargets('анн', context, draft)) draft = withTarget(draft, item, context);
  assert.deepEqual(noteTargets('анн', context, draft), []);
  draft = withTarget(draft, { kind: 'chat', id: 'tg:8' }, context);
  assert.deepEqual([draft.chat.key, draft.people, draft.counterparties, draft.tasks], ['tg:8', ['p1'], ['c1'], ['t1']]);
  draft = withoutTarget(withoutTarget(draft, { kind: 'chat', id: 'tg:8' }), { kind: 'person', id: 'p1' });
  assert.deepEqual([draft.chat, draft.people], [null, []]);
});

test('saved with the tags typed into the text and the one still in the tag field', () => {
  const draft = noteSeed({ tags: ['#дом'] }, context);
  assert.deepEqual(finished(draft, 'купить #Кабель', 'срочно').tags, ['#дом', '#кабель', '#срочно']);
  assert.deepEqual(finished(draft, 'x', 'два слова').tags, ['#дом']);
  assert.deepEqual(usedTags([{ tags: ['#б'] }, { tags: ['#а', '#б'] }, { tags: ['#в'], deleted: true }]), ['#б', '#а']);
});

test('a note from the input: linked to the open task card, else to the open chat; «Я» is no chat', () => {
  assert.deepEqual(inputSeed({ text: 'взять ключи', tags: ['#дом'], conversation: 'tg:7' }), { text: 'взять ключи', tags: ['#дом'], task: null, chat: 'tg:7' });
  assert.deepEqual(inputSeed({ openTask: 't1', conversation: 'tg:7' }), { text: '', tags: [], task: 't1', chat: null });
  assert.deepEqual(inputSeed({ conversation: 'task:t2' }), { text: '', tags: [], task: 't2', chat: null });
  assert.deepEqual(inputSeed({ conversation: 'me' }), { text: '', tags: [], task: null, chat: null });
});
