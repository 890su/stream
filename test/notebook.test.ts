// Tests notebook facets and filter isolation using contract-valid fictional notes and explicit links.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { event } from './helpers.ts';
import { validateEvent } from '../src/contracts/validate.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { project } from '../web/projection.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { filterNotes } from '../web/notes.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { noteFacetGroups, notePanelNodes } from '../web/notepanel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { createNotesList } from '../web/notesview.js';

const groups = JSON.parse(readFileSync(new URL('../registry/capture.json', import.meta.url), 'utf8')).notes_navigation;
const first = event({ payload: { text: 'Взять ключи у мастера', tags: ['#дом'] } });
const second = event({ payload: { text: 'Проверить размер двери', tags: ['#ремонт'] } });
const personId = '00000000-0000-4000-8000-000000000001';
const orgId = '00000000-0000-4000-8000-000000000002';
const refs = event({ ts: '2026-11-11T10:01:00.000Z', kind: 'correction', payload: { ref: { type: 'event', id: first.id }, data: { op: 'refs', people: [personId], counterparties: [orgId] } } });
for (const item of [first, second, refs]) validateEvent(item);
const views = project([first, second, refs]);
const context = { keys: new Map(), tasksById: new Map(), people: [{ id: personId, name: 'Лев Тестов' }], counterparties: [{ id: orgId, title: 'Тестовая мастерская' }] };

class Node {
  children: any[] = []; dataset: Record<string, string> = {}; attributes: Record<string, string> = {};
  textContent = ''; className = ''; value = ''; open = false; onclick?: (...args: any[]) => void;
  classList = { add() {} };
  get firstElementChild() { return this; }
  get firstChild() { return this; }
  append(...items: any[]) { this.children.push(...items); }
  replaceChildren(...items: any[]) { this.children = items; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  addEventListener() {}
}
(globalThis as any).document = { createElement: () => new Node(), createElementNS: () => new Node() };
const all = (node: any): any[] => node instanceof Node ? [node, ...node.children.flatMap(all)] : [];

test('registry facets show only explicit links of live notes, with their names and counts', () => {
  const facets = noteFacetGroups(views, context, groups);
  assert.deepEqual(facets.map((group: any) => group.title), ['Метки', 'Контакты', 'Организации', 'Задачи']);
  assert.deepEqual(facets.find((group: any) => group.field === 'people').items, [{ id: personId, title: 'Лев Тестов', count: 1 }]);
  assert.equal(facets.find((group: any) => group.field === 'tasks').items.length, 0);
  assert.equal(noteFacetGroups(views.map((view: any) => ({ ...view, archived: true })), context, groups).every((group: any) => !group.items.length), true);
});

test('text, tags and contact/organization filters intersect; mentions do not become links', () => {
  assert.deepEqual(filterNotes(views, { ...context, facet: { field: 'people', id: personId }, query: 'ключи мастера', tags: ['#дом'] }).map((view: any) => view.id), [first.id]);
  assert.deepEqual(filterNotes(views, { ...context, facet: { field: 'counterparties', id: orgId }, tags: ['#ремонт'] }), []);
  assert.deepEqual(filterNotes(views, { ...context, filter: 'free' }).map((view: any) => view.id), [second.id]);
  assert.deepEqual(filterNotes(views, { ...context, facet: { field: 'people', id: 'unknown' } }), []);
});

test('notebook selection survives list redraws, ignores chat tags and resets completely on All', () => {
  const list = createNotesList({ redraw() {}, actions: {}, queueConfig: () => ({}), hasOlder: () => false, loadOlder() {} });
  list.show({ facet: { field: 'people', id: personId, title: 'Лев Тестов' }, tags: ['#дом'], query: 'ключи' });
  const draw = () => list.nodes({ views, context, tags: ['unrelated-chat-tag'], node: () => new Node() });
  draw();
  assert.equal(list.head().count, 1);
  assert.match(list.head().title, /Лев Тестов/);
  assert.equal(draw().flatMap(all).filter((node: any) => node.dataset.note).length, 1);
  list.show('all');
  draw();
  assert.equal(list.head().count, 2);
  assert.deepEqual(list.selection(), { filter: 'all', tags: [], facet: null, query: '' });
});

test('board uses independent cards, pin actions and a creation control with the active filters', () => {
  const calls: any[] = [];
  const actions = { create: (selection: any) => calls.push(selection.tags), style: (view: any, change: any) => calls.push([view.id, change]) };
  const list = createNotesList({ redraw() {}, actions, queueConfig: () => ({}), hasOlder: () => false, loadOlder() {} });
  list.show({ tags: ['#дом'] });
  const nodes = list.nodes({ views, context, node: () => new Node() }).flatMap(all);
  const find = (name: string) => nodes.find((node: Node) => node.className.split(' ').includes(name));
  assert.ok(find('note-board'));
  assert.equal(find('note-card').dataset.note, first.id);
  assert.equal(find('date-pill'), undefined);
  find('note-create').onclick();
  find('note-pin').onclick();
  assert.deepEqual(calls, [['#дом'], [first.id, { pinned: true }]]);
});

test('sidebar reset and Enter search produce the selections the centre consumes', () => {
  const picked: any[] = [];
  const nodes = notePanelNodes({ views, context, groups, state: { filter: 'all', tags: ['#дом'], facet: null, query: '' }, expanded: new Map(), pageSize: 50,
    onPick: (selection: any) => picked.push(selection), onSearch() {} });
  const reset = nodes.flatMap(all).find((node: any) => node.textContent === 'Сбросить фильтры');
  reset.onclick();
  nodes[0].value = 'размер';
  nodes[0].onkeydown({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(picked, ['all', { query: 'размер' }]);
});

test('a base filter highlights only its own row, without also selecting All', () => {
  const nodes = notePanelNodes({ views, context, groups, state: { filter: 'free', tags: [], facet: null, query: '' }, expanded: new Map(), pageSize: 50,
    onPick() {}, onSearch() {} });
  const active = nodes.flatMap(all).filter((node: any) => node.attributes['aria-pressed'] === 'true');
  assert.equal(active.length, 1);
  assert.ok(active[0].children.some((node: any) => node.textContent === 'Без связей'));
});
