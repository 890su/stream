// Google Calendar both ways (docs/plans/2026-11-20-google-calendar-design.md stage 2; owner 2026-12-06): my tasks ⇄ the
// «Stream» calendar, and any event changed from the plan. Names and titles are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture, temporaryStore } from './helpers.ts';
import { fakeCalendar } from './fakegcal.ts';
import { specOf, remoteSpec, reconcile, wallTime, changeFromRemote, type Spec } from '../src/google/calendarsync.ts';
import { CalendarWriter, googleBody, eventProblem } from '../src/google/calendarwrite.ts';
import { StreamCalendar } from '../src/google/streamcalendar.ts';
import { LiveFeed } from '../src/server/live.ts';
import { foldTasks, type Task } from '../src/tasks/fold.ts';
import type { JournalEvent } from '../src/contracts/validate.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { eventBody, formOf } from '../web/eventsheet.js';

const TZ = 'Europe/Warsaw';
const mine = { author: 'me', responsible: 'me', executors: ['me'] };
const task = (fields: Record<string, unknown>) => ({ id: 't1', title: 'Роутер', status: 'todo', roles: mine, filed: false, updated_at: '2026-12-06T09:00:00Z', ...fields }) as unknown as Task;

test('a task as an event: «Когда» with a time is timed (its estimate long), without — all day; a due — all day; not mine — none', () => {
  assert.deepEqual(specOf(task({ start: { date: '2026-12-06', time: '14:00' }, estimate_min: 30 })), { title: 'Роутер', allDay: false, start: '2026-12-06T14:00', end: '2026-12-06T14:30', done: false, source: 'start' });
  assert.deepEqual(specOf(task({ start: { date: '2026-12-06', time: '23:30' } }))!.end, '2026-12-07T00:30');
  assert.deepEqual(specOf(task({ start: { date: '2026-12-06' } })), { title: 'Роутер', allDay: true, start: '2026-12-06', end: '2026-12-07', done: false, source: 'start' });
  assert.deepEqual(specOf(task({ due: '2026-12-31' }))!.source, 'due');
  assert.equal(specOf(task({ due: '2026-12-31', roles: { author: 'me', responsible: 'me', executors: ['tel:+48600100200'] } })), null);
  assert.equal(specOf(task({ due: '2026-12-31', status: 'cancelled' })), null);
  assert.equal(specOf(task({})), null);
  assert.equal(specOf(task({ due: '2026-12-31', status: 'done' }))!.done, true);
});

test('an event read back in the owner\'s wall time; a Google edit becomes a task change', () => {
  assert.equal(wallTime('2026-12-06T13:00:00Z', TZ), '2026-12-06T14:00');
  const there = remoteSpec({ summary: '✓ Роутер', start: { dateTime: '2026-12-06T15:00:00Z' }, end: { dateTime: '2026-12-06T16:00:00Z' } }, TZ)!;
  assert.deepEqual(there, { title: 'Роутер', allDay: false, start: '2026-12-06T16:00', end: '2026-12-06T17:00', done: true, source: 'start' });
  const agreed: Spec = { title: 'Роутер', allDay: false, start: '2026-12-06T14:00', end: '2026-12-06T14:30', done: false, source: 'start' };
  assert.deepEqual(changeFromRemote(there, agreed), { start: { date: '2026-12-06', time: '16:00' }, estimate_min: 60, status: 'done' });
  assert.deepEqual(changeFromRemote({ ...agreed, allDay: true, start: '2026-12-08', end: '2026-12-09', source: 'due' }, { ...agreed, allDay: true, start: '2026-12-07', end: '2026-12-08', source: 'due' }), { due: '2026-12-08' });
});

test('reconcile: new from today, changed here or there, the later wins, gone in Google, not wanted, a new event', () => {
  const agreed = (spec: Partial<Spec> = {}) => ({ event: 'e1', spec: { title: 'Роутер', allDay: true, start: '2026-12-06', end: '2026-12-07', done: false, source: 'start', ...spec } as Spec });
  const raw = (fields: Record<string, unknown> = {}) => ({ id: 'e1', summary: 'Роутер', start: { date: '2026-12-06' }, end: { date: '2026-12-07' }, updated: '2026-12-06T08:00:00Z', ...fields });
  const base = { timeZone: TZ, today: '2026-12-06', from: '2026-11-06' };
  const day = (date: string) => task({ start: { date } });
  assert.equal(reconcile({ ...base, tasks: [day('2026-12-05')], remote: [], basis: {} }).insert.length, 0, 'never synced and in the past: not written');
  assert.equal(reconcile({ ...base, tasks: [day('2026-12-06')], remote: [], basis: {} }).insert.length, 1);
  assert.deepEqual(Object.keys(reconcile({ ...base, tasks: [day('2026-12-06')], remote: [raw()], basis: { t1: agreed() } }).keep), ['t1'], 'nothing changed');
  assert.equal(reconcile({ ...base, tasks: [day('2026-12-08')], remote: [raw()], basis: { t1: agreed() } }).patch.length, 1, 'moved in Stream');
  assert.deepEqual(reconcile({ ...base, tasks: [day('2026-12-06')], remote: [raw({ start: { date: '2026-12-09' }, end: { date: '2026-12-10' } })], basis: { t1: agreed() } }).changes[0]!.change,
    { start: { date: '2026-12-09', time: null } }, 'moved in Google');
  const both = { ...base, tasks: [task({ start: { date: '2026-12-08' }, updated_at: '2026-12-06T09:00:00Z' })], basis: { t1: agreed() } };
  assert.equal(reconcile({ ...both, remote: [raw({ start: { date: '2026-12-09' }, end: { date: '2026-12-10' }, updated: '2026-12-06T10:00:00Z' })] }).changes.length, 1, 'Google later wins');
  assert.equal(reconcile({ ...both, remote: [raw({ start: { date: '2026-12-09' }, end: { date: '2026-12-10' }, updated: '2026-12-06T08:30:00Z' })] }).patch.length, 1, 'Stream later wins');
  assert.deepEqual(reconcile({ ...base, tasks: [day('2026-12-06')], remote: [raw({ status: 'cancelled' })], basis: { t1: agreed() } }).cleared[0]!.change, { start: null });
  assert.equal(reconcile({ ...base, tasks: [day('2026-12-06')], remote: [], basis: { t1: agreed({ start: '2026-10-01', end: '2026-10-02' }) } }).cleared.length, 0, 'older than read: kept');
  assert.equal(reconcile({ ...base, tasks: [task({})], remote: [raw()], basis: { t1: agreed() } }).remove.length, 1, 'the date taken off');
  const created = reconcile({ ...base, tasks: [], remote: [{ id: 'g1', summary: 'Стоматолог', start: { dateTime: '2026-12-07T09:00:00Z' }, end: { dateTime: '2026-12-07T10:00:00Z' } }], basis: {} }).create;
  assert.equal(created.length, 1);
  assert.equal(created[0]!.spec.start, '2026-12-07T10:00');
  assert.equal(reconcile({ ...base, tasks: [], remote: [{ id: 'g2', summary: 'x', recurringEventId: 'r', start: { date: '2026-12-07' } }], basis: {} }).create.length, 0, 'a series is not made into tasks');
});

test('the writer: all-day days, wall time with a zone, instants; the owner\'s event is checked', () => {
  assert.deepEqual(googleBody({ title: ' A ', allDay: true, start: '2026-12-06', end: '2026-12-07' }), { summary: 'A', start: { date: '2026-12-06', dateTime: null }, end: { date: '2026-12-07', dateTime: null } });
  assert.deepEqual(googleBody({ allDay: false, start: '2026-12-06T14:00', end: '2026-12-06T15:00', timeZone: TZ }).start, { dateTime: '2026-12-06T14:00:00', timeZone: TZ, date: null });
  assert.deepEqual(googleBody({ allDay: false, start: '2026-12-06T13:00:00.000Z', end: '2026-12-06T14:00:00.000Z' }).end, { dateTime: '2026-12-06T14:00:00.000Z', date: null });
  assert.equal(eventProblem({ title: '', allDay: true, start: '2026-12-06', end: '2026-12-07' }), 'Нужно название до 200 символов');
  assert.equal(eventProblem({ title: 'x', allDay: true, start: '2026-12-07', end: '2026-12-07' }), 'Конец должен быть позже начала');
  assert.equal(eventProblem({ title: 'x', allDay: false, start: '2026-12-07T10:00:00Z', end: '2026-12-07T11:00:00Z' }), null);
});

test('the event window: a timed event ends the same day (past midnight — the next), an all-day one keeps its days', () => {
  const timed = eventBody({ title: ' Встреча ', date: '2026-12-06', from: '23:00', to: '00:30', allDay: false });
  assert.equal(Date.parse(timed.end) - Date.parse(timed.start), 90 * 60_000);
  assert.deepEqual(eventBody({ title: 'Отпуск', date: '2026-12-20', allDay: true, length: 3 }), { title: 'Отпуск', allDay: true, start: '2026-12-20', end: '2026-12-23' });
  assert.equal(formOf({ title: 'Отпуск', allDay: true, start: '2026-12-20', end: '2026-12-23' }, '2026-12-06').length, 3);
  assert.deepEqual(formOf(null, '2026-12-06'), { title: '', date: '2026-12-06', from: '10:00', to: '11:00', allDay: false });
});

// One full round after another on a fake Google.
const change = (id: string, data: Record<string, unknown>, ts: string): JournalEvent => ({
  id: crypto.randomUUID(), schema_version: 1, source: 'app', author: 'me', ts, kind: 'task_change', payload: { ref: { type: 'task', id }, data: { task: data } },
});

test('«Stream» rounds: the calendar is made, my tasks written once, Google edits come back, a deletion clears the time', async () => {
  const storage = temporaryStore();
  const dir = mkdtempSync(join(tmpdir(), 'stream-gcal-'));
  try {
    const { store } = storage;
    const [a, b, c] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const fake = fakeCalendar();
    const accounts = { list: () => [{ email: 'anna@example.com' }], accessToken: async () => 'a1' };
    const writer = new CalendarWriter({ accounts, fetch: fake.fetch });
    const sync = new StreamCalendar({ store, live: new LiveFeed(), accounts, writer, dir, title: 'Stream', timeZone: TZ, now: () => new Date('2026-12-06T10:00:00Z'),
      calendars: () => fake.calendars.map((item) => ({ id: item.id, title: item.summary, account: 'anna@example.com' })) });
    store.appendEvent(change(a, { op: 'create', title: 'Роутер', status: 'todo', roles: mine, start: { date: '2026-12-06', time: '14:00' }, estimate_min: 30 }, '2026-12-06T09:00:00Z'));
    store.appendEvent(change(b, { op: 'create', title: 'Счёт', status: 'todo', roles: mine, due: '2026-12-08' }, '2026-12-06T09:00:01Z'));
    store.appendEvent(change(c, { op: 'create', title: 'Чужое', status: 'todo', roles: { author: 'me', responsible: 'tel:+48600100200', executors: ['tel:+48600100200'] }, due: '2026-12-08' }, '2026-12-06T09:00:02Z'));
    assert.equal(await sync.run(), true);
    const stream = fake.calendars.find((item) => item.summary === 'Stream')!;
    const events = () => [...fake.events.get(stream.id)!.values()];
    assert.equal(events().length, 2);
    const timed = events().find((item) => item.summary === 'Роутер')!;
    assert.deepEqual(timed.start, { dateTime: '2026-12-06T14:00:00', timeZone: TZ, date: null });
    assert.equal(timed.extendedProperties.private.stream_task, a);
    const writes = () => fake.calls.filter((call) => !call.startsWith('GET')).length;
    const before = writes();
    await sync.run();
    assert.equal(writes(), before, 'a second round writes nothing');

    fake.google.move(stream.id, timed.id, { dateTime: '2026-12-06T15:00:00Z' }, { dateTime: '2026-12-06T16:00:00Z' });
    await sync.run();
    const routerTask = () => foldTasks(store.triage.taskEvents()).find((item) => item.id === a) as unknown as Record<string, any>;
    assert.deepEqual(routerTask().start, { date: '2026-12-06', time: '16:00' });
    assert.equal(routerTask().estimate_min, 60);
    const after = writes();
    await sync.run();
    assert.equal(writes(), after, 'the change from Google is not sent back');

    store.appendEvent(change(a, { op: 'update', title: 'Роутер у клиента' }, '2026-12-06T10:00:00Z'));
    await sync.run();
    assert.equal(fake.events.get(stream.id)!.get(timed.id)!.summary, 'Роутер у клиента');

    const dueEvent = events().find((item) => item.summary === 'Счёт')!;
    fake.google.remove(stream.id, dueEvent.id);
    await sync.run();
    assert.equal((foldTasks(store.triage.taskEvents()).find((item) => item.id === b) as unknown as { due: unknown }).due, null);
    assert.ok(store.listEvents({ limit: 100 }).events.some((event) => event.kind === 'text' && /событие удалено — у задачи «Счёт» снято время/.test(event.payload.text ?? '')));

    const made = fake.google.add(stream.id, { summary: 'Стоматолог', start: { date: '2026-12-10' }, end: { date: '2026-12-11' } });
    await sync.run();
    const fromGoogle = foldTasks(store.triage.taskEvents()).find((item) => item.title === 'Стоматолог') as unknown as Record<string, any>;
    assert.equal(fromGoogle.due, '2026-12-10');
    assert.equal(fake.events.get(stream.id)!.get(made.id)!.extendedProperties.private.stream_task, fromGoogle.id);
    const settled = writes();
    await sync.run();
    assert.equal(writes(), settled, 'the new task is not written back as a second event');
  } finally { storage.cleanup(); rmSync(dir, { recursive: true, force: true }); }
});

test('the plan\'s event window: add to a calendar I may write to, change, delete; a read-only one is refused; each leaves a line in the feed', async () => {
  const fake = fakeCalendar();
  const f = await fixture({ google: { fetch: fake.fetch } });
  try {
    const url = new URL(((await (await f.request('/api/google/connect')).json()) as { url: string }).url);
    await fetch(`${f.base}/api/google/callback?code=c&state=${encodeURIComponent(url.searchParams.get('state')!)}`, { redirect: 'manual' });
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !((await (await f.request('/api/calendar')).json()) as { calendars: unknown[] }).calendars.length) await new Promise((resolve) => setTimeout(resolve, 20));
    const body = { calendar: 'anna@example.com', title: 'Встреча', allDay: false, start: '2026-12-07T09:00:00.000Z', end: '2026-12-07T10:00:00.000Z' };
    const post = (data: unknown) => f.request('/api/calendar/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    assert.equal((await post({ ...body, calendar: 'shared@group' })).status, 403);
    assert.equal((await post({ ...body, title: '' })).status, 400);
    const created = await post(body);
    assert.equal(created.status, 201);
    const { id } = await created.json() as { id: string };
    const path = `/api/calendar/events/${encodeURIComponent('anna@example.com')}/${id}`;
    assert.equal((await f.request(path, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, title: 'Встреча с клиентом' }) })).status, 200);
    assert.equal(fake.events.get('anna@example.com')!.get(id)!.summary, 'Встреча с клиентом');
    assert.equal((await f.request(`${path}?title=${encodeURIComponent('Встреча с клиентом')}`, { method: 'DELETE' })).status, 200);
    assert.equal(fake.events.get('anna@example.com')!.get(id)!.status, 'cancelled');
    const lines = f.store.listEvents({ limit: 100 }).events.filter((event) => event.source === 'google_calendar').map((event) => event.payload.text);
    for (const pattern of [/«Встреча» добавлено в «Анна»/, /«Встреча с клиентом» изменено/, /«Встреча с клиентом» удалено/]) assert.ok(lines.some((line) => pattern.test(line ?? '')), String(pattern));
  } finally { await f.stop(); }
});

test('a due with a time is a timed event; moved in Google, it moves the due (owner 2026-12-31: the time was lost)', () => {
  const due = new Date(Date.UTC(2026, 11, 31, 14, 30)).toISOString(); // 15:30 in Warsaw
  const spec = specOf(task({ due }), 'Europe/Warsaw')!;
  assert.deepEqual([spec.allDay, spec.start, spec.end, spec.source], [false, '2026-12-31T15:30', '2026-12-31T16:30', 'due']);
  const change = changeFromRemote({ ...spec, start: '2026-12-31T17:00', end: '2026-12-31T18:00' }, spec, 'Europe/Warsaw');
  assert.deepEqual(change, { due: new Date(Date.UTC(2026, 11, 31, 16, 0)).toISOString() });
});

test('while Google Tasks has the untimed tasks, only a task with a time is an event (owner 2026-12-31)', () => {
  assert.equal(specOf(task({ due: '2026-12-31' }), TZ, false), null);
  assert.equal(specOf(task({ start: { date: '2026-12-31', time: null } }), TZ, false), null);
  assert.equal(specOf(task({ start: { date: '2026-12-31', time: '10:00' } }), TZ, false)!.allDay, false);
  assert.equal(specOf(task({ due: '2026-12-31T09:00:00.000Z' }), TZ, false)!.allDay, false);
});
