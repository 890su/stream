// The task card's talk (CONCEPT.md §5): one person's whole chat or the comments (2026-12-06: no shared thread), the
// recipient's line and the long-press list. Names, chats and texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { recipientOptions, recipientHint, partyChat, channelIcon } from '../web/tasktalk.js';

const tg = (id: string, chat: string, ts: string, author = `contact:tg:by:${chat}`) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author, kind: 'text',
  payload: { text: id, data: { telegram: { account: 'by', chat_id: chat, chat_type: 'private', chat_title: chat === '501' ? 'Анна' : 'Борис', from_name: 'x', message_id: 1, sent_at: '' } } } } });
const anna = [tg('a1', '501', '09:00'), tg('a2', '501', '09:01'), tg('a3', '501', '09:02'), tg('a4', '501', '09:03'), tg('a5', '501', '09:04')];
const boris = [tg('b1', '502', '09:10'), tg('b2', '502', '09:11')];
const conversations = [{ key: 'tg:501', title: 'Анна', views: anna }, { key: 'tg:502', title: 'Борис', views: boris }];

test('the long-press list: each person with each of their chats, the comment last', () => {
  const options = recipientOptions(['tg:501', 'tg:502'], conversations, (party: string) => ({ 'tg:501': 'Анна', 'tg:502': 'Борис' }[party] ?? party));
  assert.deepEqual(options.map((item: any) => item.label), ['Анна · Telegram BY', 'Борис · Telegram BY', 'Комментарий к задаче']);
  assert.equal(options[0].party, 'tg:501');
  assert.equal(options[0].chat.chat_id, '501');
  assert.equal(options.at(-1).party, null);
});

test('the input names the recipient, or says the comment', () => {
  assert.equal(recipientHint('tg:501', conversations[0], 'Анна'), '→ Анна · TG BY');
  assert.equal(recipientHint(null, null, ''), 'Комментарий к задаче');
  assert.equal(recipientHint('tel:+48600000001', { key: 'tel:+48600000001', views: [] }, 'Петр'), '→ Петр (нет чата: заметка в задаче)');
});

// --- A chat per person ---
const NUM = '+48600100200';
const wa = (id: string, ts: string, author = `contact:whatsapp:${NUM}`) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author, kind: 'text',
  payload: { text: id, data: { whatsapp: { account: 'pl', chat: 'Пётр', phone: NUM, jid: 'x@s.whatsapp.net' } } } } });
const viber = (id: string, ts: string) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author: `contact:viber:${NUM}`, kind: 'text',
  payload: { text: id, data: { viber: { chat: 'Пётр', phone: NUM } } } } });
const petr = { key: `tel:${NUM}`, title: 'Пётр', views: [wa('w1', '08:00'), viber('v1', '08:30')] };
const all = [conversations[0], conversations[1], petr];

test('partyChat: the chat the person last wrote from by the task, else their latest chat; an override wins; groups never', () => {
  assert.equal(partyChat('tg:501', [], all).key, 'by|501');
  assert.equal(partyChat(`tel:${NUM}`, [], all).account, 'viber', 'no task message: the latest chat');
  assert.equal(partyChat(`tel:${NUM}`, [wa('w2', '09:00')], all).account, 'whatsapp_pl', 'last wrote by WA → WA although Viber is newer in the chat');
  assert.equal(partyChat(`tel:${NUM}`, [wa('w2', '09:00')], all, `viber|${NUM}`).account, 'viber', 'the long-press override');
  assert.equal(partyChat(`tel:${NUM}`, [wa('w2', '09:00')], all, 'by|999').account, 'whatsapp_pl', 'an override that is not the person’s chat is ignored');
  assert.equal(partyChat('tel:+48600999999', [], all), null);
  const group = { key: 'tg:-900', group: true, views: [{ ...tg('g1', '-900', '09:00'), event: { ...tg('g1', '-900', '09:00').event, payload: { text: 'g', data: { telegram: { account: 'by', chat_id: '-900', chat_type: 'group', chat_title: 'Группа', from_name: 'x', message_id: 1, sent_at: '' } } } } }] };
  assert.equal(partyChat('group:tg:-900', [], [group]), null);
});

test('channelIcon: the short mark of a channel', () => {
  assert.deepEqual(['by', 'pl', 'whatsapp_pl', 'viber', 'sms'].map(channelIcon), ['TG BY', 'TG PL', 'WA', 'Viber', 'SMS']);
});

test('the input hint for two or more people', () => {
  assert.equal(recipientHint(['Анна', 'Пётр']), 'Сообщение для 2: Анна, Пётр');
  assert.equal(recipientHint(['Анна', 'Пётр', 'Борис']), 'Сообщение для 3: Анна, Пётр, Борис');
  assert.equal(recipientHint(['Анна'], null, ''), '→ Анна');
  assert.equal(recipientHint([]), 'Комментарий к задаче');
});

// --- The card's talk state (2026-12-06): one person's whole chat or the comments ---
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { talkNext, talkResolve, cardChat } from '../web/tasktalk.js';

const chatState = (party: string | null) => ({ scope: 'chat', chosen: party ? [party] : [], party, channels: {} });

test('talkNext: a tap or a swipe opens that person’s whole chat; «Комментарии» — nobody', () => {
  let state: any = chatState('tg:501');
  state = talkNext(state, { type: 'tap', party: 'tg:502' });
  assert.deepEqual([state.scope, state.party, state.chosen], ['chat', 'tg:502', ['tg:502']]);
  assert.equal(talkNext(state, { type: 'tap', party: 'tel:+48600999999' }).party, 'tel:+48600999999', 'a person without a chat shows their calls');
  assert.deepEqual([talkNext(state, { type: 'swipe', party: 'tg:501' }).party], ['tg:501']);
  const comments = talkNext(state, { type: 'comments' });
  assert.deepEqual([comments.party, comments.chosen], [null, []]);
});

test('talkNext: the chosen tile tapped again is off — the chat stays, nobody chosen; a tap chooses again', () => {
  const off = talkNext(chatState('tg:501'), { type: 'off' });
  assert.deepEqual([off.party, off.chosen, off.off], ['tg:501', [], true]);
  const kept = talkResolve(off, { parties: ['tg:501', 'tg:502'], reachable: () => true });
  assert.deepEqual([kept.party, kept.chosen, kept.off], ['tg:501', [], true]);
  const again = talkNext(off, { type: 'tap', party: 'tg:501' });
  assert.deepEqual([again.chosen, again.off], [['tg:501'], false]);
});

test('talkNext: «Ответить» (and the long-press list) leaves only that person, with that channel; the comment — nobody', () => {
  const one = talkNext(chatState('tg:501'), { type: 'only', party: `tel:${NUM}`, channel: `viber|${NUM}` });
  assert.deepEqual(one.chosen, [`tel:${NUM}`]);
  assert.deepEqual(one.channels, { [`tel:${NUM}`]: `viber|${NUM}` });
  const comment = talkNext(chatState('tg:501'), { type: 'only', party: null });
  assert.deepEqual([comment.chosen, comment.party], [[], null]);
});

test('talkNext: an old «по задаче» state or scope action stays a chat', () => {
  const old = talkNext({ scope: 'task', chosen: ['tg:501', 'tg:502'], party: 'tg:502', channels: {} }, { type: 'scope', scope: 'task' });
  assert.equal(old.scope, 'chat');
  const state = talkNext(chatState('tg:501'), { type: 'channel', party: `tel:${NUM}`, key: `whatsapp_pl|${NUM}` });
  assert.deepEqual(state.channels, { [`tel:${NUM}`]: `whatsapp_pl|${NUM}` });
  assert.equal(state.party, 'tg:501');
});

test('talkResolve: at opening the last writer’s chat; nobody to open — the comments; a stored «по задаче» opens as the chat', () => {
  const reachable = (party: string) => party !== 'tel:+48600999999';
  const first = talkResolve({ order: [], swiped: false }, { parties: ['tg:501', 'tg:502'], reachable, fallback: ['tg:502', 'tg:501'] });
  assert.deepEqual([first.scope, first.chosen, first.party], ['chat', ['tg:502'], 'tg:502']);
  const caller = talkResolve(null, { parties: ['tel:+48600999999'], reachable, fallback: ['tel:+48600999999'] });
  assert.equal(caller.party, 'tel:+48600999999', 'only a caller: their calls show');
  assert.equal(talkResolve(null, { parties: [], reachable, fallback: [] }).party, null, 'nobody: the comments');
  const gone = talkResolve(chatState('tg:503'), { parties: ['tg:501'], reachable, fallback: 'tg:501' });
  assert.equal(gone.party, 'tg:501', 'a person who left the task gives way');
  assert.equal(talkResolve(chatState(null), { parties: ['tg:501'], reachable, fallback: 'tg:501' }).party, null, 'the comments stay');
  const stored = talkResolve({ scope: 'task', chosen: ['tg:501', 'tg:502'], party: 'tg:502', channels: {} }, { parties: ['tg:501', 'tg:502'], reachable, fallback: 'tg:501' });
  assert.deepEqual([stored.scope, stored.party, stored.chosen], ['chat', 'tg:502', ['tg:502']]);
});

test('cardChat: a person’s chat with the override; a group answers in the group; muted, name-only and internal — none', () => {
  const group = { key: 'tg:-900', group: true, reply: { key: 'by|-900', account: 'by', chat_id: '-900', title: 'Группа', group: true }, views: [] };
  const ctx = { taskViews: [], conversations: [...all, group], muted: ['tg:502'], channels: { [`tel:${NUM}`]: `whatsapp_pl|${NUM}` } };
  assert.equal(cardChat('tg:501', ctx).key, 'by|501');
  assert.equal(cardChat(`tel:${NUM}`, ctx).account, 'whatsapp_pl');
  assert.equal(cardChat('group:tg:-900', ctx).key, 'by|-900');
  assert.equal(cardChat('tg:502', ctx), null);
  assert.equal(cardChat('name:Пётр', ctx), null);
  assert.equal(cardChat('me', ctx), null);
});

test('recipientHint: the chosen channel names the hint', () => {
  assert.equal(recipientHint(`tel:${NUM}`, petr, 'Пётр', { account: 'whatsapp_pl' }), '→ Пётр · WA PL');
});

// --- Task 11 fixes: the opening choice skips call-only people; comments live in the shared thread ---
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { openingParties } from '../web/tasktalk.js';

test('at opening the last writer with a reply chat is chosen: a later caller counts (answered by SMS), a hidden caller does not', () => {
  const smsNum = '+48600100200';
  const callNum = '+48600333444';
  const sms = { id: 's1', deleted: false, event: { id: 's1', ts: '2026-11-25T09:00:00Z', author: 'x', source: 'android_phone', kind: 'sms',
    payload: { text: 'Буду в 10', data: { sms: { direction: 'in', number: smsNum, sent_at: '2026-11-25T09:00:00Z' } } } } };
  const call = (id: string, number: string, name?: string) => ({ id, deleted: false, event: { id, ts: '2026-11-25T10:00:00Z', author: 'x', source: 'android_phone', kind: 'call',
    payload: { data: { call: { direction: 'in', number, ...(name ? { name } : {}) } } } } });
  const ring = call('c1', callNum);
  const conversations = [{ key: `tel:${smsNum}`, title: 'Анна', views: [sms] }, { key: `tel:${callNum}`, title: 'Борис', views: [ring] }];
  const parties = [`tel:${callNum}`, `tel:${smsNum}`];
  const reachable = (party: string) => Boolean(cardChat(party, { taskViews: [sms, ring], conversations }));
  const state = talkResolve(null, { parties, reachable, fallback: openingParties([sms, ring], parties, { reachable, recent: parties }) });
  assert.deepEqual(state.chosen, [`tel:${callNum}`], 'a call and an SMS are one channel (2026-11-30): the later caller');
  assert.equal(state.scope, 'chat');
  const hidden = call('c2', '', 'Скрытый');
  const quiet = [{ key: 'name:Скрытый', title: 'Скрытый', views: [hidden] }];
  const unreachable = (party: string) => Boolean(cardChat(party, { taskViews: [hidden], conversations: quiet }));
  const nobody = talkResolve(null, { parties: ['name:Скрытый'], reachable: unreachable, fallback: openingParties([hidden], ['name:Скрытый'], { reachable: unreachable, recent: ['name:Скрытый'] }) });
  assert.equal(nobody.party, 'name:Скрытый', 'nobody reachable: the caller’s calls show');
});

// --- The owner's own recipient ---
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { partyOfChat, NO_CHAT } from '../web/tasktalk.js';

test('partyOfChat: the task participant a chosen recipient belongs to; someone else — null', () => {
  const group = { key: 'tg:-900', group: true, reply: { key: 'by|-900', account: 'by', chat_id: '-900', title: 'Группа', group: true }, views: [] };
  const parties = ['tg:501', `tel:${NUM}`, 'group:tg:-900'];
  assert.equal(partyOfChat({ key: 'by|501' }, parties, [...all, group]), 'tg:501');
  assert.equal(partyOfChat({ key: `viber|${NUM}` }, parties, [...all, group]), `tel:${NUM}`, 'any chat of the person');
  assert.equal(partyOfChat({ key: 'by|-900' }, parties, [...all, group]), 'group:tg:-900');
  assert.equal(partyOfChat({ key: 'by|502' }, parties, [...all, group]), null, 'not among the task’s people');
  assert.equal(partyOfChat(null, parties, all), null);
});

