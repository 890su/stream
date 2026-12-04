// Tests durable not-before delivery, queue ordering, cancellation and contract validation without sending real messages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { JournalStore } from '../src/store/store.ts';
import { event, temporaryStore } from './helpers.ts';
import { validateEvent } from '../src/contracts/validate.ts';
const later = '2030-12-04T12:00:00.000Z';
const reply = (send_at?: string) => event({ payload: { text: 'Вымышленное сообщение', data: { outbound: { connector: 'telegram_by', chat_id: '501', ...(send_at ? { send_at } : {}) } } } });

test('future actions are skipped without blocking a ready send; only the due action is claimed', () => {
  const storage = temporaryStore();
  try {
    const future = reply(later); validateEvent(future); storage.store.appendEvent(future);
    assert.equal(storage.store.actions.hasWork('telegram_by', '2030-12-04T11:00:00.000Z'), false);
    const ready = reply(); storage.store.appendEvent(ready);
    assert.equal(storage.store.actions.take('telegram_by', undefined, '2030-12-04T11:00:00.000Z')!.source_event, ready.id);
    assert.equal(storage.store.actions.take('telegram_by', undefined, '2030-12-04T11:59:59.999Z'), undefined);
    assert.equal(storage.store.actions.take('telegram_by', undefined, later)!.source_event, future.id);
    assert.equal(storage.store.actions.take('telegram_by', undefined, later), undefined);
  } finally { storage.cleanup(); }
});

test('a cancelled scheduled send is never taken; invalid and past-at-creation times are refused', () => {
  const storage = temporaryStore();
  try {
    const future = reply(later); storage.store.appendEvent(future);
    assert.equal(storage.store.actions.cancelOf(future.id).status, 'rejected');
    assert.equal(storage.store.actions.take('telegram_by', undefined, later), undefined);
    assert.throws(() => validateEvent(reply('not-a-date')));
    assert.throws(() => storage.store.appendEvent(reply('2020-01-01T00:00:00.000Z')));
  } finally { storage.cleanup(); }
});

test('a scheduled send survives a complete store restart, including one whose due time passed offline', () => {
  const directory = mkdtempSync(join(tmpdir(), 'stream-scheduled-'));
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
  let store = new JournalStore(directory);
  try {
    const future = reply(later); future.id = randomUUID(); store.appendEvent(future); store.close();
    store = new JournalStore(directory);
    assert.equal(store.actions.take('telegram_by', undefined, '2029-01-01T00:00:00.000Z'), undefined);
    assert.equal(store.actions.take('telegram_by', undefined, '2031-01-01T00:00:00.000Z')!.source_event, future.id);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});
