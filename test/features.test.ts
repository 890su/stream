import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { setFeatures, setPersonFeatures, personChange, effectiveFeatures, grantedFeatures, has, rootView, signsInByLink, appTitle, markFeatures } from '../web/features.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { backTarget } from '../web/viewswitch.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { navActive, navItems } from '../web/bottomnav.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { plusItems } from '../web/plusmenu.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { refreshNow } from '../web/refreshnow.js';

// The same client as Stream and as the tasks app (CONCEPT.md §2.16).
const TASKS = { title: 'Задачи', signin: 'link', features: [] };
afterEach(() => { setFeatures(undefined); setPersonFeatures({ granted: null, off: [] }); });

test('without a word from the server everything is on, as before', () => {
  for (const name of ['chat', 'email', 'google', 'ai', 'system', 'orders', 'own']) assert.ok(has(name));
  assert.deepEqual([rootView(), signsInByLink(), appTitle()], ['home', false, 'Stream']);
  assert.deepEqual(navItems().map((item: any) => item.id), ['home', 'tasks', 'notes']); // «Календарь» — a tab of «Задачи» (2026-12-31)
});

test('the tasks app is an app of projects: «Проект · Мои · Уведомления», no section, button or request of a chat or one\'s own', () => {
  setFeatures(TASKS);
  assert.deepEqual([rootView(), signsInByLink(), appTitle()], ['tasks', true, 'Задачи']);
  assert.equal(backTarget('notes', null), 'tasks');
  assert.equal(backTarget('tasks', null), null, 'the root: the system leaves the app');
  assert.deepEqual(navItems().map((item: any) => [item.id, item.title]), [['tasks', 'Проект'], ['mine', 'Мои'], ['notices', 'Уведомления']]);
  assert.equal(navActive({ mode: 'tasks' }), 'tasks');
  assert.equal(navActive({ mode: 'tasks', mine: true }), 'mine');
  assert.equal(navActive({ mode: 'notices' }), 'notices');
  assert.deepEqual(plusItems().map((item: any) => item.id), [], 'nothing of one\'s own to make');
  const root = { dataset: {} as Record<string, string> };
  markFeatures(root as never);
  assert.deepEqual(root.dataset.without!.split(' ').sort(), ['ai', 'calendar', 'chat', 'email', 'focus', 'google', 'orders', 'own', 'own_tasks', 'system', 'token']);
});

test('a person\'s features: the owner\'s set less what they switched off; Stream keeps everything', () => {
  setFeatures({ title: 'Задачи', features: ['focus', 'calendar', 'own_tasks'] });
  setPersonFeatures({ granted: ['focus', 'own_tasks'], off: ['own_tasks'] });
  assert.deepEqual([has('focus'), has('calendar'), has('own_tasks'), has('own')], [true, false, false, false]);
  assert.deepEqual(grantedFeatures(), ['focus', 'own_tasks']);
  setPersonFeatures({ granted: null, off: [] });
  assert.deepEqual(effectiveFeatures().sort(), ['calendar', 'focus', 'own_tasks']);
  setFeatures(undefined); setPersonFeatures({ granted: ['focus'], off: ['focus'] });
  assert.ok(['own', 'focus', 'calendar', 'own_tasks', 'chat'].every(has));
});

test('with «Сегодня и Фокус» the app\'s sections are «Сегодня · Проекты · Календарь · Уведомления»', () => {
  setFeatures({ title: 'Задачи', signin: 'link', features: ['focus', 'calendar', 'own_tasks'] });
  assert.deepEqual(navItems().map((item: any) => [item.id, item.title]), [['tasks', 'Сегодня'], ['projects', 'Проекты'], ['calendar', 'Календарь'], ['notices', 'Уведомления']]);
  assert.equal(navActive({ mode: 'tasks', project: true }), 'projects');
  assert.equal(navActive({ mode: 'tasks' }), 'tasks');
  setPersonFeatures({ granted: null, off: ['calendar'] });
  assert.deepEqual(navItems().map((item: any) => item.id), ['tasks', 'projects', 'notices'], 'a feature switched off has no button');
  setPersonFeatures({ granted: null, off: ['focus', 'calendar'] });
  assert.deepEqual(navItems().map((item: any) => item.id), ['tasks', 'mine', 'notices'], 'without «Сегодня и Фокус» — the project app as it was');
});

test('a reload only when what the app shows would change: the app\'s own set given by name is no change (review 2026-12-25, I1)', () => {
  setFeatures({ title: 'Задачи', features: ['focus', 'calendar', 'own_tasks'] });
  const start = { granted: null, off: [] };
  assert.deepEqual(personChange(start, { granted: ['focus', 'calendar', 'own_tasks'] }), { merged: { granted: ['focus', 'calendar', 'own_tasks'], off: [] }, changed: false });
  assert.equal(personChange(start, { granted: ['focus'] }).changed, true);
  assert.equal(personChange({ granted: ['focus'], off: [] }, { off: ['focus'] }).changed, true);
  assert.equal(personChange({ granted: ['focus'], off: ['calendar'] }, { off: [] }).changed, false, 'switching on what was not given changes nothing');
});

test('«Обновить сейчас» without Google does not ask for a calendar and does not complain', async () => {
  setFeatures(TASKS);
  const asked: string[] = [], said: string[] = [];
  const ok = await refreshNow({ synchronize: async () => true, live: { reconnect() {} }, feed: { refresh: async () => true }, notify: (text: string) => said.push(text),
    token: async () => 'x', request: (async (path: string) => { asked.push(path); return { ok: false }; }) as never, signal: () => {} });
  assert.deepEqual([ok, asked, said], [true, [], ['Обновлено']]);
});

test('only features.js knows which app it is: the other modules ask has()', () => {
  for (const file of readdirSync('web').filter((name) => name.endsWith('.js') && name !== 'features.js')) {
    const text = readFileSync(`web/${file}`, 'utf8');
    assert.ok(!/config\.app\.(features|signin|title)/.test(text), `${file} reads config.app itself`);
  }
});
