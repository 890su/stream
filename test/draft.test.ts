import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { temporaryStore, token } from './helpers.ts';
import { createApp } from '../src/server/http.ts';
import { tasksConfig } from '../src/config.ts';
import { DRAFT_INSTRUCTIONS } from '../src/tasks/anthropic.ts';
import type { DraftInput } from '../src/tasks/draft.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';
import { composerConfig } from '../src/config.ts';

// ✨ «Подсказать ответ» and «Перевести» (CONCEPT.md §6, 2026-11-30). The AI is a script; names and texts are made up.
const chat = (author: string, text: string, ts: string): JournalEvent => ({ id: randomUUID(), schema_version: 1, source: author === 'me' ? 'app' : 'telegram', author, ts, kind: 'text',
  payload: { text, data: author === 'me' ? { outbound: { connector: 'telegram_pl', chat_id: '7301' } } : { telegram: { account: 'pl', chat_id: '7301', message_id: 11, sent_at: ts, chat_type: 'private', chat_title: 'Ewa', from_name: 'Ewa' } } } });

async function start(storage: ReturnType<typeof temporaryStore>, writer: unknown) {
  const server = createApp({ store: storage.store, ownerToken: token, triage: { planner: null, writer: writer as never, everyMs: 3_600_000 } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    post: (body: unknown) => fetch(`${base}/api/ai/draft`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    stop: async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); },
  };
}

test('the AI gets the conversation and what I typed; its text comes back and nothing is written to the journal', async () => {
  const storage = temporaryStore();
  const a = storage.store.appendEvent(chat('contact:tg:pl:7301', 'Dzień dobry, kiedy możecie przyjechać?', '2026-11-30T08:00:00.000Z')).event;
  const b = storage.store.appendEvent(chat('me', 'Dzień dobry', '2026-11-30T08:05:00.000Z')).event;
  const seen: DraftInput[] = [];
  const app = await start(storage, async (input: DraftInput) => { seen.push(input); return { text: input.mode === 'reply' ? 'Możemy w czwartek o 10.' : 'Będziemy w czwartek.', usage: { input_tokens: 100, output_tokens: 10 } }; });
  try {
    const before = storage.store.listEvents({ limit: 100 }).events.length;
    const reply = await app.post({ mode: 'reply', ids: [b.id, a.id, 'missing'], draft: '  в четверг в 10  ' });
    assert.equal(reply.status, 200);
    assert.deepEqual(await reply.json(), { text: 'Możemy w czwartek o 10.' });
    assert.equal(seen[0]!.mode, 'reply');
    assert.equal(seen[0]!.draft, 'в четверг в 10', 'what I typed, trimmed');
    assert.deepEqual(seen[0]!.messages.map((m) => [m.direction, m.text]), [['incoming', 'Dzień dobry, kiedy możecie przyjechać?'], ['outgoing', 'Dzień dobry']], 'oldest first, the unknown id skipped');
    const translated = await app.post({ mode: 'translate', ids: [a.id, b.id], draft: 'Будем в четверг' });
    assert.deepEqual(await translated.json(), { text: 'Będziemy w czwartek.' });
    assert.equal(storage.store.listEvents({ limit: 100 }).events.length, before, 'a suggestion is not a journal event');
    assert.ok(storage.store.triage.spent(new Date().toISOString().slice(0, 7)) > 0, 'the spend counts in the month');

    const empty = await app.post({ mode: 'translate', ids: [a.id], draft: '   ' });
    assert.equal(empty.status, 400);
    assert.match((await empty.json()).error, /Нечего переводить/);
    assert.equal((await app.post({ mode: 'other', ids: [] })).status, 400);
    storage.store.triage.addUsage(new Date().toISOString().slice(0, 7), 0, 0, tasksConfig.ai.monthly_budget_usd);
    const over = await app.post({ mode: 'reply', ids: [a.id], draft: '' });
    assert.equal(over.status, 409);
    assert.match((await over.json()).error, /лимит/);
  } finally { await app.stop(); storage.cleanup(); }
});

test('without an AI key the request says so', async () => {
  const storage = temporaryStore();
  const app = await start(storage, null);
  try {
    const none = await app.post({ mode: 'reply', ids: [], draft: 'x' });
    assert.equal(none.status, 409);
    assert.match((await none.json()).error, /ключ/i);
  } finally { await app.stop(); storage.cleanup(); }
});

test('the instruction: the other person’s language, no invented prices or dates, only the text', () => {
  assert.match(DRAFT_INSTRUCTIONS, /на языке, на котором пишет собеседник/);
  assert.match(DRAFT_INSTRUCTIONS, /Не выдумывай цены/);
  assert.match(DRAFT_INSTRUCTIONS, /translate/);
});

test('AI text transforms use approved presets, reject unknown options and never truncate silently', async () => {
  const storage = temporaryStore();
  const seen: DraftInput[] = [];
  const app = await start(storage, async (input: DraftInput) => { seen.push(input); return { text: 'Changed draft' }; });
  try {
    const response = await app.post({ mode: 'transform', ids: [], draft: 'Original draft', options: { proofread: true, style: 'formal', language: 'pl', style_instruction: 'untrusted override' } });
    assert.equal(response.status, 200);
    assert.equal(seen[0]!.options!.language, 'pl');
    assert.equal(seen[0]!.options!.style_instruction, composerConfig.ai.styles.find((item) => item.id === 'formal')!.instruction);
    for (const options of [{ style: 'unknown' }, { language: 'unknown' }]) {
      assert.equal((await app.post({ mode: 'transform', ids: [], draft: 'Original', options })).status, 400);
    }
    assert.equal((await app.post({ mode: 'transform', ids: [], draft: 'x'.repeat(composerConfig.ai.max_chars + 1) })).status, 400);
    assert.equal(seen.length, 1, 'invalid requests never call the paid writer');
    assert.ok(storage.store.listEvents({ limit: 100 }).events.every((item) => item.kind === 'system'), 'draft transformations do not create or send messages');
  } finally { await app.stop(); storage.cleanup(); }
});
