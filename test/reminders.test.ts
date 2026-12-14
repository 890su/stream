// Reminders (web/reminders.js, src/push/reminders.ts): when they ring, once, in the person's own clock, for the owner and the people. Made-up people.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { Reminders } from '../src/push/reminders.ts';
import { taskEvent, world, type Any, type User } from './shareworld.ts';
// @ts-expect-error Buildless client module.
import { isSilent, reminderOptions, reminderWords, ringTimes } from '../web/reminders.js';

const utc = (day: string, time: string) => Date.parse(`${day}T${time}:00Z`);
type World = Parameters<Parameters<typeof world>[0]>[0];
// The clock of the test beside the app's own (which looks at the real one).
function ringer(w: World, at: string) {
  const clock = { at: Date.parse(at) };
  const make = () => {
    const reminders = new Reminders({ store: w.share.pusher.store, users: () => [w.owner.id, ...w.access.list().filter((item) => item.state === 'active').map((item) => item.id)],
      space: (user) => (user === w.owner.id ? { store: w.store, live: w.live } : w.spaces.of(user)), task: (user, id) => w.share.hub.taskOf(user, id), tell: (notice) => w.share.pusher.tell(notice), now: () => clock.at });
    reminders.start();
    reminders.stop(); // only the ticks of the test
    return reminders;
  };
  w.share.reminders.stop();
  let current = make();
  return { to: async (time: string) => { clock.at = Date.parse(time); current.tick(); return w.told(); }, restart: () => { current = make(); } };
}
const create = async (user: User, task: Any) => { const id = randomUUID(); const { status, body } = await user.put(taskEvent(id, { op: 'create', status: 'todo', ...task })); assert.equal(status, 201, JSON.stringify(body)); return id; };

test('the times: before the start and the due, a day without a time from 09:00, a moment of its own; no date — silence', () => {
  const task = { start: { date: '2026-12-14', time: '14:00' }, due: '2026-12-16', reminders: [{ id: 'a', before_min: 60, of: 'start' }, { id: 'b', before_min: 1440, of: 'due' }, { id: 'c', at: '2026-12-13T20:00:00Z' }] };
  assert.deepEqual(ringTimes(task, utc).map((item: Any) => [item.id, new Date(item.at).toISOString().slice(0, 16)]), [['c', '2026-12-13T20:00'], ['a', '2026-12-14T13:00'], ['b', '2026-12-15T09:00']]);
  assert.deepEqual(ringTimes({ ...task, start: null }, utc).map((item: Any) => item.id), ['c', 'b']);
  assert.deepEqual([isSilent({ due: '2026-12-16' }, { id: 'a', before_min: 5, of: 'start' }), isSilent(task, task.reminders[0])], [true, false]);
  assert.deepEqual([reminderWords({ before_min: 0, of: 'start' }), reminderWords({ before_min: 60, of: 'due' }), reminderWords({ before_min: 30, of: 'due' })], ['В момент начала', 'За час до срока', 'За 30 мин до срока']);
  assert.deepEqual(reminderOptions({ start: task.start, reminders: [{ id: 'a', before_min: 60, of: 'start' }] }, utc).map((item: Any) => item.id), ['start|0', 'start|5', 'start|15', 'start|1440']);
  assert.deepEqual(reminderOptions({}), []);
});

test('rings once for the owner and for a person, in the quiet hours too; a restart does not ring again', () => world(async (w) => {
  const anna = await w.person('Анна');
  w.share.pusher.store.setQuiet(w.owner.id, { on: true, from: '00:00', to: '23:59', tz: 'Europe/Warsaw' });
  const bell = ringer(w, '2026-12-14T06:00:00Z');
  for (const user of [w.owner, anna]) await create(user, { title: 'Планёрка', start: { date: '2026-12-14', time: '09:00' }, reminders: [{ id: 'a', before_min: 15, of: 'start' }] });
  assert.deepEqual(await bell.to('2026-12-14T07:44:00Z'), []);
  assert.match((await bell.to('2026-12-14T07:45:30Z')).join(), /^Олег ← Планёрка/, 'Warsaw is an hour ahead of UTC');
  assert.deepEqual(await bell.to('2026-12-14T08:00:00Z'), []);
  assert.match((await bell.to('2026-12-14T08:45:10Z')).join(), /^Анна ← Планёрка/);
  bell.restart();
  assert.deepEqual(await bell.to('2026-12-14T08:46:00Z'), []);
}));

test('a moved task rings at its new time, a closed one does not; late by hours — once, late by a day — not at all', () => world(async (w) => {
  const bell = ringer(w, '2026-12-14T06:00:00Z');
  const moved = await create(w.owner, { title: 'Звонок', start: { date: '2026-12-14', time: '09:00' }, reminders: [{ id: 'a', before_min: 0, of: 'start' }] });
  const closed = await create(w.owner, { title: 'Счёт', due: '2026-12-14', reminders: [{ id: 'a', before_min: 0, of: 'due' }] });
  await create(w.owner, { title: 'Старое', start: { date: '2026-12-13', time: '09:00' }, reminders: [{ id: 'a', before_min: 0, of: 'start' }] });
  await w.owner.change(moved, { start: { date: '2026-12-14', time: '10:00' } });
  await w.owner.change(closed, { status: 'done' });
  assert.deepEqual(await bell.to('2026-12-14T09:30:00Z'), []);
  assert.match((await bell.to('2026-12-14T15:00:00Z')).join(), /Звонок/, 'the server was down for five hours');
  await w.owner.change(moved, { reminders: null });
  assert.deepEqual(await bell.to('2026-12-14T15:01:00Z'), []);
}));

test('a given task: each has reminders of their own, the keeper\'s move of the due moves the person\'s; taken back — silence; a closed access — silence', () => world(async (w) => {
  const anna = await w.person('Анна');
  const id = await w.give(w.owner, anna, 'Камера', { due: '2026-12-15', reminders: [{ id: 'mine', at: '2026-12-14T09:00:00Z' }] });
  assert.equal((await anna.shared()).tasks[0]!.reminders, undefined, 'the owner\'s reminders are not shown');
  const { status } = await anna.change(id, { reminders: [{ id: 'hers', before_min: 1440, of: 'due' }] });
  assert.equal(status, 201);
  assert.equal(w.store.triage.taskEvents(id).filter((event) => JSON.stringify(event).includes('hers')).length, 0, 'hers stay hers');
  await w.told();
  const bell = ringer(w, '2026-12-14T06:00:00Z');
  assert.match((await bell.to('2026-12-14T09:00:10Z')).sort().join('|'), /^Анна ← Камера.*\|Олег ← Камера/);
  await w.owner.change(id, { due: '2026-12-17' });
  await w.told();
  assert.deepEqual(await bell.to('2026-12-15T09:00:10Z'), []);
  assert.match((await bell.to('2026-12-16T09:00:10Z')).join(), /^Анна ← Камера/);
  await anna.change(id, { reminders: [{ id: 'again', at: '2026-12-18T09:00:00Z' }] });
  await w.owner.change(id, { share_set: [{ user: anna.id, state: 'revoked' }], roles: { executors: ['me'], controller: null } });
  await w.told();
  assert.deepEqual(await bell.to('2026-12-18T09:00:10Z'), []);
  await create(anna, { title: 'Своё', reminders: [{ id: 'x', at: '2026-12-19T09:00:00Z' }] });
  await w.owner.call(`/api/people/${anna.id}/state`, 'POST', { state: 'closed' });
  assert.deepEqual(await bell.to('2026-12-19T09:00:10Z'), []);
}));

test('the device tells its clock: the reminders move with it, the quiet hours stay; a made-up zone and a sixth reminder are refused', () => world(async (w) => {
  const anna = await w.person('Анна');
  assert.equal((await anna.call('/api/push', 'POST', { tz: 'Europe/Minsk' })).status, 200);
  assert.deepEqual(w.share.pusher.store.quiet(anna.id), { on: false, from: '22:00', to: '08:00', tz: 'Europe/Minsk' });
  assert.equal((await anna.call('/api/push', 'POST', { tz: 'Mars/Base' })).status, 400);
  const bell = ringer(w, '2026-12-14T05:00:00Z');
  await create(anna, { title: 'Выезд', start: { date: '2026-12-14', time: '09:00' }, reminders: [{ id: 'a', before_min: 0, of: 'start' }] });
  assert.match((await bell.to('2026-12-14T06:00:10Z')).join(), /Выезд/);
  const six = Array.from({ length: 6 }, (_, index) => ({ id: String(index), before_min: index, of: 'start' }));
  assert.equal((await anna.put(taskEvent(randomUUID(), { op: 'create', title: 'x', reminders: six }))).status, 400);
}));
