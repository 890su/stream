// A chat and its tasks by contact (owner, 2026-12-06): which tasks a chat shows, and the changes that link and unlink it.
// Names, chats and texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatTasks, hasParty, linkPartyChange, unlinkPartyChange, restoreChange, chatMessageIds, leaveChange } from '../web/chatlinks.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { undoOf } from '../web/taskactions.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { linkMenuItems, notesToLink, noteLinkChange } from '../web/tasklinkmenu.js';

const view = (id: string, author = 'contact:tg:by:501') => ({ id, deleted: false, text: id, tags: [], event: { id, ts: '2026-12-06T09:00:00Z', author, kind: 'text', payload: { text: id } } });
const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id, status: 'todo', messages: [], roles: {}, updatedAt: '2026-12-06T09:00:00Z', ...extra });

test('a chat’s tasks: those of its messages first, then those with its contact in a role; closed, filed and the AI’s unconfirmed are not', () => {
  const byMessage = task('byMessage', { messages: ['m1'] });
  const roled = task('roled', { roles: { executors: ['tg:501'] }, updatedAt: '2026-12-06T10:00:00Z' });
  const older = task('older', { roles: { members: ['tg:501'] }, updatedAt: '2026-12-05T10:00:00Z' });
  const closed = task('closed', { status: 'done', roles: { members: ['tg:501'] } });
  const filed = task('filed', { filed: true, roles: { members: ['tg:501'] } });
  const offered = task('offered', { unconfirmed: true, roles: { members: ['tg:501'] } });
  const other = task('other', { roles: { members: ['tg:502'] } });
  const conversation = { key: 'tg:501', title: 'Анна', views: [view('m1')], tasks: [byMessage] };
  const all = [byMessage, roled, older, closed, filed, offered, other];
  assert.deepEqual(chatTasks(conversation, all).map((item: any) => item.id), ['byMessage', 'roled', 'older']);
  assert.deepEqual(chatTasks({ ...conversation, tasks: [] }, [{ ...byMessage, roles: { members: ['tg:501'] } }]).map((item: any) => item.id), ['byMessage'], 'once, though both');
  assert.deepEqual(chatTasks({ key: 'me', title: 'Я', views: [], tasks: [] }, all), [], 'my notes have no contact');
});

test('linking a chat puts its contact into the task as «Участник» once', () => {
  assert.deepEqual(linkPartyChange(task('t', { roles: { members: ['tg:7'] } }), 'tg:501'), { op: 'update', roles: { members: ['tg:7', 'tg:501'] } });
  assert.equal(linkPartyChange(task('t', { roles: { author: 'tg:501' } }), 'tg:501'), null, 'already in a role');
  assert.equal(linkPartyChange(task('t'), null), null, 'a chat without a contact');
  assert.equal(hasParty(task('t', { roles: { counterparty: 'tg:501' } }), 'tg:501'), true);
});

test('unlinking takes the contact out of every role and the chat’s messages out of the task; «Вернуть» restores both', () => {
  const conversation = { key: 'tg:501', title: 'Анна', views: [view('m1'), view('m2'), { ...view('m3'), deleted: true }], tasks: [] };
  const linked = task('t', { messages: ['m1', 'm3', 'x9'], roles: { executors: ['tg:501', 'tg:7'], members: ['tg:501'], author: 'me' } });
  assert.deepEqual(chatMessageIds(conversation, linked), ['m1']);
  const change = unlinkPartyChange(linked, conversation);
  assert.deepEqual(change, { op: 'update', roles: { executors: ['tg:7'], members: [] }, remove: ['m1'] });
  assert.deepEqual(restoreChange(linked, change), { op: 'update', roles: { executors: ['tg:501', 'tg:7'], members: ['tg:501'] }, add: ['m1'] });
  assert.equal(unlinkPartyChange(task('t'), conversation), null, 'nothing to take out');
  assert.deepEqual(unlinkPartyChange(task('t', { messages: ['m2'] }), { ...conversation, key: 'wa:x', title: '' }), { op: 'update', remove: ['m2'] }, 'a chat without a contact: its messages only');
});

test('«Связать»: a contact or chat, a note, a new note, the project; a closed task takes notes only; no task ↔ task', () => {
  const run = () => {};
  const handlers = { contact: run, note: run, newNote: run, project: run };
  assert.deepEqual(linkMenuItems(task('t'), handlers).map((item: any) => item.id), ['contact', 'note', 'new-note', 'project']);
  assert.deepEqual(linkMenuItems(task('t', { status: 'done' }), handlers).map((item: any) => item.id), ['note', 'new-note']);
  assert.deepEqual(linkMenuItems(task('t'), { note: run }).map((item: any) => item.id), ['note'], 'a handler left out leaves its row out');
  assert.ok(linkMenuItems(task('t'), handlers).every((item: any) => !/задач/i.test(item.label)));
});

test('notes to link: my live notes the task does not hold, newest first, by a search', () => {
  const note = (id: string, text: string, ts: string, extra: Record<string, unknown> = {}) => ({ id, text, tags: [], deleted: false, archived: false,
    event: { id, ts, author: 'me', source: 'app', kind: 'text', payload: { text } }, ...extra });
  const views = [note('n1', 'Купить кабель', '2026-12-01T09:00:00Z'), note('n2', 'Пароль от роутера — спросить', '2026-12-03T09:00:00Z'),
    note('n3', 'Кабель взят', '2026-12-02T09:00:00Z'), note('n4', 'Старое', '2026-12-04T09:00:00Z', { deleted: true })];
  const held = task('t', { messages: ['n3'] });
  assert.deepEqual(notesToLink(views, held).map((item: any) => item.id), ['n2', 'n1']);
  assert.deepEqual(notesToLink(views, held, 'кабель').map((item: any) => item.id), ['n1']);
  assert.deepEqual(noteLinkChange({ id: 'n1' }), { op: 'update', add: ['n1'], keep: ['n1'] });
});

test('a person out of the task: out of every role, their chat\'s messages out too, «Вернуть» puts both back', () => {
  const chat = { key: 'tel:+48500111222', views: [view('m1', 'contact:tel:+48500111222'), view('m2', 'contact:tel:+48500111222')] };
  const t = task('t', { messages: ['m1', 'm2', 'n1'], muted: ['tel:+48500111222'], roles: { members: ['tel:+48500111222', 'tg:7'] } });
  const change = leaveChange(t, 'tel:+48500111222', chat);
  assert.deepEqual(change.roles.members, ['tg:7']);
  assert.deepEqual(change.remove, ['m1', 'm2'], 'only that chat\'s messages');
  assert.deepEqual(change.muted, []);
  const back = undoOf(t, change);
  assert.deepEqual(back.add, ['m1', 'm2']);
  assert.deepEqual(back.roles.members, ['tel:+48500111222', 'tg:7']);
  assert.equal(leaveChange(task('u', { roles: { members: ['tg:7'] } }), 'tg:7', null).remove, undefined, 'no chat — the roles only');
});
