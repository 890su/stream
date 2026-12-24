// Checks «Процесс» of a task (CONCEPT.md §2.14, owner 2026-12-19): comments and work lines in one timeline.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { joinWork, processItems, measurable, commentText } from '../web/process.js';

const comment = (id: string, ts: string, text = 'текст') => ({ id, text, event: { ts, author: 'me', payload: { text } } });
const line = (id: string, at: string, note?: string) => ({ id, at, type: null, text: id, ...(note ? { note } : {}) });

test('a line read from a comment stands under it; others stand by themselves at their time, the oldest first', () => {
  const items = processItems(
    [comment('c2', '2026-12-19T12:00:00Z'), comment('c1', '2026-12-19T09:00:00Z')],
    [line('l1', '2026-12-19T12:00:05Z', 'c2'), line('l2', '2026-12-19T10:00:00Z'), line('l3', '2026-12-19T12:00:05Z', 'c2'), line('l4', '2026-12-19T13:00:00Z', 'gone')],
  );
  assert.deepEqual(items.map((item: any) => item.kind === 'comment' ? `${item.view.id}[${item.lines.map((one: any) => one.id).join(',')}]` : item.line.id),
    ['c1[]', 'l2', 'c2[l1,l3]', 'l4'], 'a line whose comment is gone stands by itself');
});

test('only words with something measurable go to the AI; the pattern is the registry\'s', () => {
  const hint = JSON.parse(readFileSync(new URL('../registry/works.json', import.meta.url), 'utf8')).measure_hint;
  for (const text of ['поставил камеру за 280', 'полтора часа на месте', 'съездил, 40 км', 'Час на настройку', 'бесплатно по гарантии']) assert.ok(measurable(text, hint), text);
  for (const text of ['клиент не отвечает', 'жду пароль от роутера', '']) assert.equal(measurable(text, hint), false, text);
  assert.equal(measurable('текст', '('), false, 'a broken pattern reads nothing');
  assert.equal(commentText({ event: { payload: { text: 'из события' } } }), 'из события');
});

test('work of one sentence is one record; lines by hand and other sentences stay apart', () => {
  const line = (id: string, at: string, said?: string) => ({ kind: 'line', line: { id, at, ...(said ? { said } : {}) } });
  const joined = joinWork([line('1', 'a', 'час и 30 км'), line('2', 'a', 'час и 30 км'), { kind: 'event' }, line('3', 'a', 'час и 30 км'), line('4', 'b'), line('5', 'b')]);
  assert.deepEqual(joined.map((item: any) => item.lines?.map((one: any) => one.id).join('') ?? item.kind), ['12', 'event', '3', '4', '5']);
});
