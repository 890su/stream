// Marks — read marks, receipts and outcomes of sending — are added onto a built model instead of rebuilding it
// (web/marks.js, web/feedmodel.js, 2026-12-30). Added later or folded in a full rebuild, they give the same views.
// Chats, names and texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { buildModel, createModelCache } from '../web/feedmodel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { isMark } from '../web/marks.js';

type Event = { id: string; author: string; ts: string; received_at?: string; kind: string; payload: Record<string, any> };
let clock = Date.parse('2026-12-30T08:00:00Z');
const at = () => { clock += 60_000; return new Date(clock).toISOString(); };
const base = (id: string, author: string, kind: string, payload: Record<string, any>): Event => { const ts = at(); return { id, schema_version: 1, source: 'telegram', author, ts, received_at: ts, kind, payload } as Event; };
const incoming = (id: string, chat: string) => base(id, `contact:tg:by:${chat}`, 'text', { text: `Входящее ${id}`, data: { telegram: { account: 'by', chat_id: chat, chat_type: 'private', chat_title: `Клиент ${chat}`, message_id: Number(id.slice(1)) } } });
const reply = (id: string, chat: string) => base(id, 'me', 'text', { text: `Ответ ${id}`, data: { outbound: { connector: 'telegram_by', chat_id: chat, chat_title: `Клиент ${chat}` } } });
const correction = (id: string, target: string, op: string, author = 'me') => base(id, author, 'correction', { ref: { type: 'event', id: target }, data: { op } });
const receipt = (id: string, target: string, state: string) => base(id, 'system', 'receipt', { ref: { type: 'event', id: target }, data: { receipt: { state, connector: 'telegram_by' } } });
const result = (id: string, target: string, status: string, error?: string) => base(id, 'system', 'action_result', { ref: { type: 'action', id: `a-${target}` }, data: { action: { status, connector: 'telegram_by', source_event: target, ...(error ? { error } : {}) } } });

const messages = [incoming('m1', '7'), incoming('m2', '7'), reply('r1', '7'), incoming('m3', '8'), reply('r2', '8'), incoming('m4', '8')];
const marks = [
  correction('c1', 'm1', 'read_up_to'), correction('c2', 'm2', 'read_up_to', 'system'), correction('c3', 'm2', 'read_up_to'),
  correction('c4', 'm3', 'read_message'), correction('c5', 'm4', 'read'),
  result('d1', 'r1', 'running'), result('d2', 'r1', 'done'), result('d3', 'r2', 'failed', 'нет связи'),
  receipt('e1', 'r1', 'read'), receipt('e2', 'r1', 'delivered'), receipt('e3', 'r2', 'delivered'),
];
// What a view shows, without the event it carries.
const limits = {}; // one config: another one rebuilds by design
const sorted = (value: any): any => (Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value);
const shown = (model: any) => JSON.stringify(model.projected.map(({ event, ...view }: any) => [event.id, sorted(view)]));

test('marks added onto a model give the views a full rebuild gives, without folding the journal again', () => {
  const full = buildModel([...messages, ...marks], [], {});
  for (const split of [0, 3, 7, marks.length]) {
    const later = [...marks.slice(split)].reverse(); // any order of arrival
    const cache = createModelCache();
    const arrived: Event[] = [];
    let copies = 0;
    const journal = () => { copies += 1; return [...messages, ...marks.slice(0, split), ...arrived]; };
    const first = cache.get(journal, 1, [], limits, null, arrived);
    for (const mark of later) { arrived.push(mark); cache.get(journal, 1, [], limits, null, arrived); }
    const last = cache.get(journal, 1, [], limits, null, arrived);
    assert.equal(copies, 1, `split ${split}: the journal was folded once`);
    assert.equal(shown(last), shown(full), `split ${split}: the same views`);
    if (later.length) assert.notEqual(last, first, 'a new model object, so the conversations are derived again');
  }
  const view = full.views.get('r1');
  assert.deepEqual([view.delivery.status, view.receipt.state], ['done', 'read'], 'read over delivered; the latest outcome');
  assert.equal(full.views.get('r2').delivery.error, 'нет связи');
  assert.equal(full.views.get('m2').readUpToAt, marks[2]!.ts, 'my boundary, not the channel\'s');
});

test('a queued read mark shows at once, keeps the model, and never makes its message look unsent', () => {
  const cache = createModelCache();
  const journal = () => messages;
  const first = cache.get(journal, 1, [], limits, null, []);
  const mark = correction('q1', 'm4', 'read_up_to');
  delete mark.received_at;
  const queued = [{ event: mark }];
  const marked = cache.get(journal, 1, queued, limits, null, []);
  assert.notEqual(marked, first);
  assert.equal(marked.tasks, first.tasks, 'the same fold of tasks: no rebuild');
  assert.equal(marked.views.get('m4').readUpTo, true);
  assert.equal(marked.views.get('m4').pending, false);
  assert.equal(buildModel(messages, queued, {}).views.get('m4').pending, false, 'nor in a full rebuild');
  // Sent: the outbox empties, the server's copy arrives as a mark of the journal — nothing new.
  assert.equal(cache.get(journal, 1, [], limits, null, [{ ...mark, received_at: at() }]), marked);
  assert.ok(isMark(mark) && !isMark(messages[0]) && !isMark(correction('x', 'm1', 'archive')));
});
