// Redraws run one at a time and live events come in batches (web/holdrender.js serialRender, gathered).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { serialRender, gathered } from '../web/holdrender.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function slowRender() {
  const calls: Record<string, unknown>[] = [];
  let release: () => void = () => {};
  const render = (options: Record<string, unknown> = {}) => {
    calls.push(options);
    return new Promise<number>((resolve) => { release = () => resolve(calls.length); });
  };
  return { calls, render, finish: () => release() };
}

test('a hundred live events during one redraw give one more redraw, not a hundred', async () => {
  const { calls, render, finish } = slowRender();
  const draw = serialRender(render);
  const first = draw();
  const rest = Array.from({ length: 100 }, () => draw());
  assert.equal(calls.length, 1);
  finish();
  assert.equal(await first, 1);
  await tick();
  assert.equal(calls.length, 2);
  finish();
  const results = await Promise.all(rest);
  assert.ok(results.every((value: number) => value === 2), 'every waiting caller sees the redraw that covered its change');
  await tick();
  assert.equal(calls.length, 2);
});

test('the follow-up redraw keeps what any of the folded calls asked for', async () => {
  const { calls, render, finish } = slowRender();
  const draw = serialRender(render);
  void draw({ quiet: true });
  const pin = { id: 'row' };
  const later = Promise.all([draw({ quiet: true, bottom: true }), draw({ quiet: true, pin }), draw({ quiet: true, top: false })]);
  finish();
  await tick();
  assert.deepEqual(calls[1], { quiet: true, bottom: true, pin });
  finish();
  await later;
  void draw({ quiet: true });
  void draw({ quiet: true });
  void draw({});
  finish();
  await tick();
  assert.equal(calls[3]?.quiet, false, 'one call that wants the animation gets it');
  finish();
});

test('a failed redraw rejects its callers and the next one still runs', async () => {
  let fail = true;
  let count = 0;
  const draw = serialRender(async () => { count += 1; await tick(); if (fail) throw new Error('broken'); return count; });
  const first = draw();
  const second = draw();
  await assert.rejects(first, /broken/);
  fail = false;
  assert.equal(await second, 2);
  assert.equal(await draw(), 3);
});

test('live events of one chunk are cached and drawn as one batch', async () => {
  const batches: string[][] = [];
  const receive = gathered(async (batch: string[]) => { batches.push(batch); await tick(); });
  const waits = ['a', 'b', 'c'].map((id) => receive(id));
  await Promise.all(waits);
  assert.deepEqual(batches, [['a', 'b', 'c']]);
  await receive('d');
  assert.deepEqual(batches, [['a', 'b', 'c'], ['d']]);
});

test('an event that comes while its batch is written goes into the next batch, not lost', async () => {
  const batches: string[][] = [];
  let late: Promise<unknown> | null = null;
  const receive = gathered(async (batch: string[]) => { batches.push(batch); if (!late) late = receive('late'); await tick(); });
  await receive('first');
  await late;
  assert.deepEqual(batches, [['first'], ['late']]);
});
