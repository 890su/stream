// The task line in the head of an open chat (owner, 2026-12-30): the selected task, «Ещё X ⌄» for the rest or «+»
// when it is the only one, and choosing in the spread list. A small DOM stub, fictional tasks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatTaskLine } from '../web/chattasks.js';

class Node {
  children: any[] = [];
  attrs: Record<string, string> = {};
  className = '';
  textContent = '';
  value = '';
  placeholder = '';
  type = '';
  title = '';
  onclick?: Function;
  onkeydown?: Function;
  tag: string;
  constructor(tag: string) { this.tag = tag; }
  classList = { add: (...names: string[]) => { this.className = [this.className, ...names].filter(Boolean).join(' '); }, toggle() {}, contains: (name: string) => this.className.split(' ').includes(name) };
  set innerHTML(_: string) { this.children = [new Node('svg')]; }
  get firstChild() { return this.children[0]; }
  append(...items: any[]) { this.children.push(...items); }
  replaceChildren(...items: any[]) { this.children = items; }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  setSelectionRange() {}
  addEventListener() {}
  focus() {}
  blur() {}
  querySelector(selector: string) { return all(this).find((node) => selector.split(' ').every((part) => node.className.split(' ').includes(part.replace('.', '')))) ?? null; }
}
const all = (node: Node): Node[] => node.children.filter((item) => item instanceof Node).flatMap((child) => [child, ...all(child)]);
const byClass = (node: Node, name: string): any[] => all(node).filter((item) => item.className.split(' ').includes(name));

// Each test file runs in its own process: the stub stays for the clicks made after drawing.
Object.assign(globalThis, { document: { createElement: (tag: string) => new Node(tag) } });
let chat = 0;
const draw = (tasks: any[], on: Record<string, Function> = {}) => chatTaskLine({ conversation: { key: `tel:+4850000000${chat++}`, title: 'Анна' }, tasks,
  on: { openTask() {}, done() {}, create() {}, typed: () => '', chooseLink() {}, unlink() {}, unlinkTask() {}, select() {}, ...on } });
const tasks = [{ id: 'a', title: 'Счёт за ремонт' }, { id: 'b', title: 'Выезд в субботу' }, { id: 'c', title: 'Запчасти' }];

test('the selected task with «Ещё X» for the rest of the chat', () => {
  const line = draw(tasks);
  assert.equal(byClass(line, 'conv-task')[0].textContent, 'Счёт за ремонт');
  const more = byClass(line, 'conv-count')[0];
  assert.equal(more.attrs['aria-label'], 'Ещё задач: 2');
  assert.equal(byClass(more, 'conv-count-n')[0].textContent, 'Ещё 2');
  assert.equal(byClass(line, 'conv-add').length, 0, 'no «+» beside the count: the list has its field');
});

test('a lone task has «+» instead of the count', () => {
  const line = draw(tasks.slice(0, 1));
  assert.equal(byClass(line, 'conv-count').length, 0);
  assert.equal(byClass(line, 'conv-add').length, 1);
});

test('a task chosen in the spread list becomes the selected one and the list folds', () => {
  const picked: string[] = [];
  const line = draw(tasks, { select: (task: any) => picked.push(task.id) });
  byClass(line, 'conv-count')[0].onclick();
  const rows = byClass(line, 'conv-ttext');
  assert.deepEqual(rows.map((row) => row.textContent), ['Счёт за ремонт', 'Выезд в субботу', 'Запчасти']);
  assert.equal(byClass(line, 'conv-trow')[0].attrs['aria-current'], 'true');
  rows[1].onclick();
  assert.deepEqual(picked, ['b']);
  assert.equal(byClass(line, 'conv-tasks').length, 0, 'folded after the choice');
});
