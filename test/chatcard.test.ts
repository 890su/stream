// The chat's task card (docs/plans/2026-12-30-chat-task-panel-design.md): which fields stand as lines, which wait behind «Ещё».
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatRows } from '../web/chatcard.js';

const chip = (key: string, text = '', more: Record<string, unknown> = {}) => ({ key, icon: key, title: key, text, empty: !text, late: false, fixed: false, ...more });
const keys = (list: Array<{ key: string }>) => list.map((item) => item.key);

test('the time fields are one strip of icons, the rest are lines, the rare empty ones wait behind «Ещё» (owner, 2026-12-30)', () => {
  const chips = [chip('start', 'пт 2 янв'), chip('who', 'Анна'), chip('due'), chip('remind'), chip('repeat'), chip('estimate'), chip('project', 'Обслуживание'),
    chip('priority', 'Высокий'), chip('tags'), chip('note'), chip('people')];
  const { when, lines, more } = chatRows(chips);
  assert.deepEqual(keys(when), ['start', 'due', 'remind', 'repeat', 'estimate'], 'every time field, set or not, in one order');
  assert.deepEqual(when.map((item: any) => item.empty), [false, true, true, true, true], 'an empty one is only its icon');
  assert.deepEqual(keys(lines), ['project', 'priority']);
  assert.deepEqual(keys(more), ['tags']);
});

test('a fixed empty field is not offered', () => {
  const { when, more } = chatRows([chip('start', 'Готово 30 дек 10:00', { fixed: true }), chip('due', '', { fixed: true }), chip('context')]);
  assert.deepEqual(keys(when), ['start']);
  assert.deepEqual(keys(more), ['context']);
});

class Node {
  children: any[] = []; attributes: Record<string, string> = {}; textContent = ''; className = ''; title = ''; type = ''; onclick: null | (() => void) = null; tag: string;
  classList = { add: () => {}, contains: () => false };
  dataset: Record<string, string> = {}; style = { width: '' };
  get childElementCount() { return this.children.length; }
  set innerHTML(_: string) { this.children = [new Node('svg')]; }
  get firstChild() { return this.children[0]; }
  constructor(tag: string) { this.tag = tag; }
  append(...items: any[]) { this.children.push(...items); }
  replaceWith() {}
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  querySelector() { return null; }
}
const all = (node: any): any[] => [node, ...(node.children ?? []).flatMap(all)];

test("a fixed value is shown, not offered: a closed task's time, a given task's due (review 2026-12-30)", async () => {
  (globalThis as any).document = { createElement: (tag: string) => new Node(tag), createElementNS: (_: string, tag: string) => new Node(tag) };
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { chatCard } = await import('../web/chatcard.js');
  const opened: string[] = [];
  const card = chatCard({ id: 't' }, { chips: [chip('start', 'Готово 30 дек 10:00', { fixed: true }), chip('due', 'срок 31.12', { fixed: true }), chip('remind', 'за 1 час')],
    onField: (key: string) => opened.push(key) });
  const when = all(card).filter((node) => String(node.className).startsWith('chat-when ') || node.className === 'chat-when');
  assert.deepEqual(when.map((node) => node.tag), ['span', 'span', 'button']);
  for (const node of when) node.onclick?.();
  assert.deepEqual(opened, ['remind']);
});

test('a tile is the channel, the name, the role icons and × at the right — one order everywhere (owner, 2026-12-30)', async () => {
  (globalThis as any).document = { createElement: (tag: string) => new Node(tag), createElementNS: (_: string, tag: string) => new Node(tag) };
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { participantsBlock } = await import('../web/participants.js');
  const task = { id: 't', roles: { executors: ['tel:+48500100299'], members: ['tel:+48500100201'] } };
  const block = participantsBlock(task, { wrap: true, hideAdd: true, nameOf: (party: string) => party, save: () => {},
    select: { order: ['tel:+48500100299', 'tel:+48500100201'], selected: [], channelOf: () => new Node('span'), onSelect: () => {}, onRemove: () => {} } });
  const tiles = all(block).filter((node) => String(node.className).startsWith('person-tile ') || node.className === 'person-tile');
  assert.equal(tiles.length, 2);
  for (const tile of tiles) assert.deepEqual(tile.children.map((node: any) => node.className.split(' ')[0]), ['person-tile-channel', 'person-tile-body', 'person-tile-icon', 'person-tile-remove']);
});
