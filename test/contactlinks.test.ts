// Verify reversible person links, channel ownership and import isolation with fictional journal records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { event, temporaryStore } from './helpers.ts';
import { validateEvent, type JournalEvent } from '../src/contracts/validate.ts';
import { foldPeople, personOf, sourcePeople } from '../src/contacts/fold.ts';
import { planGoogleImport } from '../src/google/contact-import.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { makePersonChange, makeCorrection } from '../web/shared.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldPeople as clientPeople } from '../web/contacts.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatProof, chatPerson, duplicatePairs, personById, privateKey } from '../web/contactlinks.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { contactList } from '../web/contactspanel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { buildModel } from '../web/feedmodel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { personTasks } from '../web/personcard.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { noteEntries, draftOf } from '../web/notes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { syncEntries } from '../web/sync.js';

const change = (id: string, value: object): JournalEvent => makePersonChange(id, value).event;
const decision = (id: string, link: object) => change(id, { op: 'update', link });
const merge = (id: string, other: string) => decision(id, { action: 'merge', other });
const undo = (id: string, target: string) => decision(id, { action: 'undo', target });
const telegram = (group = false) => event({ source: 'telegram', author: 'contact:tg:by:7003', payload: { text: 'Пример', data: {
  telegram: { account: 'by', chat_id: group ? '-7003' : '7003', chat_type: group ? 'group' : 'private',
    chat_title: 'Планы', message_id: 1, sent_at: '2026-11-11T10:00:00.000Z' },
} } });

function book() {
  const { store, cleanup } = temporaryStore();
  const add = (e: JournalEvent) => {
    validateEvent(e);
    const saved = store.appendEvent(e).event;
    validateEvent(saved);
    return saved;
  };
  const events = () => store.triage.contactEvents();
  const people = () => {
    const folded = clientPeople(events());
    assert.deepEqual(folded, foldPeople(events()));
    return folded;
  };
  const a = randomUUID(), b = randomUUID(), c = randomUUID();
  add(change(a, { op: 'create', name: 'Первая', phones: ['+000 000 10001'], emails: ['one@example.org'], note: 'Текст А' }));
  add(change(b, { op: 'create', name: 'Вторая', phones: ['+00000010001'], emails: ['ONE@example.org'], telegram: ['7002'],
    note: 'Текст Б', roles: [{ counterparty: randomUUID(), title: 'Мастер' }] }));
  add(change(c, { op: 'create', name: 'Третья', emails: ['two@example.org'] }));
  return { a, b, c, store, events, add, people, cleanup };
}

test('duplicate comparisons combine reasons and allow dismissal and restoration from either side', (t) => {
  const { a, b, add, people, cleanup } = book(); t.after(cleanup);
  const pairs = duplicatePairs(people());
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].reasons.length, 2);
  assert.equal(duplicatePairs(people(), b)[0].a.id, b);
  const ignored = add(decision(b, { action: 'distinct', other: a }));
  assert.deepEqual(duplicatePairs(people()), []);
  assert.equal(personById(people(), a).decisions[0].owner, b);
  add(undo(b, ignored.id));
  assert.equal(duplicatePairs(people()).length, 1);
});

test('a merge keeps both histories, search names, task roles, note refs and source edits through undo', async (t) => {
  const { a, b, c, events, add, people, cleanup } = book(); t.after(cleanup);
  const note = add(event());
  const refs = add(makeCorrection(note.id, 'refs', { people: [b], counterparties: [] }).event);
  const saved = add(merge(a, b));
  const person = personById(people(), b);
  assert.equal(person.id, a);
  assert.equal(people().length, 2);
  assert.equal(person.sources.length, 2);
  assert.equal(person.roles.length, 1);
  assert.equal(person.note, 'Текст А\nТекст Б');
  assert.equal(contactList(people(), [], 'Вторая')[0].id, a);
  assert.equal(personTasks(person, [{ id: 't', status: 'todo', roles: { members: ['tg:7002'] } }]).length, 1);
  const linked = () => buildModel([...events(), note, refs], [], { ai_triage: false }).views.get(note.id);
  assert.deepEqual(linked().refs.people, [a]);
  const before = draftOf(linked());
  const [next] = await noteEntries({ ...before, people: [a, c] }, linked(), before);
  validateEvent(next.event);
  assert.deepEqual(next.event.payload.data.people, [b, c]);
  add(change(b, { op: 'update', note: 'Правка Б' }));
  add(undo(a, saved.id));
  assert.equal(people().length, 3);
  assert.equal(personById(people(), b).note, 'Правка Б');
  assert.equal(personById(people(), a).note, 'Текст А');
  assert.deepEqual(linked().refs.people, [b]);
});

test('one undo in a chain leaves unrelated decisions intact even if device timestamps drift', (t) => {
  const { a, b, c, add, people, cleanup } = book(); t.after(cleanup);
  const first = add(merge(a, b));
  add(merge(c, a));
  assert.equal(people()[0]!.id, c);
  add({ ...undo(a, first.id), ts: '2020-01-01T00:00:00Z' });
  assert.equal(personById(people(), b).id, b);
  assert.equal(personById(people(), a).id, c);
});

test('chat binding requires an actual matching private event, survives a merge and can be undone', (t) => {
  const { a, b, add, people, store, cleanup } = book(); t.after(cleanup);
  const message = add(telegram());
  const chat = { key: 'tg:7003', title: 'Планы', views: [{ id: message.id, event: message }] };
  const proof = chatProof(chat);
  assert.equal(proof.message, message.id);
  assert.equal(chatProof({ ...chat, group: true }), null);
  assert.equal(chatProof({ ...chat, key: 'split:123' }), null);
  assert.equal(privateKey(add(telegram(true))), null);
  assert.equal(privateKey(event()), null);
  assert.throws(() => add(decision(b, { ...proof, chat: 'tg:8001' })));
  assert.throws(() => add(decision(b, { ...proof, message: randomUUID() })));
  const entry = decision(b, proof);
  const link = add(entry);
  assert.equal(store.appendEvent(entry).created, false);
  assert.throws(() => add(decision(a, proof)));
  assert.equal(chatPerson(people(), chat).id, b);
  add(merge(a, b));
  assert.equal(chatPerson(people(), chat).id, a);
  assert.equal(contactList(people(), [chat]).filter((item: any) => item.key === chat.key).length, 1);
  add(undo(b, link.id));
  assert.equal(chatPerson(people(), chat), null);
  assert.equal(store.getEvent(message.id)?.payload.text, 'Пример');
});

test('shared addresses require an owner choice instead of taking the oldest contact', (t) => {
  const { a, b, add, people, cleanup } = book(); t.after(cleanup);
  const message = add(telegram());
  for (const id of [a, b]) add(change(id, { op: 'update', telegram: ['7003'] }));
  const chat = { key: 'tg:7003', title: 'Тест' };
  assert.equal(chatPerson(people(), chat), null);
  const d = add(decision(b, { action: 'bind', chat: chat.key, message: message.id }));
  assert.equal(chatPerson(people(), chat).id, b);
  assert.equal(personOf(chat.key, people())?.id, b);
  assert.equal(contactList(people(), [chat]).find((item: any) => item.key === chat.key).id, b);
  add(undo(b, d.id));
  assert.equal(chatPerson(people(), chat), null);
});

test('a rejected decision from a second device leaves the outbox and cannot be replayed later', async () => {
  const entry = { event: merge(randomUUID(), randomUUID()), files: [] };
  const removed: string[] = [], notices: string[] = [];
  const repo = { list: async () => [entry], save: async () => {}, remove: async (id: string) => removed.push(id),
    onContactConflict: (text: string) => notices.push(text) };
  const ok = await syncEntries(repo, 'test', async () => Response.json({ error: 'Уже объединены' }, { status: 409 }));
  assert.equal(ok, false);
  assert.deepEqual(removed, [entry.event.id]);
  assert.match(notices[0]!, /Уже объединены/);
  removed.length = 0;
  await syncEntries(repo, 'test', async () => Response.json({}, { status: 503 }));
  assert.deepEqual(removed, []);
});

test('link actions reject invalid targets, mixed edits, non-owner records and duplicate undo', (t) => {
  const { a, b, c, add, cleanup } = book(); t.after(cleanup);
  for (const bad of [merge(a, a), merge(a, randomUUID()), decision(a, { action: 'unknown' }), decision(a, { action: 'merge' }),
    decision(a, { action: 'distinct', other: b, target: c }), { ...merge(a, b), author: 'system' },
    change(a, { op: 'update', name: 'Подмена', link: { action: 'merge', other: b } })]) assert.throws(() => add(bad));
  const link = add(merge(a, b));
  assert.throws(() => add(merge(b, c)));
  assert.throws(() => add(undo(c, link.id)));
  assert.throws(() => add(undo(a, randomUUID())));
  add(undo(a, link.id));
  assert.throws(() => add(undo(a, link.id)));
});

test('a repeat Google import updates only its source card and undo preserves the newer data', (t) => {
  const { a, events, add, people, cleanup } = book(); t.after(cleanup);
  const account = 'book@example.org';
  const page = (name: string) => ({ contacts: [{ resourceName: 'people/77', names: [{ displayName: name }] }], syncToken: 'next', full: false });
  const first = planGoogleImport(account, page('Четвёртая'), sourcePeople(events()), [], events(), '2026-11-10T00:00:00Z');
  first.journal.forEach(add);
  const id = first.updates[0]!.personId!;
  const link = add(merge(a, id));
  const next = planGoogleImport(account, page('Новое имя'), sourcePeople(events()), first.updates.map((item) => ({ ...item, account })), events(), '2026-11-11T00:00:00Z');
  assert.equal(next.journal[0]!.payload.ref?.id, id);
  next.journal.forEach(add);
  assert.equal(personById(people(), id).name, 'Первая');
  add(undo(a, link.id));
  assert.equal(personById(people(), id).name, 'Новое имя');
});
