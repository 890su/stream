// Draws the address book list and the top of the person card over a minimal stand-in for the DOM.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { contactsNodes } from '../web/contactspanel.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { fieldScroll } from '../web/panelnav.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { personCard } from '../web/personcard.js';

class Node {
  children: any[] = []; dataset: Record<string, string> = {}; attributes: Record<string, string> = {};
  style = { setProperty: (_name: string, _value: string) => {} };
  textContent = ''; className = ''; onclick?: () => void; oninput?: () => void; value = ''; hidden = false; href = '';
  tag: string;
  constructor(tag: string) { this.tag = tag; }
  append(...items: any[]) { this.children.push(...items); }
  replaceChildren(...items: any[]) { this.children = items; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  addEventListener() {}
}
(globalThis as any).document = { createElement: (tag: string) => new Node(tag), createElementNS: (_: string, tag: string) => new Node(tag) };

const all = (node: any): any[] => (node instanceof Node ? [node, ...node.children.flatMap(all)] : []);
const texts = (nodes: any[]) => nodes.flatMap(all).map((node) => node.textContent).filter(Boolean);
// People and numbers are made up.
const person = (n: number) => ({ id: `p${n}`, name: `Тестовый ${String(n).padStart(3, '0')}`, phones: [], emails: [], addresses: [], telegram: [], note: '', roles: [], status: 'active',
  points: [`tel:+3752900${String(n).padStart(5, '0')}`], google: [{ account: 'x@example.com', identity: `c${n}`, deleted: false, organizations: [{ name: 'ВАСИЛЁК', title: 'директор' }] }] });

test('the list shows the company and a page of people, «Ещё» adds the rest, a search starts over', () => {
  const state: any = { query: '' };
  const nodes = contactsNodes({ people: Array.from({ length: 70 }, (_, i) => person(i + 1)), conversations: [], state, onOpen: () => {} });
  const [, search, rows] = nodes as any[];
  assert.equal(rows.children.length, 61);
  assert.ok(texts([rows.children[0]]).includes('ВАСИЛЁК — директор'));
  assert.equal(rows.children[60].textContent, 'Ещё 10');
  rows.children[60].onclick();
  assert.equal(rows.children.length, 70);
  search.value = 'василек';
  search.oninput();
  assert.equal(rows.children.length, 61);
});

test('the card starts with the work, then a row of icons per number without captions (owner, 2026-12-15)', () => {
  const written: string[] = [];
  const opened: string[] = [];
  const box: any = personCard(person(1), { counterparties: [], tasks: [], people: [], savePerson: () => {},
    conversations: [{ key: 'tel:+375290000001', title: 'Тестовый 001', last: '2026-11-21T10:00:00Z' }],
    writeTo: (chat: any) => written.push(chat.key), openChat: (key: string) => opened.push(key) });
  const nodes = all(box);
  assert.equal(nodes[1].textContent, person(1).name);
  assert.ok(nodes.some((node) => node.textContent === 'ВАСИЛЁК — директор'));
  const call = nodes.find((node) => node.tag === 'a');
  assert.equal(call.href, 'tel:+375290000001');
  const labelled = (label: string) => nodes.find((node) => node.attributes['aria-label'] === label);
  labelled('SMS · +375290000001').onclick();
  labelled('Viber · +375290000001').onclick();
  assert.deepEqual(written, ['sms|+375290000001', 'viber|+375290000001']);
  assert.ok(!texts([box]).some((text) => /Позвонить|Открыть чат/.test(text)), 'the names are the tooltips, the chat is one feed');
  assert.deepEqual(opened, []);
});

test('contact sections separate work, tasks and Google copies while keeping account controls scoped', async () => {
  const box = personCard(person(3), { counterparties: [], tasks: [], views: [], googleStatus: async () => ({ accounts: [
    { email: 'x@example.com', writable: true }, { email: 'other@example.com', writable: true },
  ] }) });
  const click = (text: string) => all(box).find((node) => node.textContent === text).onclick();
  assert.ok(!texts([box]).includes('Удалить из этого аккаунта'));
  click('Задачи');
  assert.ok(texts([box]).includes('Завершённые · 0'));
  assert.ok(!texts([box]).includes('Почта'));
  click('Аккаунты');
  await Promise.resolve();
  assert.ok(texts([box]).includes('Перенести в другой аккаунт'));
  assert.ok(texts([box]).includes('Удалить из этого аккаунта'));
  assert.ok(!texts([box]).includes('Завершённые · 0'));
  click('Данные');
  assert.equal(texts([box]).filter((s) => s === person(3).name).length, 1);
});

test('without a Google address book the list says so; once it is read — not', () => {
  const said = (people: any[]) => texts([(contactsNodes({ people, conversations: [], state: { query: '' }, onOpen: () => {} }) as any[])[2]]).filter((text) => text.startsWith('Адресная книга Google не загружена'));
  assert.equal(said([{ ...person(1), google: undefined }]).length, 1);
  assert.equal(said([person(1)]).length, 0);
});

test('a contact card opens only its live linked notes', () => {
  const views = ['Текст', 'Архив', 'Другая запись'].map((text, i) => ({ text, id: String(i), archived: i === 1,
    refs: { people: [i === 2 ? 'p2' : 'p1'] }, event: { source: 'app', kind: 'text', author: 'me' } }));
  let opened = '';
  const nodes = all(personCard(person(1), { counterparties: [], tasks: [], views,
    openNote: ({ view }: any) => { opened = view.id; } }));
  assert.ok(!nodes.some((node) => ['Архив', 'Другая запись'].includes(node.textContent)));
  nodes.find((node) => node.textContent === 'Текст').onclick();
  assert.equal(opened, '0');
});

test('a field typed in inside a left panel lets the panel reach down to the keyboard, over the input and the navigation (phone)', () => {
  const css = readFileSync(new URL('../web/navigation.css', import.meta.url), 'utf8');
  const block = css.slice(css.search(/@media \(max-width: 1099px\) \{\s*body:has\(\.drawer :is\(input, textarea\):focus\)/));
  assert.match(block, /^@media \(max-width: 1099px\) \{\s*body:has\(\.drawer :is\(input, textarea\):focus\) :is\(\.drawer, \.drawer-backdrop\) \{ bottom: env\(keyboard-inset-height, 0px\); \}/);
  assert.match(block.slice(0, 600), /\.drawer \.drawer-body \{ padding-bottom: 70dvh; \}/);
});

test('the panel scrolls a focused field to its top, never below zero', () => {
  assert.equal(fieldScroll(0, 470, 60), 402);
  assert.equal(fieldScroll(100, 70, 60), 102);
  assert.equal(fieldScroll(0, 50, 60), 0);
});
