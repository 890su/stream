// «✨ Разобрать» in the closing report (CONCEPT.md §2.9, owner 2026-12-06). The AI is a script; texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { temporaryStore, token } from './helpers.ts';
import { createApp } from '../src/server/http.ts';
import { readableFields, reportSchema, restoreValues, type ReportInput } from '../src/tasks/reportread.ts';
import { checkTask } from '../src/contracts/task.ts';

async function start(storage: ReturnType<typeof temporaryStore>, reporter: unknown) {
  const server = createApp({ store: storage.store, ownerToken: token, triage: { planner: null, reporter: reporter as never, everyMs: 3_600_000 } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    post: (body: unknown) => fetch(`${base}/api/tasks/report/read`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    stop: async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); },
  };
}

test('the fields the AI fills: known report fields but the free text; the schema asks each as a string, the currency with money', () => {
  const fields = readableFields(['note', 'left', 'duration_min', 'cost', 'text', 'nope', 'note']);
  assert.deepEqual(fields.map((field: { key: string }) => field.key), ['note', 'left', 'duration_min', 'cost']);
  const schema = reportSchema(fields) as { properties: { values: { required: string[] } } };
  assert.deepEqual(schema.properties.values.required, ['note', 'left', 'duration_min', 'cost', 'currency']);
  assert.deepEqual((reportSchema(readableFields(['note'])) as { properties: { values: { required: string[] } } }).properties.values.required, ['note']);
});

test('the answer keeps only asked, said fields and a known currency', () => {
  const fields = readableFields(['note', 'left', 'cost']);
  assert.deepEqual(restoreValues({ values: { note: ' Роутер настроен ', left: '', cost: '300', currency: 'pln', other: 'x' } }, fields, ['PLN', 'EUR']),
    { note: 'Роутер настроен', cost: '300', currency: 'PLN' });
  assert.deepEqual(restoreValues({ values: { note: 'x', currency: 'XYZ' } }, fields, ['PLN']), { note: 'x' });
  assert.deepEqual(restoreValues(null, fields, ['PLN']), {});
});

test('the AI gets the text and the fields; the values come back and nothing is written to the journal', async () => {
  const storage = temporaryStore();
  const seen: ReportInput[] = [];
  const app = await start(storage, async (input: ReportInput) => { seen.push(input); return { values: { note: 'Настроил роутер', left: 'Поставить второй репитер', duration_min: '90' }, usage: { input_tokens: 200, output_tokens: 20 } }; });
  try {
    const before = storage.store.listEvents({ limit: 100 }).events.length;
    const answer = await app.post({ title: 'Роутер у Анны', text: 'Настроил роутер, ушло полтора часа. Надо ещё поставить второй репитер.', keys: ['note', 'left', 'duration_min'] });
    assert.equal(answer.status, 200);
    assert.deepEqual(await answer.json(), { values: { note: 'Настроил роутер', left: 'Поставить второй репитер', duration_min: '90' } });
    assert.deepEqual(seen[0]!.fields.map((field) => field.key), ['note', 'left', 'duration_min']);
    assert.equal(seen[0]!.title, 'Роутер у Анны');
    assert.equal(storage.store.listEvents({ limit: 100 }).events.length, before, 'nothing written');
    assert.equal((await app.post({ title: 'x', text: '   ', keys: ['note'] })).status, 400, 'an empty text');
  } finally { await app.stop(); storage.cleanup(); }
});

test('without an AI key the report is not read', async () => {
  const storage = temporaryStore();
  const app = await start(storage, null);
  try { assert.equal((await app.post({ title: 'x', text: 'сделал', keys: ['note'] })).status, 409); } finally { await app.stop(); storage.cleanup(); }
});

test('the contract takes the free text of a report up to its limit and the new fields', () => {
  const event = (report: Record<string, unknown>) => ({ id: '11111111-1111-4111-8111-111111111111', schema_version: 1, source: 'app', author: 'me', ts: '2026-12-06T10:00:00Z', kind: 'task_change',
    payload: { ref: { type: 'task', id: '22222222-2222-4222-8222-222222222222' }, data: { task: { op: 'update', status: 'done', report } } } });
  assert.doesNotThrow(() => checkTask(event({ text: 'а'.repeat(4000), note: 'Сделано', left: 'Репитер', missing: [] }) as never));
  assert.throws(() => checkTask(event({ text: 'а'.repeat(4001) }) as never), /Отчёт/);
});
