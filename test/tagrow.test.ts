import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { createTagRow } from '../web/tagrow.js';

// The row over the input (CONCEPT.md §2.2). Tags and words are made up.
const node = () => ({ children: [] as any[], dataset: {} as Record<string, string>, label: '', className: '', innerHTML: '',
  replaceChildren(...items: any[]) { this.children = items; }, setAttribute() {}, append(text: string) { this.label = text; } });
const dictionary = (extra: object) => ({ engine: 'local-v1', auto_threshold: 0.8, suggest_limit: 10, tags: [{ tag: '#расход', hints: ['заплатил', 'zł'] }], ...extra });

function setup(extra: object) {
  const row = node();
  (globalThis as any).document = { querySelector: () => row, createElement: node };
  const tags = createTagRow({ dictionary: dictionary(extra), getViews: () => [], onChange: () => {} });
  return { tags, shown: () => row.children.map((item: any) => item.label) };
}

test('with the panel put away nothing is offered or switched on over the input', () => {
  const { tags, shown } = setup({ input_suggestions: false });
  tags.update('заплатил 50 zł #гараж');
  assert.deepEqual(shown(), []);
  assert.deepEqual(tags.active(), ['#гараж']); // a typed tag still goes with the message
  assert.deepEqual(tags.tagging().suggested, []);
  assert.deepEqual(tags.tagging().auto, []);
  tags.addNew('дом'); // picked by hand in «связь»
  assert.deepEqual(shown(), ['#дом']);
});

test('with the panel on, the row offers what the words suggest', () => {
  const { tags, shown } = setup({});
  tags.update('заплатил 50 zł');
  assert.ok(shown().includes('#расход'));
});
