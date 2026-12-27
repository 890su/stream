// Exercises executor sidebar selection and direct report submission with fictional tasks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Buildless browser module.
import { appPanelNodes } from '../web/apppanel.js';
// @ts-expect-error Buildless browser module.
import { worksBlock } from '../web/worksview.js';

class Node {
  children: any[] = [];
  attrs: Record<string, string> = {};
  listeners: Record<string, Function> = {};
  className = '';
  textContent = '';
  value = '';
  disabled = false;
  isConnected = true;
  onsubmit?: Function;
  onclick?: Function;
  oninput?: Function;
  tag: string;
  constructor(tag: string) { this.tag = tag; }
  append(...items: any[]) { this.children.push(...items); }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  addEventListener(key: string, run: Function) { this.listeners[key] = run; }
  focus() {}
  blur() {}
  requestSubmit() { return this.onsubmit?.({ preventDefault() {} }); }
}
const doc = { createElement: (tag: string) => new Node(tag), createElementNS: (_: string, tag: string) => new Node(tag) };
const find = (node: Node, className: string): Node | undefined => node.className.split(' ').includes(className) ? node : node.children.filter((item) => item instanceof Node).map((child) => find(child, className)).find(Boolean);

test('the executor sidebar contains five sections and routes each to its project', () => {
  const prior = globalThis.document;
  Object.assign(globalThis, { document: doc });
  try {
    const picked: any[] = [];
    const rows = appPanelNodes({ projects: [{ id: 'p', title: 'Учебный проект', executor_mode: true, status: 'active' }], tasks: [],
      current: { project: 'p', executor_section: 3 }, onExecutor: (...args: any[]) => picked.push(args), onNotices() {} });
    assert.deepEqual(rows.slice(0, 5).map((row: Node) => row.children[1].textContent), ['Входящие', 'Сегодня', 'Запланировано', 'Ожидание', 'Выполнено']);
    rows[3].onclick();
    assert.deepEqual(picked, [['p', 3]]);
    assert.equal(rows[3].attrs['aria-current'], 'page');
    assert.equal(rows.length, 6);
  } finally { Object.assign(globalThis, { document: prior }); }
});

test('report input saves directly on Enter, retains failed words and permits Shift Enter', async () => {
  const prior = globalThis.document;
  Object.assign(globalThis, { document: doc });
  try {
    let ok = false;
    const saved: string[] = [];
    const node = worksBlock({ id: 'report-test', works: [] }, { types: [], step: 15, reading: new Set(),
      onAdd: async (_: unknown, text: string) => { saved.push(text); return ok; }, onLine() {}, onTypes() {} });
    const input = find(node, 'works-input')!;
    const form = find(node, 'works-form')!;
    input.value = 'Проверили подключение';
    input.oninput!();
    await form.requestSubmit();
    assert.equal(input.value, 'Проверили подключение');
    ok = true;
    let prevented = false;
    input.listeners.keydown!({ key: 'Enter', shiftKey: true });
    assert.equal(saved.length, 1);
    input.listeners.keydown!({ key: 'Enter', shiftKey: false, preventDefault() { prevented = true; } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(prevented, true);
    assert.deepEqual(saved, ['Проверили подключение', 'Проверили подключение']);
    assert.equal(input.value, '');
  } finally { Object.assign(globalThis, { document: prior }); }
});
