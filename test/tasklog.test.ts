// The task's log in words (owner, 2026-12-06) and the result line. Names, chats and texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskLog, resultOf } from '../web/tasklog.js';

const names: Record<string, string> = { me: 'Я', 'tg:501': 'Анна', 'tg:502': 'Борис' };
const nameOf = (party: string) => names[party] ?? party;
const sms = { id: 'm1', deleted: false, text: 'Добрый день, когда можно приехать посмотреть роутер?', tags: [],
  event: { id: 'm1', ts: '2026-12-06T09:00:00Z', author: 'contact:tg:by:501', kind: 'text', payload: { text: 'x', data: { telegram: { account: 'by', chat_id: '501', chat_type: 'private', chat_title: 'Анна', from_name: 'Анна', message_id: 1, sent_at: '' } } } } };
const note = { id: 'n1', deleted: false, text: 'Пароль от Wi-Fi на коробке', tags: [], event: { id: 'n1', ts: '2026-12-06T09:30:00Z', author: 'me', source: 'app', kind: 'text', payload: { text: 'x' } } };
const views: Record<string, unknown> = { m1: sms, n1: note };
const viewOf = (id: string) => views[id] ?? null;
const at = (minute: number) => `2026-12-06T10:${String(minute).padStart(2, '0')}:00Z`;

test('the log says where the task came from, who changed roles, the time in work and what was added', () => {
  const task = { id: 't', history: [
    { ts: at(0), author: 'me', change: { op: 'create', title: 'Роутер', status: 'todo', note: 'Wi-Fi', roles: { author: 'me', responsible: 'me', executors: ['me'] }, add: ['m1'] } },
    { ts: at(1), author: 'me', change: { op: 'update', order: 3 } },
    { ts: at(2), author: 'me', change: { op: 'update', roles: { executors: ['me', 'tg:502'] } } },
    { ts: at(3), author: 'me', change: { op: 'update', roles: { members: ['tg:501'] } } },
    { ts: at(5), author: 'me', change: { op: 'update', status: 'doing' } },
    { ts: at(35), author: 'me', change: { op: 'update', status: 'todo', resume_note: 'в работе' } },
    { ts: at(40), author: 'me', change: { op: 'update', add: ['n1'] } },
    { ts: at(41), author: 'ai', change: { op: 'update', add: ['m9', 'm8'], processor: 'triage-ai-v21' } },
    { ts: at(45), author: 'me', change: { op: 'update', roles: { executors: ['me'] }, due: '2026-12-08' } },
    { ts: at(50), author: 'me', change: { op: 'update', status: 'done', report: { note: 'Роутер настроен', duration_min: 30 } } },
  ] };
  const log = taskLog(task, { nameOf, viewOf });
  assert.deepEqual(log.map((entry: any) => `${entry.who}: ${entry.text}`), [
    'вы: создана из сообщения «Добрый день, когда можно приехать посмотреть роутер?» (Анна · TG BY) · с описанием · Я — постановщик, ответственный, исполнитель',
    'вы: Исполнитель: + Борис',
    'вы: Участник: + Анна',
    'вы: ⚡ в работе',
    'вы: ⏸ пауза · в работе 30 мин',
    'вы: + заметка «Пароль от Wi-Fi на коробке»',
    'ИИ: +2 сообщ.',
    'вы: Исполнитель: − Борис · срок: 2026-12-08',
    'вы: готово · результат: Роутер настроен',
  ]);
  assert.equal(log[0].messageId, 'm1', 'the source message opens from the log');
  assert.equal(log.length, 9, 'a drag of the manual order is not in the log');
});

test('the result: the report’s result, else its one-line note; none — null', () => {
  assert.equal(resultOf({ report: { result: 'Клиент отказался', note: 'x' } }), 'Клиент отказался');
  assert.equal(resultOf({ report: { note: ' Роутер настроен ' } }), 'Роутер настроен');
  assert.equal(resultOf({ report: { duration_min: 30 } }), null);
  assert.equal(resultOf({}), null);
});
