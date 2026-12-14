// A task and its order on the screen (CONCEPT.md §2.15). Made-up data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { orderFacts, orderText, handlerChange } from '../web/orderline.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldProjects } from '../web/projects.js';

test('the order in words', () => {
  assert.equal(orderFacts({ number: 'Б-12', status: 'accepted', executor: 'Иван' }), 'Заявка Б-12 · в работе · Иван');
  assert.equal(orderFacts({ number: 'Б-12', status: 'open' }), 'Заявка Б-12 · ждёт, кто примет');
  assert.equal(orderFacts(null), null);
});

test('the group reads the description, the client and the phones that are not in it yet', () => {
  const roles = { author: 'tel:+375291112233', executors: ['me'], members: ['tel:+375291112233', 'tg:5', 'tel:+375447778899'] };
  const nameOf = (party: string) => ({ 'tel:+375291112233': 'Анна' } as Record<string, string>)[party] ?? party.slice(4);
  assert.equal(orderText({ note: 'Не печатает. Звонить 8 (044) 777-88-99', roles }, { nameOf, counterparty: 'ООО Ромашка' }), 'Не печатает. Звонить 8 (044) 777-88-99\nКлиент: ООО Ромашка\nТелефон: +375291112233 (Анна)');
  assert.equal(orderText({}), '');
});

test('the handler: a new bot takes orders and sends works without the costs; no works — no costs', () => {
  const on = handlerChange(null, { connector: 'orders_by' });
  assert.deepEqual(on, { connector: 'orders_by', take: true, works: true, costs: false });
  assert.equal(handlerChange(on, { costs: true }).costs, true);
  assert.equal(handlerChange({ ...on, costs: true }, { works: false }).costs, false);
  assert.equal(handlerChange(on, { connector: null }), null);
  const event = (project: object, n: number) => ({ kind: 'project_change', ts: `2026-12-14T10:0${n}:00Z`, payload: { ref: { type: 'project', id: 'p' }, data: { project } } });
  assert.deepEqual(foldProjects([event({ op: 'create', title: '890.by' }, 1), event({ op: 'update', handler: on }, 2)])[0].handler, on);
});
