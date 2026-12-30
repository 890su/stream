import assert from 'node:assert/strict';
import { test } from 'node:test';
import { event, temporaryStore } from './helpers.ts';
// @ts-ignore — a JavaScript module of the PWA
import { searchAll, queryOf, matches, snippet } from '../web/search.js';

// A reply sent to a Viber number: its chat is that number.
const viber = (text: string, phone = '+48500100203', overrides = {}) => event({ payload: { text, data: { outbound: { connector: 'viber', chat_id: phone, chat_title: 'Анна' } } }, ...overrides });

test('the server finds messages and notes of the whole journal by every word, case and ё aside, newest first', () => {
  const f = temporaryStore();
  try {
    const old = viber('Счёт за ноябрь готов', '+48500100203', { ts: '2026-11-01T10:00:00.000Z' });
    const fresh = viber('Новый СЧЕТ за ноябрь', '+48500100203', { ts: '2026-12-01T10:00:00.000Z' });
    const other = viber('Только ноябрь', '+48500100204', { ts: '2026-12-02T10:00:00.000Z' });
    const note = event({ payload: { text: 'Заметка: счет Анне' }, ts: '2026-12-03T10:00:00.000Z' });
    for (const item of [old, fresh, other, note]) f.store.appendEvent(item);
    const found = f.store.search.search('счет  НОЯБРЬ');
    assert.deepEqual(found.hits.map((hit) => hit.id), [fresh.id, old.id]);
    assert.equal(found.total, 2);
    assert.equal(found.hits[0]?.key, 'tel:+48500100203');
    assert.deepEqual(f.store.search.search('заметка').hits.map((hit) => [hit.id, hit.key]), [[note.id, 'me']]);
    assert.deepEqual(f.store.search.search('   ').hits, []);
  } finally { f.cleanup(); }
});

test('the server searches a message by its current text: an edit replaces it, a delete hides it until restored', () => {
  const f = temporaryStore();
  try {
    const message = event({ payload: { text: 'старое слово' } });
    f.store.appendEvent(message);
    assert.equal(f.store.search.search('старое').total, 1); // the index is built, later records are read on the next search
    const correction = (op: string, extra = {}) => event({ kind: 'correction', payload: { ref: { type: 'event', id: message.id }, data: { op }, ...extra } });
    f.store.appendEvent(correction('edit', { text: 'новое слово' }));
    assert.equal(f.store.search.search('старое').total, 0);
    assert.equal(f.store.search.search('новое').total, 1);
    f.store.appendEvent(correction('delete'));
    assert.equal(f.store.search.search('слово').total, 0);
    f.store.appendEvent(correction('restore'));
    assert.equal(f.store.search.search('слово').total, 1);
  } finally { f.cleanup(); }
});

test('/api/search answers the owner and nobody else', async () => {
  const { fixture } = await import('./helpers.ts');
  const f = await fixture();
  try {
    const post = (body: unknown) => f.request('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post(event({ payload: { text: 'Пароль от роутера на полке' } }))).status, 201);
    const body = await (await f.request('/api/search?q=' + encodeURIComponent('роутер'))).json();
    assert.equal(body.total, 1);
    assert.equal(body.hits[0].text, 'Пароль от роутера на полке');
    assert.equal((await fetch(f.base + '/api/search?q=router')).status, 401);
  } finally { await f.stop(); }
});

test('matching: all words, a number by its digits, a snippet around the word', () => {
  assert.ok(matches('Ёлка у Петра', queryOf('елка петр')));
  assert.ok(!matches('Ёлка у Петра', queryOf('елка иван')));
  assert.ok(matches('', queryOf('500 100 203'), ['tel:+48500100203']));
  const long = `${'начало '.repeat(30)}нужное слово ${'конец '.repeat(30)}`;
  const cut = snippet(long, queryOf('нужное'), 60);
  assert.ok(cut.startsWith('…') && cut.endsWith('…') && cut.includes('нужное'));
});

test('one search: the section in front first, chats and messages in one group, the server adds what the device lacks', () => {
  const view = (id: string, text: string, key: string, ts: string, extra = {}) => ({ id, text, deleted: false, event: { id, ts, author: 'me', received_at: ts }, key, ...extra });
  const views = [
    view('m1', 'Счёт Анне отправлен', 'tel:+48500100203', '2026-12-01T10:00:00.000Z'),
    view('m2', 'удалённый счёт', 'tel:+48500100203', '2026-12-02T10:00:00.000Z', { deleted: true }),
    view('n1', 'Заметка про счёт', 'me', '2026-12-03T10:00:00.000Z'),
  ];
  const keys = new Map(views.map((item) => [item.id, item.key]));
  const chats = [{ key: 'tel:+48500100203', title: 'Анна Учебная', last: '2026-12-01T10:00:00.000Z', parts: [{ key: 'tel:+48500100203', title: 'Анна Учебная' }] }];
  const remote = [{ id: 'm1', key: 'tel:+48500100203', ts: '2026-12-01T10:00:00.000Z', received_at: '2026-12-01T10:00:00.000Z', author: 'me', text: 'Счёт Анне отправлен' },
    { id: 'm0', key: 'tel:+48500100203', ts: '2025-05-01T10:00:00.000Z', received_at: '2025-05-01T10:00:00.000Z', author: 'contact:x', text: 'Старый счёт' }];
  const tasks = [{ id: 't1', title: 'Выставить счёт', status: 'todo', items: [], works: [] }, { id: 't2', title: 'Другое', note: 'про счёт', status: 'done', items: [], works: [] },
    { id: 't3', title: 'В корзине счёт', status: 'todo', trashed: true }];
  const projects = [{ id: 'p1', title: 'Счета клиентам', status: 'active' }];
  const groups = searchAll({ text: 'счет', mode: 'tasks', views, keyOf: (id: string) => keys.get(id), chats, chatOf: () => chats[0], tasks, projects, remote });
  assert.deepEqual(groups.map((group: any) => group.id), ['tasks', 'chats', 'notes']);
  assert.deepEqual(groups[0].rows.map((row: any) => `${row.type}:${row.id}`), ['project:p1', 'task:t1', 'task:t2']);
  assert.deepEqual(groups[1].rows.map((row: any) => `${row.type}:${row.id}:${row.loaded}`), ['message:m1:true', 'message:m0:false']);
  assert.equal(groups[1].rows[0].title, 'Анна Учебная');
  assert.deepEqual(groups[2].rows.map((row: any) => row.id), ['n1']);
  const byName = searchAll({ text: 'учебная', mode: 'home', chats, chatOf: () => chats[0] });
  assert.deepEqual(byName.map((group: any) => [group.id, group.rows[0].type]), [['chats', 'chat']]);
});
