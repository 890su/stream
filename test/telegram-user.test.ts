import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixture } from './helpers.ts';
import { fakeTg, SHIFT, type FakeTg } from './faketg.ts';
import { waitFor } from './fakewa.ts';
import { toItem } from '../src/telegram/user/convert.ts';
import { messageEventId } from '../src/telegram/ingest.ts';
import { TelegramBot } from '../src/telegram/bot.ts';
import { nameId } from '../src/ids.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { showsQr, qrOf } from '../web/system.js';

// The owner's own Telegram session (CONCEPT.md §8.2.1) on a fake TDLib. People and texts are made up.
process.env.STREAM_TG_API_ID = '12345';
process.env.STREAM_TG_API_HASH = '0123456789abcdef0123456789abcdef';

const now = () => Math.floor(Date.now() / 1000);
const text = (id: number, extra: Record<string, unknown> = {}) => ({ id: id * SHIFT, chat_id: 501, sender_id: { _: 'messageSenderUser', user_id: 501 }, is_outgoing: false, date: now(),
  content: { _: 'messageText', text: { text: 'Добрый день' } }, ...extra });
type F = Awaited<ReturnType<typeof fixture>>;
const tgEvents = (f: F) => f.store.listEvents({ limit: 200 }).events.filter((item) => item.source === 'telegram');
const status = (f: F) => f.store.status.get('telegram_user_pl');

async function session() {
  const tg = fakeTg();
  const f = await fixture({ telegramUser: { factory: tg.factory } });
  await waitFor(() => tg.apis.length > 0);
  return { tg, f, api: tg.last() };
}
async function ready(api: FakeTg) {
  api.state({ _: 'authorizationStateWaitTdlibParameters' });
  api.state({ _: 'authorizationStateReady' });
  await waitFor(() => api.of('getMe').length > 0);
}
const waitReady = async (f: F) => waitFor(() => status(f)?.state === 'ok');

test('the owner directory returns the visible number for an existing private chat without rewriting history', async () => {
  const { f, api } = await session();
  try {
    await ready(api);
    await waitReady(f);
    api.answers.set('getUser', (r) => ({ id: r.user_id, first_name: 'Тест', type: { _: 'userTypeRegular' }, phone_number: '12025550129' }));
    api.emit({ _: 'updateNewMessage', message: text(121) });
    await waitFor(() => tgEvents(f).length === 1);
    const result = await (await f.request('/api/recipients')).json() as { recipients: { phone?: string }[] };
    assert.equal(result.recipients[0]?.phone, '+12025550129');
    assert.ok(!JSON.stringify(tgEvents(f)).includes('12025550129'));
  } finally { await f.stop(); }
});

test('sign-in by QR: parameters, the QR image, the password, then ready', async () => {
  const { f, api } = await session();
  try {
    api.state({ _: 'authorizationStateWaitTdlibParameters' });
    await waitFor(() => api.of('setTdlibParameters').length === 1);
    assert.equal(api.of('setTdlibParameters')[0]!.api_id, 12345);
    assert.equal(api.of('setTdlibParameters')[0]!.use_secret_chats, false);
    api.state({ _: 'authorizationStateWaitPhoneNumber' });
    await waitFor(() => api.of('requestQrCodeAuthentication').length === 1);
    api.state({ _: 'authorizationStateWaitOtherDeviceConfirmation', link: 'tg://login?token=abc' });
    assert.equal(status(f)?.state, 'login_required');
    assert.equal(status(f)?.info?.qr, true);
    const image = await f.request('/api/telegram-user/pl/qr');
    assert.equal(image.status, 200);
    assert.deepEqual([...new Uint8Array(await image.arrayBuffer()).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.equal(showsQr({ source: 'telegram_user_pl', state: 'login_required', info: { qr: true } }), true);
    assert.equal(qrOf('telegram_user_pl').path, '/api/telegram-user/pl/qr');
    api.state({ _: 'authorizationStateWaitPassword', password_hint: 'кличка' });
    await waitFor(() => status(f)?.info?.password === true);
    assert.equal((await f.request('/api/telegram-user/pl/qr')).status, 404, 'no QR while the password is asked');
    const wrong = await f.request('/api/telegram-user/pl/password', { method: 'POST', body: JSON.stringify({ password: 'x' }) });
    assert.equal(wrong.status, 200);
    assert.equal(api.of('checkAuthenticationPassword')[0]!.password, 'x');
    api.state({ _: 'authorizationStateReady' });
    await waitReady(f);
    assert.equal(status(f)?.info?.user, 'Владелец');
    assert.equal((await f.request('/api/telegram-user/pl/password', { method: 'POST', body: JSON.stringify({ password: 'x' }) })).status, 400, 'no password is asked now');
    assert.deepEqual((await (await f.request('/api/recipients')).json()).sessions, ['pl']);
    assert.equal(JSON.stringify(f.store.listEvents({ limit: 100 }).events).includes('"x"'), false, 'the password is not in the journal');
  } finally { await f.stop(); }
});

test('a person writes: one event, the bot path would give the same id; own and old messages are told apart', async () => {
  const { f, api } = await session();
  try {
    await ready(api);
    await waitReady(f);
    api.emit({ _: 'updateNewMessage', message: text(10) });
    api.emit({ _: 'updateNewMessage', message: text(10) });
    api.emit({ _: 'updateNewMessage', message: text(11, { sender_id: { _: 'messageSenderUser', user_id: 9 }, is_outgoing: true, content: { _: 'messageText', text: { text: 'Уже еду' } } }) });
    api.emit({ _: 'updateNewMessage', message: text(12, { date: now() - 49 * 3600 }) });
    api.emit({ _: 'updateNewMessage', message: text(13, { sending_state: { _: 'messageSendingStatePending' } }) });
    api.emit({ _: 'updateNewMessage', message: text(14, { chat_id: 777, sender_id: { _: 'messageSenderUser', user_id: 777 } }) });
    api.emit({ _: 'updateNewMessage', message: text(15, { chat_id: -100300, sender_id: { _: 'messageSenderChat', chat_id: -100300 } }) });
    await waitFor(() => tgEvents(f).length >= 2);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const events = tgEvents(f);
    assert.equal(events.length, 2, JSON.stringify(events.map((item) => item.payload.text)));
    const incoming = events.find((item) => item.payload.text === 'Добрый день')!;
    assert.equal(incoming.id, messageEventId('pl', '501', 10));
    assert.equal(incoming.author, 'contact:tg:pl:501');
    const data = incoming.payload.data?.telegram as Record<string, unknown>;
    assert.equal(data.chat_title, 'Анна Тестова');
    assert.equal(data.message_id, 10);
    assert.equal(events.find((item) => item.payload.text === 'Уже еду')!.author, 'me');
  } finally { await f.stop(); }
});

test('a group is read only when the owner allowed it; an edit and a deletion mark the message', async () => {
  const { f, api } = await session();
  try {
    await ready(api);
    await waitReady(f);
    const group = (id: number, body: string) => text(id, { chat_id: -100200, content: { _: 'messageText', text: { text: body } } });
    api.emit({ _: 'updateNewMessage', message: group(20, 'Закрыто') });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(tgEvents(f).length, 0);
    f.store.connections.decide('pl', '9', true);
    f.store.connections.setGroup('pl', '-100200', 'Группа', '9', true);
    api.emit({ _: 'updateNewMessage', message: group(21, 'Открыто') });
    await waitFor(() => tgEvents(f).length === 1);
    assert.equal((tgEvents(f)[0]!.payload.data?.telegram as Record<string, unknown>).chat_type, 'group');
    api.answers.set('getMessage', () => group(21, 'Открыто, исправлено'));
    api.emit({ _: 'updateMessageEdited', chat_id: -100200, message_id: 21 * SHIFT, edit_date: now() });
    await waitFor(() => tgEvents(f).length === 2);
    assert.equal(tgEvents(f).find((item) => item.kind === 'correction')?.payload.text, 'Открыто, исправлено');
    api.emit({ _: 'updateDeleteMessages', chat_id: -100200, message_ids: [21 * SHIFT], is_permanent: true, from_cache: false });
    await waitFor(() => tgEvents(f).length === 3);
  } finally { await f.stop(); }
});

test('groups without the bot: the session lists the account groups, the owner chooses, the choice wins over the bot', async () => {
  const { f, api } = await session();
  try {
    await ready(api);
    await waitReady(f);
    api.answers.set('getChats', (r) => ({ chat_ids: r.chat_list._ === 'chatListMain' ? [501, -100200, -100300, 777] : [-100400] }));
    const extra = { [-100400]: { id: -100400, title: 'Архивная группа', type: { _: 'chatTypeBasicGroup' } } } as Record<number, unknown>;
    const getChat = api.answers.get('getChat')!;
    api.answers.set('getChat', (r) => (extra[r.chat_id] as never) ?? getChat(r));
    const list = async () => (await (await f.request('/api/telegram-user/pl/groups')).json() as { groups: { chat_id: string; title: string; read: boolean; by_bot: boolean }[] }).groups;
    assert.deepEqual((await list()).map((group) => [group.chat_id, group.title, group.read]), [['-100400', 'Архивная группа', false], ['-100200', 'Группа', false]],
      'groups of both lists; not a person, a bot or a channel');
    const choose = (chat_id: string, read: boolean) => f.request('/api/telegram-user/pl/groups', { method: 'POST', body: JSON.stringify({ chat_id, title: 'Группа', read }) });
    assert.equal((await choose('-100200', true)).status, 204);
    assert.equal((await list())[0]!.read, true);
    const group = (id: number, body: string) => text(id, { chat_id: -100200, content: { _: 'messageText', text: { text: body } } });
    api.emit({ _: 'updateNewMessage', message: group(30, 'Без бота') });
    await waitFor(() => tgEvents(f).length === 1);
    const recipients = (await (await f.request('/api/recipients')).json()) as { recipients: { chat_id: string }[] };
    assert.ok(recipients.recipients.some((item) => item.chat_id === '-100200'), 'a chosen group can be written to');

    f.store.connections.decide('pl', '9', true);
    f.store.connections.setGroup('pl', '-100400', 'Архивная группа', '9', true);
    assert.equal(f.store.connections.groupAllowed('pl', '-100400'), true, 'the bot rule stands without a choice');
    await choose('-100400', false);
    assert.equal(f.store.connections.groupAllowed('pl', '-100400'), false, 'the owner turned it off');
    assert.equal((await choose('501', true)).status, 400, 'only a group');
  } finally { await f.stop(); }
});

const reply = (chatId: string, body = 'Здравствуйте', extra: Record<string, unknown> = {}) => ({ id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(), kind: 'text',
  payload: { text: body, data: { outbound: { connector: 'telegram_pl', chat_id: chatId, chat_title: 'Анна Тестова', ...extra } } } });
const post = (f: F, body: object) => f.request('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const actionOf = (f: F, id: string) => f.store.actions.get(nameId(`action|${id}`));

test('a reply goes as the owner, with the quoted message, without any window; its echo is not a new message', async () => {
  const { f, api } = await session();
  try {
    await ready(api);
    await waitReady(f);
    api.answers.set('sendMessage', () => ({ id: 1, chat_id: 501, sending_state: { _: 'messageSendingStatePending' } }));
    const body = reply('501', 'Здравствуйте', { reply_to_message_id: 7 });
    assert.equal((await post(f, body)).status, 201);
    await waitFor(() => api.of('sendMessage').length === 1);
    const sent = api.of('sendMessage')[0]!;
    assert.equal(sent.chat_id, 501);
    assert.equal(sent.input_message_content.text.text, 'Здравствуйте');
    assert.equal(sent.reply_to.message_id, 7 * SHIFT);
    api.emit({ _: 'updateNewMessage', message: text(31, { id: 1, is_outgoing: true, sender_id: { _: 'messageSenderUser', user_id: 9 }, sending_state: { _: 'messageSendingStatePending' } }) });
    api.emit({ _: 'updateMessageSendSucceeded', old_message_id: 1, message: text(31, { is_outgoing: true }) });
    await waitFor(() => actionOf(f, body.id)?.status === 'done', 3000);
    assert.equal(actionOf(f, body.id)?.external_id, '501:31');
    assert.equal(tgEvents(f).length, 0, 'the reply is in the feed once');
    api.emit({ _: 'updateNewMessage', message: text(31, { is_outgoing: true, sender_id: { _: 'messageSenderUser', user_id: 9 } }) });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(tgEvents(f).length, 0, 'the echo of the reply is skipped');
  } finally { await f.stop(); }
});

test('a failed send says why in words and is not repeated; a person the session never saw is opened first', async () => {
  const { f, api } = await session();
  try {
    await ready(api);
    await waitReady(f);
    api.answers.set('getChat', () => { throw new Error('Not Found: chat not found'); });
    api.answers.set('createPrivateChat', () => ({ id: 600 }));
    api.answers.set('sendMessage', () => ({ id: 2, chat_id: 600 }));
    const body = reply('600');
    await post(f, body);
    await waitFor(() => api.of('sendMessage').length === 1);
    assert.equal(api.of('createPrivateChat')[0]!.user_id, 600);
    api.emit({ _: 'updateMessageSendFailed', old_message_id: 2, message: {}, error: { code: 403, message: 'USER_IS_BLOCKED' } });
    await waitFor(() => actionOf(f, body.id)?.status === 'failed', 3000);
    assert.equal(actionOf(f, body.id)?.error, 'Собеседник заблокировал аккаунт');
    assert.equal(api.of('sendMessage').length, 1);
  } finally { await f.stop(); }
});

test('while the session is not ready it sends nothing, and the bot keeps the replies', async () => {
  const { f, api } = await session();
  try {
    api.state({ _: 'authorizationStateWaitTdlibParameters' });
    await waitFor(() => status(f)?.state === 'login_required' || api.of('setTdlibParameters').length === 1);
    const body = reply('501');
    await post(f, body);
    await new Promise((resolve) => setTimeout(resolve, 1300));
    assert.equal(api.of('sendMessage').length, 0);
    assert.notEqual(actionOf(f, body.id)?.status, 'done');
    const bot = new TelegramBot({ account: 'pl', token: '1:x', store: f.store, live: (f.store as never), canSend: () => false });
    assert.equal(await bot.send(), false, 'a bot told not to send takes nothing');
    assert.equal(actionOf(f, body.id)?.status, 'approved', 'the reply waits');
  } finally { await f.stop(); }
});

test('a TDLib message becomes the same item the bot would make', async () => {
  const files = { limit: 1000, allowed: (mime: string) => mime.startsWith('image/') || mime.startsWith('audio/'), download: async () => Buffer.from('bytes'), store: () => {} };
  const names = { user: async () => 'Борис', chat: async () => 'Новости' };
  const chat = { id: 501, kind: 'private' as const, title: 'Анна Тестова' };
  const from = { id: '501', name: 'Анна Тестова' };
  const forwarded = await toItem(text(40, { forward_info: { date: now(), origin: { _: 'messageOriginUser', sender_user_id: 55 } }, reply_to: { _: 'messageReplyToMessage', chat_id: 501, message_id: 33 * SHIFT }, media_album_id: '777' }), chat, from, names, files);
  assert.equal(forwarded?.message_id, 40);
  assert.equal(forwarded?.reply_to_message_id, 33);
  assert.equal(forwarded?.album_id, '777');
  assert.deepEqual((forwarded?.forward as Record<string, unknown>).from_name, 'Борис');
  const voice = await toItem(text(41, { content: { _: 'messageVoiceNote', voice_note: { duration: 5, mime_type: 'audio/ogg', voice: { id: 1, size: 10 } }, caption: { text: '' } } }), chat, from, names, files);
  assert.equal(voice?.kind, 'voice');
  assert.equal((voice?.media as { duration_s: number }[])[0]!.duration_s, 5);
  const big = await toItem(text(42, { content: { _: 'messageDocument', document: { file_name: 'a.pdf', mime_type: 'application/pdf', document: { id: 2, size: 5 } }, caption: { text: 'договор' } } }), chat, from, names, files);
  assert.equal((big?.media_skipped as { reason: string }).reason, 'unsupported');
  assert.equal(big?.text, 'договор');
  assert.equal(await toItem(text(43, { content: { _: 'messageChatAddMembers' } }), chat, from, names, files), null, 'service messages are not messages');
  assert.equal(await toItem({ ...text(44), id: 5 }, chat, from, names, files), null, 'a message still being sent has no number');
});

test('the System screen line of a group says whether it is read and why; the filter finds by words', async () => {
  // @ts-expect-error Browser modules are deliberately buildless JavaScript.
  const { groupState, filterGroups } = await import('../web/tggroups.js');
  assert.equal(groupState({ read: true, by_bot: true, chosen: false }), 'читается · через бота');
  assert.equal(groupState({ read: true, by_bot: false, chosen: true }), 'читается');
  assert.equal(groupState({ read: false, by_bot: true, chosen: true }), 'не читается · выключено вами');
  assert.equal(groupState({ read: false, by_bot: false, chosen: false }), 'не читается');
  const groups = [{ title: 'Соседи по дому' }, { title: 'Работа · Ёлки' }];
  assert.deepEqual(filterGroups(groups, 'елки').map((group: { title: string }) => group.title), ['Работа · Ёлки']);
  assert.equal(filterGroups(groups, '  ').length, 2);
});
