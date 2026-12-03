import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixture } from './helpers.ts';
import { fakeTg, SHIFT, type FakeTg } from './faketg.ts';
import { waitFor } from './fakewa.ts';
import { ingest, messageEventId } from '../src/telegram/ingest.ts';
import { wrongUser } from '../src/telegram/user/identity.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { project } from '../web/projection.js';

// A personal session signed in as the other account (CONCEPT.md §8.2.1). People, numbers and texts are made up.
process.env.STREAM_TG_API_ID = '12345';
process.env.STREAM_TG_API_HASH = '0123456789abcdef0123456789abcdef';

const owner = (account: string, userId: string, trusted: boolean | null = true) => ({ account, user_id: userId, user_name: `Владелец ${account}`, trusted });

test('whose user a session is: its account\'s bot connection decides, else no two accounts share a user', () => {
  const bots = [owner('by', '8'), owner('pl', '9')];
  assert.equal(wrongUser('pl', '9', bots, []), null);
  assert.deepEqual(wrongUser('by', '9', bots, []), { real: 'pl', expected: 'Владелец by' });
  assert.deepEqual(wrongUser('by', '55', bots, []), { real: null, expected: 'Владелец by' }, 'a third account');
  assert.equal(wrongUser('by', '55', [], []), null, 'nothing is known: any user');
  assert.deepEqual(wrongUser('by', '9', [], [{ account: 'pl', me: '9' }]), { real: 'pl', expected: null });
  assert.equal(wrongUser('pl', '9', bots, [{ account: 'by', me: '9' }]), null, 'the right session stays, whoever came first');
  assert.equal(wrongUser('by', '55', [owner('by', '8', null)], []), null, 'an unconfirmed connection says nothing');
});

const now = () => new Date().toISOString();
const item = (chatId: string, messageId: number, body: string, extra: Record<string, unknown> = {}) => ({
  chat_id: chatId, chat_type: 'private', chat_title: 'Анна Тестова', message_id: messageId, date: now(), out: false, text: body, from_id: chatId, kind: 'text', ...extra });
const nowhere = { publish() {} } as never;
const directory = (api: FakeTg) => String(api.of('setTdlibParameters')[0]?.database_directory ?? '').replace(/\\/g, '/');

test('a session of the other account reads and sends nothing, is signed out, and its copies leave the feed', async () => {
  const tg = fakeTg();
  const f = await fixture({ telegramUser: { factory: tg.factory } });
  try {
    for (const [account, user] of [['by', '8'], ['pl', '9']] as const) {
      f.store.connections.save({ id: `c-${account}`, account, user_id: user, user_name: `Владелец ${account}`, can_reply: true, enabled: true });
      f.store.connections.decide(account, user, true);
    }
    // What the wrong session had written: a message of PL under BY, a BY reply that left from PL; and a real BY message.
    const same = item('501', 900, 'Добрый день');
    ingest('pl', [same], f.store, nowhere);
    ingest('by', [same], f.store, nowhere);
    ingest('by', [item('501', 41, 'Настоящее белорусское')], f.store, nowhere);
    const reply = { id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: now(), kind: 'text',
      payload: { text: 'Уже еду', data: { outbound: { connector: 'telegram_by', chat_id: '501', chat_title: 'Анна Тестова' } } } };
    assert.equal((await f.request('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reply) })).status, 201);
    const action = f.store.actions.take('telegram_by')!;
    f.store.actions.finish(action.id, 'telegram_by', 'done', '501:901', null);
    ingest('pl', [item('501', 901, 'Уже еду', { out: true, from_id: '9' })], f.store, nowhere);

    await waitFor(() => tg.apis.length === 2);
    for (const api of tg.apis) api.state({ _: 'authorizationStateWaitTdlibParameters' });
    await waitFor(() => tg.apis.every((api) => api.of('setTdlibParameters').length === 1));
    const by = tg.apis.find((api) => directory(api).endsWith('/by/db'))!;
    const pl = tg.apis.find((api) => directory(api).endsWith('/pl/db'))!;

    by.state({ _: 'authorizationStateReady' });       // getMe says user 9 — the PL account
    await waitFor(() => by.of('logOut').length === 1);
    const status = () => f.store.status.get('telegram_user_by')!;
    assert.equal(status().state, 'login_required');
    assert.match(status().detail!, /не в тот аккаунт/);
    assert.match(status().detail!, /это Telegram PL/);
    assert.match(status().detail!, /Владелец by/);
    assert.deepEqual((await (await f.request('/api/recipients')).json()).sessions, []);

    const events = () => f.store.listEvents({ limit: 200 }).events;
    const views = project([...events()].reverse());
    const shown = views.filter((view: { deleted: boolean; event: { source: string; payload: { data?: { telegram?: unknown; outbound?: unknown } } } }) => !view.deleted && (view.event.payload.data?.telegram || view.event.payload.data?.outbound))
      .map((view: { id: string }) => view.id).sort();
    assert.deepEqual(shown, [messageEventId('pl', '501', 900), messageEventId('pl', '501', 901), messageEventId('by', '501', 41)].sort(), 'each message once, under the account it is in');
    assert.ok(f.store.getEvent(messageEventId('by', '501', 900)), 'the journal keeps the copy');
    const retracted = events().filter((event) => event.kind === 'correction' && event.payload.data?.reason === 'wrong_account');
    assert.equal(retracted.length, 2);

    const before = events().length;
    by.emit({ _: 'updateNewMessage', message: { id: 902 * SHIFT, chat_id: 501, sender_id: { _: 'messageSenderUser', user_id: 501 }, is_outgoing: false, date: Math.floor(Date.now() / 1000), content: { _: 'messageText', text: { text: 'Ещё' } } } });
    by.emit({ _: 'updateDeleteMessages', chat_id: 501, message_ids: [41 * SHIFT], is_permanent: true, from_cache: false });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(events().length, before, 'the wrong session writes nothing');

    by.state({ _: 'authorizationStateLoggingOut' });
    by.state({ _: 'authorizationStateClosed' });
    await waitFor(() => tg.apis.length === 3);
    const again = tg.last();
    again.state({ _: 'authorizationStateWaitOtherDeviceConfirmation', link: 'tg://login?token=new' });
    await waitFor(() => status().info?.qr === true);
    assert.match(status().detail!, /это Telegram PL/, 'the reason stays next to the new QR');

    pl.state({ _: 'authorizationStateReady' });
    await waitFor(() => f.store.status.get('telegram_user_pl')?.state === 'ok');
    assert.equal(pl.of('logOut').length, 0);

    again.answers.set('getMe', () => ({ id: 8, first_name: 'Владелец by', type: { _: 'userTypeRegular' } }));
    again.state({ _: 'authorizationStateReady' });
    await waitFor(() => status().state === 'ok');
    assert.deepEqual((await (await f.request('/api/recipients')).json()).sessions.sort(), ['by', 'pl']);
  } finally { await f.stop(); }
});
