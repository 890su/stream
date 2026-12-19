// A second long press selects the word under the finger (web/textselect.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { wordAt } from '../web/textselect.js';

test('the word around the finger, in any alphabet; just after a word — that word; a sign alone', () => {
  const text = 'Акт 26495 от Шестюк, please.';
  const word = (offset: number) => { const [start, end] = wordAt(text, offset); return text.slice(start, end); };
  assert.equal(word(1), 'Акт');
  assert.equal(word(5), '26495');
  assert.equal(word(14), 'Шестюк');
  assert.equal(word(19), 'Шестюк', 'the comma right after the word');
  assert.equal(word(22), 'please');
  assert.equal(word(3), 'Акт', 'the space right after the word');
  assert.deepEqual(wordAt('', 0), [0, 0]);
  assert.equal(word(999), 'please', 'past the end — the last word');
});
