// A phrase of the work log laid out into lines (CONCEPT.md §2.14). The AI is a script; texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { temporaryStore, token } from './helpers.ts';
import { createApp } from '../src/server/http.ts';
import { worksConfig, tasksConfig } from '../src/config.ts';
import { givenTypes, restoreLines, WORK_SCHEMA, type WorkInput } from '../src/tasks/workread.ts';

const types = givenTypes(worksConfig.types);
const keyOf = (key: string) => `t${worksConfig.types.findIndex((type) => type.key === key) + 1}`;
const idOf = (key: string) => worksConfig.types.find((type) => type.key === key)!.id;
const raw = (line: Record<string, unknown>) => ({ type: '', text: '', qty: '', unit: '', cost: '', price: '', currency: '', act: '', at: '', params: [], ...line });
const restore = (lines: unknown) => restoreLines(lines, types, { currency: 'BYN', currencies: tasksConfig.currencies });

test('lines keep what was said: type, quantity, sums with a currency, known parameters of the right kind', () => {
  assert.deepEqual(restore([
    raw({ type: keyOf('equipment'), text: 'Камера', qty: '2', cost: '400', price: '560,5', currency: 'pln', params: [{ id: 'serial', value: 'A-1' }, { id: 'warranty_until', value: 'скоро' }, { id: 'other', value: 'x' }] }),
    raw({ type: keyOf('work'), text: 'Настройка', qty: '90', unit: 'min', act: 'no', at: '2026-12-13T11:00:00+01:00', params: [{ id: 'billable_min', value: '60' }] }),
    raw({ type: keyOf('deal'), price: '800' }),
  ]), [
    { type: idOf('equipment'), text: 'Камера', qty: 2, unit: 'шт', cost: 400, price: 560.5, currency: 'PLN', fields: { serial: 'A-1' } },
    { type: idOf('work'), text: 'Настройка', qty: 90, unit: 'min', act: false, at: '2026-12-13T10:00:00.000Z', fields: { billable_min: 60 } },
    { type: idOf('deal'), text: '', price: 800, currency: 'BYN' },
  ]);
});

test('an unknown type, broken numbers and empty lines do no harm', () => {
  assert.deepEqual(restore([raw({ type: 't99', text: 'Что-то', qty: 'два', price: 'дорого' }), raw({}), null, 'x']), [{ type: null, text: 'Что-то' }]);
  assert.deepEqual(restore('нет'), []);
  assert.equal(restore(Array.from({ length: 40 }, () => raw({ text: 'x' }))).length, worksConfig.ai.max_lines);
  assert.deepEqual(givenTypes([{ id: 'a', title: 'A', role: 'boss', params: [{ id: 'Bad Key', title: 'x', kind: 'text' }] }, 5]), [{ id: 'a', title: 'A', role: 'line', unit: null, params: [] }]);
  assert.equal((WORK_SCHEMA as any).properties.lines.items.additionalProperties, false);
});

async function start(storage: ReturnType<typeof temporaryStore>, workReader: unknown) {
  const server = createApp({ store: storage.store, ownerToken: token, triage: { planner: null, workReader: workReader as never, everyMs: 3_600_000 } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { post: (body: unknown, auth = token) => fetch(`${base}/api/tasks/works/read`, { method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    config: async () => await (await fetch(`${base}/capture-config.json`)).json() as any,
    stop: async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); } };
}

test('the AI gets the phrase and the types under short keys; nothing is written to the journal; the spend is counted', async () => {
  const storage = temporaryStore();
  const seen: WorkInput[] = [];
  const app = await start(storage, async (input: WorkInput) => { seen.push(input); return { lines: [raw({ type: keyOf('trip'), text: 'К клиенту', qty: '64', unit: 'км' })], usage: { input_tokens: 900, output_tokens: 60 } }; });
  try {
    const before = storage.store.listEvents({ limit: 100 }).events.length;
    const body = { title: 'Камеры', text: 'проехал 64 км', currency: 'BYN', types: worksConfig.types };
    const answer = await app.post(body);
    assert.equal(answer.status, 200);
    assert.deepEqual(await answer.json(), { lines: [{ type: idOf('trip'), text: 'К клиенту', qty: 64, unit: 'км' }] });
    assert.equal(seen[0]!.currency, 'BYN');
    assert.equal(seen[0]!.types[0]!.key, 't1');
    assert.equal(storage.store.listEvents({ limit: 100 }).events.length, before);
    assert.ok(storage.store.triage.spent(new Date().toISOString().slice(0, 7)) > 0);
    assert.equal((await app.post({ ...body, text: ' ' })).status, 400);
    assert.equal((await app.post({ ...body, text: 'а'.repeat(1001) })).status, 400);
    assert.equal((await app.post({ ...body, types: [] })).status, 400);
    assert.equal((await app.post(body, 'wrong')).status, 401);
    assert.equal((await app.config()).works.types.length, worksConfig.types.length);
  } finally { await app.stop(); storage.cleanup(); }
});

test('without an AI key or with a failing AI the phrase is not read, and says why', async () => {
  const storage = temporaryStore();
  const body = { title: 'x', text: 'сделал', types: worksConfig.types };
  const none = await start(storage, null);
  try { assert.equal((await none.post(body)).status, 409); } finally { await none.stop(); }
  const broken = await start(storage, async () => { throw new Error('нет связи'); });
  try { const answer = await broken.post(body); assert.equal(answer.status, 502); assert.match(((await answer.json()) as { error: string }).error, /нет связи/); } finally { await broken.stop(); storage.cleanup(); }
});
