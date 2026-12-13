// Exercise live sidebar filters and persistent notebook styles against fictional journal events.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { event, temporaryStore } from './helpers.ts';
import { validateEvent } from '../src/contracts/validate.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { project } from '../web/projection.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversations } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { sidebarChats } from '../web/chatdirectory.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { makeCorrection } from '../web/shared.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { styleEntry, noteSections } from '../web/notes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { noteSeed } from '../web/notewindow.js';

const incoming = (n: number) => {
  const ts = '2026-11-15T10:0' + n + ':00.000Z';
  return event({ ts, author: 'contact:tg:by:7003', source: 'telegram', payload: { text: 'Обсудим маршрут', data: {
    telegram: { account: 'by', chat_id: '7003', chat_type: 'private', chat_title: 'Планы', message_id: n, sent_at: ts },
  } } });
};

test('sidebar follows read, archive, undo and new messages even during a search', () => {
  const first = incoming(1);
  const items = [event(), first, incoming(2)];
  const change = (op: string, n: number) => items.push({ ...makeCorrection(items[2]!.id, op).event, ts: '2026-11-15T10:0' + n + ':00.000Z' });
  const rows = (group = 'all', query = '') => {
    items.forEach(item => validateEvent(item));
    const list = conversations(project(items), [], { config: { queue: { since: '2026-11-13T00:00:00Z' } }, now: new Date('2026-11-15T10:09:00Z') });
    return sidebarChats(list, group, [], query);
  };
  assert.equal(rows().length, 1);
  assert.equal(rows('new')[0].queue.unread, 2);
  change('read', 3);
  assert.equal(rows().length, 1);
  assert.equal(rows('read')[0].queue.unread, 0);
  assert.equal(rows('new').length, 0);
  change('answered', 4);
  assert.deepEqual(rows(), []);
  assert.deepEqual(rows('all', 'Планы'), []);
  assert.equal(rows('archive', 'Планы').length, 1);
  change('unanswered', 5);
  assert.equal(rows().length, 1);
  change('answered', 6);
  items.push(incoming(7));
  assert.equal(rows('all', 'Планы')[0].queue.unread, 1);
  assert.deepEqual(rows('archive'), []);
});

test('pin and color are independent append-only changes, scoped to notes', () => {
  const { store, cleanup } = temporaryStore();
  try {
    const original = store.appendEvent(event()).event;
    const history = [original];
    for (const change of [{ color: 'mint' }, { pinned: true }, { color: 'rose' }]) {
      const entry = styleEntry(original.id, change).event;
      validateEvent(entry);
      const saved = store.appendEvent(entry).event;
      validateEvent(saved);
      history.push(saved);
    }
    const [note] = project(history);
    assert.deepEqual(note.noteStyle, { pinned: true, color: 'rose' });
    assert.equal(note.text, original.payload.text);
    const rest = { id: 'other' };
    assert.deepEqual(noteSections([rest, note], 'all').map((s: any) => s.notes), [[note], [rest]]);
    assert.deepEqual(noteSections([rest, note], 'remind')[0].notes, [rest, note]);
    history.push(store.appendEvent(styleEntry(original.id, { pinned: false }).event).event);
    assert.deepEqual(project(history)[0].noteStyle, { pinned: false, color: 'rose' });
    for (const bad of [{}, { color: 'unknown' }, { pinned: 'true' }, { pinned: true, extra: 1 }]) {
      assert.throws(() => store.appendEvent(styleEntry(original.id, bad).event));
    }
    const message = store.appendEvent(incoming(1)).event;
    assert.throws(() => store.appendEvent(styleEntry(message.id, { pinned: true }).event), /только для заметок/);
  } finally { cleanup(); }
});

test('new cards inherit the notebook facet and tags', () => {
  const id = event().id;
  for (const field of ['people', 'tasks', 'counterparties']) {
    const seed = noteSeed({ facet: { field, id }, tags: ['#чтение'] });
    assert.deepEqual(seed[field], [id]);
    assert.deepEqual(seed.tags, ['#чтение']);
  }
});
