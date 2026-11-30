// The task card «По задаче» (CONCEPT.md §5, 2026-11-24): the task's messages from every conversation with folded
// context, the recipient's line and the long-press list. Names, chats and texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { taskThread, recipientOptions, recipientHint, partyChat, channelIcon, threadLabel, broadcastGroups } from '../web/tasktalk.js';

const tg = (id: string, chat: string, ts: string, author = `contact:tg:by:${chat}`) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author, kind: 'text',
  payload: { text: id, data: { telegram: { account: 'by', chat_id: chat, chat_type: 'private', chat_title: chat === '501' ? 'Анна' : 'Борис', from_name: 'x', message_id: 1, sent_at: '' } } } } });
const anna = [tg('a1', '501', '09:00'), tg('a2', '501', '09:01'), tg('a3', '501', '09:02'), tg('a4', '501', '09:03'), tg('a5', '501', '09:04')];
const boris = [tg('b1', '502', '09:10'), tg('b2', '502', '09:11')];
const conversations = [{ key: 'tg:501', title: 'Анна', views: anna }, { key: 'tg:502', title: 'Борис', views: boris }];

test('«По задаче»: the task messages of all conversations by time, each with its folded context', () => {
  const note = { id: 'n1', deleted: false, event: { id: 'n1', ts: '2026-11-24T09:05:00Z', author: 'me', kind: 'text', payload: { text: 'моя заметка' } } };
  const items = taskThread([anna[1], anna[4], boris[1], note], conversations);
  assert.deepEqual(items.map((item: any) => item.view.id), ['a2', 'a5', 'b2'], 'a comment of the task is not part of the thread');
  assert.deepEqual(items[0].before.map((view: any) => view.id), ['a1']);
  assert.deepEqual(items[0].after.map((view: any) => view.id), ['a3']);
  assert.deepEqual(items[1].before.map((view: any) => view.id), ['a4'], 'a context message is shown once');
  assert.deepEqual(items[2].before.map((view: any) => view.id), ['b1']);
  assert.deepEqual(items[2].after, []);
});

test('context stops at another message of the task and skips deleted ones', () => {
  const gone = { ...anna[1], deleted: true };
  const items = taskThread([anna[0], anna[2]], [{ key: 'tg:501', views: [anna[0], gone, anna[2], anna[3]] }]);
  assert.deepEqual(items[0].after, [], 'between two task messages there is no context left after the deleted one');
  assert.deepEqual(items[1].after.map((view: any) => view.id), ['a4']);
});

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

// --- Task 9: a chat per person, targets, labels, broadcasts ---
const NUM = '+48600100200';
const wa = (id: string, ts: string, author = `contact:whatsapp:${NUM}`) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author, kind: 'text',
  payload: { text: id, data: { whatsapp: { account: 'pl', chat: 'Пётр', phone: NUM, jid: 'x@s.whatsapp.net' } } } } });
const viber = (id: string, ts: string) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author: `contact:viber:${NUM}`, kind: 'text',
  payload: { text: id, data: { viber: { chat: 'Пётр', phone: NUM } } } } });
const reply = (id: string, ts: string, connector: string, chat_id: string, chat_title: string, broadcast?: string, delivery: any = null) => ({ id, deleted: false, delivery,
  event: { id, ts: `2026-11-24T${ts}:00Z`, author: 'me', kind: 'text', payload: { text: id, data: { outbound: { connector, chat_id, chat_title, ...(broadcast ? { broadcast } : {}) } } } } });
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

test('threadLabel: «Анна → я · канал» for theirs, «я → Анна, Пётр» for mine', () => {
  const name = (party: string) => ({ 'tg:501': 'Анна' }[party] ?? party);
  assert.equal(threadLabel(anna[0], name), 'Анна → я · TG BY');
  assert.equal(threadLabel(wa('w3', '09:00'), name), `tel:${NUM} → я · WA`);
  assert.equal(threadLabel(reply('r1', '10:00', 'telegram_by', '501', 'Анна'), name), 'я → Анна · TG BY', 'one recipient: the chat title and its channel');
  assert.equal(threadLabel(reply('r2', '10:00', 'telegram_by', '501', 'Анна'), name, ['Анна', 'Пётр']), 'я → Анна, Пётр', 'a broadcast: the marks under it name the channels');
});

test('broadcastGroups: the replies of one sending are one entry with recipients and a delivery per chat', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const done = { status: 'done', error: null, action: 'x', connector: 'telegram_by' };
  const r1 = reply('r1', '10:00', 'telegram_by', '501', 'Анна', id, done);
  const r2 = reply('r2', '10:00', `whatsapp_pl`, NUM, 'Пётр', id, { status: 'failed', error: 'e', action: 'y', connector: 'whatsapp_pl' });
  const r3 = reply('r3', '10:00', 'telegram_by', '502', 'Борис', id);
  const lone = reply('r4', '10:05', 'telegram_by', '501', 'Анна');
  const before = { view: anna[0], before: [], after: [] };
  const merged = broadcastGroups([before, { view: r1, before: [], after: [] }, { view: r2, before: [], after: [] }, { view: lone, before: [], after: [] }, { view: r3, before: [], after: [] }]);
  assert.deepEqual(merged.map((item: any) => item.view.id), ['a1', 'r1', 'r4'], 'one entry at the place of the first reply');
  assert.deepEqual(merged[1].recipients, ['Анна', 'Пётр', 'Борис']);
  assert.deepEqual(merged[1].deliveries.map((item: any) => [item.title, item.delivery?.status ?? null]), [['Анна', 'done'], ['Пётр', 'failed'], ['Борис', null]]);
  assert.equal(merged[2].recipients, undefined, 'a single reply is left as it is');
});

test('the input hint for two or more people', () => {
  assert.equal(recipientHint(['Анна', 'Пётр']), 'Сообщение для 2: Анна, Пётр');
  assert.equal(recipientHint(['Анна', 'Пётр', 'Борис']), 'Сообщение для 3: Анна, Пётр, Борис');
  assert.equal(recipientHint(['Анна'], null, ''), '→ Анна');
  assert.equal(recipientHint([]), 'Комментарий к задаче');
});

// --- Task 11: the card's talk state — 💬 «по задаче» (several chosen) or «чат» (one person) ---
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { talkNext, talkResolve, cardChat } from '../web/tasktalk.js';

const taskState = (chosen: string[], party: string | null = chosen.at(-1) ?? null) => ({ scope: 'task', chosen, party, channels: {} });

test('talkNext, «по задаче»: a tap toggles the person, the chosen stay in tap order; none — the comment', () => {
  let state: any = taskState(['tg:501']);
  state = talkNext(state, { type: 'tap', party: 'tg:502', reachable: true });
  assert.deepEqual(state.chosen, ['tg:501', 'tg:502']);
  assert.equal(state.party, 'tg:502');
  state = talkNext(state, { type: 'tap', party: 'tg:501', reachable: true });
  assert.deepEqual(state.chosen, ['tg:502']);
  state = talkNext(state, { type: 'tap', party: 'tg:502', reachable: true });
  assert.deepEqual(state.chosen, [], 'nobody chosen: the message is a comment of the task');
  assert.equal(state.party, 'tg:502', 'the last chosen person is kept for the chat');
  assert.equal(state.notice, null);
});

test('talkNext, «по задаче»: a person without a chat is not chosen and gets the notice', () => {
  const state = talkNext(taskState(['tg:501']), { type: 'tap', party: 'tel:+48600999999', reachable: false });
  assert.deepEqual(state.chosen, ['tg:501']);
  assert.equal(state.notice, 'нет чата для ответа');
});

test('talkNext, «чат»: exactly one person; a tap on another switches, on the same one keeps it', () => {
  let state: any = { scope: 'chat', chosen: ['tg:501'], party: 'tg:501', channels: {} };
  state = talkNext(state, { type: 'tap', party: 'tg:502', reachable: true });
  assert.equal(state.party, 'tg:502');
  assert.deepEqual(state.chosen, ['tg:502']);
  state = talkNext(state, { type: 'tap', party: 'tg:502', reachable: true });
  assert.equal(state.party, 'tg:502');
  assert.equal(talkNext(state, { type: 'tap', party: 'tel:+48600999999', reachable: false }).party, 'tel:+48600999999', 'in the chat a person without a chat shows their calls');
});

test('talkNext: «Ответить» (and the long-press list) leaves only that person, with that channel', () => {
  const task = talkNext(taskState(['tg:501', 'tg:502']), { type: 'only', party: `tel:${NUM}`, channel: `viber|${NUM}` });
  assert.deepEqual(task.chosen, [`tel:${NUM}`]);
  assert.equal(task.party, `tel:${NUM}`);
  assert.deepEqual(task.channels, { [`tel:${NUM}`]: `viber|${NUM}` });
  const chat = talkNext({ scope: 'chat', chosen: ['tg:501'], party: 'tg:501', channels: {} }, { type: 'only', party: 'tg:502' });
  assert.equal(chat.scope, 'chat');
  assert.equal(chat.party, 'tg:502');
  const comment = talkNext(taskState(['tg:501', 'tg:502']), { type: 'only', party: null });
  assert.deepEqual(comment.chosen, [], 'the comment: nobody chosen');
});

test('talkNext: switching the scope keeps the last chosen person', () => {
  const chat = talkNext(taskState(['tg:501', 'tg:502']), { type: 'scope', scope: 'chat' });
  assert.equal(chat.scope, 'chat');
  assert.equal(chat.party, 'tg:502', 'the last chosen one');
  assert.deepEqual(chat.chosen, ['tg:502']);
  const none = talkNext(taskState([], 'tg:501'), { type: 'scope', scope: 'chat' });
  assert.equal(none.party, 'tg:501', 'nobody chosen now: the last chosen before');
  const back = talkNext(talkNext(chat, { type: 'tap', party: 'tg:501', reachable: true }), { type: 'scope', scope: 'task' });
  assert.equal(back.scope, 'task');
  assert.deepEqual(back.chosen, ['tg:501'], 'back to the task: only the person of the chat');
});

test('talkNext: a channel chosen on a tile is kept for that person', () => {
  const state = talkNext(taskState(['tg:501']), { type: 'channel', party: `tel:${NUM}`, key: `whatsapp_pl|${NUM}` });
  assert.deepEqual(state.channels, { [`tel:${NUM}`]: `whatsapp_pl|${NUM}` });
  assert.deepEqual(state.chosen, ['tg:501']);
});

test('talkResolve: at opening «по задаче» with the last writer chosen; gone or unreachable people drop out', () => {
  const reachable = (party: string) => party !== 'tel:+48600999999';
  const first = talkResolve(null, { parties: ['tg:501', 'tg:502'], reachable, fallback: 'tg:502' });
  assert.deepEqual([first.scope, first.chosen, first.party], ['task', ['tg:502'], 'tg:502']);
  assert.deepEqual(talkResolve(null, { parties: ['tel:+48600999999'], reachable, fallback: 'tel:+48600999999' }).chosen, [], 'the last writer without a chat: the comment');
  const kept = talkResolve(taskState(['tg:501', 'tel:+48600999999', 'tg:503']), { parties: ['tg:501', 'tel:+48600999999'], reachable, fallback: null });
  assert.deepEqual(kept.chosen, ['tg:501']);
  assert.equal(kept.party, 'tg:501', 'the remembered person left the task: the last chosen');
  assert.equal(talkResolve({ scope: 'chat', chosen: [], party: null, channels: {} }, { parties: ['tg:501'], reachable, fallback: 'tg:501' }).party, null, 'the comments stay');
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
import { openingParties, threadWithComments } from '../web/tasktalk.js';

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
  assert.equal(state.scope, 'task');
  const hidden = call('c2', '', 'Скрытый');
  const quiet = [{ key: 'name:Скрытый', title: 'Скрытый', views: [hidden] }];
  const unreachable = (party: string) => Boolean(cardChat(party, { taskViews: [hidden], conversations: quiet }));
  const nobody = talkResolve(null, { parties: ['name:Скрытый'], reachable: unreachable, fallback: openingParties([hidden], ['name:Скрытый'], { reachable: unreachable, recent: ['name:Скрытый'] }) });
  assert.deepEqual(nobody.chosen, [], 'nobody reachable: nobody chosen');
  assert.equal(nobody.party, 'name:Скрытый', 'the caller is still the person of the chat');
});

test('the shared thread holds the task’s comments by time, each labelled as a comment', () => {
  const note = (id: string, ts: string, author: string) => ({ id, deleted: false, event: { id, ts: `2026-11-24T${ts}:00Z`, author, kind: 'text', payload: { text: id } } });
  const thread = [{ view: anna[0], before: [], after: [], label: 'Анна → я · TG BY' }, { view: anna[2], before: [], after: [], label: 'Анна → я · TG BY' }];
  const merged = threadWithComments(thread, [anna[0], note('n1', '09:01', 'me'), anna[2], note('n2', '09:05', 'ai')]);
  assert.deepEqual(merged.map((item: any) => item.view.id), ['a1', 'n1', 'a3', 'n2']);
  assert.deepEqual(merged.map((item: any) => item.label), ['Анна → я · TG BY', 'я · комментарий', 'Анна → я · TG BY', 'ИИ · комментарий']);
  assert.equal(merged[1].comment, true);
  assert.deepEqual(threadWithComments([], [note('n1', '09:01', 'me')]).map((item: any) => item.view.id), ['n1'], 'only comments — still the thread');
});

test('threadLabel: phone SMS are stored as mine — the direction tells whose («Алла → я · SMS», «я → Алла · SMS»)', () => {
  const number = '+48600100301';
  const sms = (id: string, direction: string) => ({ id, deleted: false, event: { id, ts: '2026-11-25T09:00:00Z', author: 'me', source: 'android_phone', kind: 'sms',
    payload: { text: id, data: { sms: { direction, number, sent_at: '2026-11-25T09:00:00Z' } } } } });
  const name = (party: string) => ({ [`tel:${number}`]: 'Алла' }[party] ?? party);
  assert.equal(threadLabel(sms('in1', 'in'), name), 'Алла → я · SMS');
  assert.equal(threadLabel(sms('out1', 'out'), name), 'я → Алла · SMS');
});

// --- Final review fixes: a swipe in «по задаче», the owner's own recipient, skipping people without a chat ---
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { partyOfChat, NO_CHAT } from '../web/tasktalk.js';

test('talkNext: a swipe in «по задаче» opens the next person’s chat — the selection of several is not reduced in place', () => {
  const swiped = talkNext(taskState(['tg:501', 'tg:502']), { type: 'swipe', party: `tel:${NUM}` });
  assert.equal(swiped.scope, 'chat');
  assert.equal(swiped.party, `tel:${NUM}`);
  assert.deepEqual(swiped.chosen, [`tel:${NUM}`]);
  const inChat = talkNext({ scope: 'chat', chosen: ['tg:501'], party: 'tg:501', channels: { 'tg:501': 'by|501' } }, { type: 'swipe', party: 'tg:502' });
  assert.deepEqual([inChat.scope, inChat.party, inChat.chosen], ['chat', 'tg:502', ['tg:502']], 'in the chat — the next person, as before');
  assert.deepEqual(inChat.channels, { 'tg:501': 'by|501' }, 'the channels chosen on tiles stay');
});

test('partyOfChat: the task participant a chosen recipient belongs to; someone else — null', () => {
  const group = { key: 'tg:-900', group: true, reply: { key: 'by|-900', account: 'by', chat_id: '-900', title: 'Группа', group: true }, views: [] };
  const parties = ['tg:501', `tel:${NUM}`, 'group:tg:-900'];
  assert.equal(partyOfChat({ key: 'by|501' }, parties, [...all, group]), 'tg:501');
  assert.equal(partyOfChat({ key: `viber|${NUM}` }, parties, [...all, group]), `tel:${NUM}`, 'any chat of the person');
  assert.equal(partyOfChat({ key: 'by|-900' }, parties, [...all, group]), 'group:tg:-900');
  assert.equal(partyOfChat({ key: 'by|502' }, parties, [...all, group]), null, 'not among the task’s people');
  assert.equal(partyOfChat(null, parties, all), null);
});

test('sending to several: a muted person or one without a chat is not chosen (notice), the rest stay chosen', () => {
  const ctx = { taskViews: [], conversations: all, muted: ['tg:502'], channels: {} };
  const reachable = (party: string) => Boolean(cardChat(party, ctx));
  const parties = ['tg:501', 'tg:502', `tel:${NUM}`, 'tel:+48600999999'];
  const muted = talkNext(taskState(['tg:501']), { type: 'tap', party: 'tg:502', reachable: reachable('tg:502') });
  assert.deepEqual([muted.chosen, muted.notice], [['tg:501'], NO_CHAT]);
  const noChat = talkNext(taskState(['tg:501']), { type: 'tap', party: 'tel:+48600999999', reachable: reachable('tel:+48600999999') });
  assert.deepEqual([noChat.chosen, noChat.notice], [['tg:501'], NO_CHAT]);
  // Chosen before the person was muted: the draw drops them, the others still get the message.
  const drawn = talkResolve(taskState(['tg:501', 'tg:502', `tel:${NUM}`]), { parties, reachable });
  assert.deepEqual(drawn.chosen, ['tg:501', `tel:${NUM}`]);
  assert.deepEqual(drawn.chosen.map((party: string) => cardChat(party, ctx).key), ['by|501', `viber|${NUM}`]);
});
