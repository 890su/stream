// E-mail as a channel (owner, 2026-12-06; CONCEPT.md §8.5) on a fake mailbox. Addresses, names and texts are made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixture, temporaryStore } from './helpers.ts';
import { fakeMail } from './fakemail.ts';
import { waitFor } from './fakewa.ts';
import { stripQuoted, keeps, mailEvent } from '../src/email/convert.ts';
import { EmailAccounts, accountProblem, keyOf } from '../src/email/accounts.ts';
import { partyOf } from '../src/tasks/parties.ts';
import { validateEvent, type JournalEvent } from '../src/contracts/validate.ts';
import type { MailAccount, ParsedMail } from '../src/email/types.ts';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { chatOf, sourceKey } from '../web/projection.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { conversationOf } from '../web/conversations.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { outboundData, mailSubject } from '../web/outbound.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { needsSubject } from '../web/mailsubject.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { emailEntries, emailChange } from '../web/emaillist.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { emailTargets, targetText, boxFor } from '../web/emailtargets.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { foldPeople } from '../web/contacts.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { messengerLabel } from '../web/tgbubble.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { boxDefaults } from '../web/mailbox.js';

const account: MailAccount = { key: keyOf('me@box.example'), address: 'me@box.example', imap_host: 'imap.box.example', imap_port: 993, smtp_host: 'smtp.box.example', smtp_port: 465, user: 'me@box.example', password: 'secret-app-password' };
const letter = (fields: Partial<ParsedMail> = {}): ParsedMail => ({ uid: 1, folder: 'inbox', messageId: '<m1@client.example>', references: [], from: { address: 'anna@client.example', name: 'Анна' },
  to: ['me@box.example'], cc: [], subject: 'Заявка на роутер', date: '2026-12-06T10:00:00.000Z', text: 'Добрый день', attachments: [], ...fields });

test('the new part of a letter: quoted history cut off in the usual languages', () => {
  assert.deepEqual(stripQuoted('Да, завтра в 10.\n\nOn Mon, 7 Dec 2026 at 09:00, Me <me@box.example> wrote:\n> Когда?'), { text: 'Да, завтра в 10.', quoted: true });
  assert.deepEqual(stripQuoted('Ок\n\n6 дек. 2026 г., в 10:00, Иван Иванов <i@x.example> пишет:\n> текст'), { text: 'Ок', quoted: true });
  assert.deepEqual(stripQuoted('Dobrze\nW dniu 6.12.2026 o 10:00 Jan <j@x.example> pisze:\n> tekst'), { text: 'Dobrze', quoted: true });
  assert.deepEqual(stripQuoted('> only a quote'), { text: '> only a quote', quoted: false });
  assert.deepEqual(stripQuoted('Просто письмо'), { text: 'Просто письмо', quoted: false });
});

test('a letter is kept only from a known address or in a thread with me; it becomes one event', () => {
  const known = (address: string) => address === 'anna@client.example';
  assert.equal(keeps(letter(), account, { known, threadKnown: () => false }), true);
  assert.equal(keeps(letter({ from: { address: 'news@shop.example', name: '' } }), account, { known, threadKnown: () => false }), false);
  assert.equal(keeps(letter({ from: { address: 'new@x.example', name: '' }, inReplyTo: '<sent1@box.example>' }), account, { known, threadKnown: (ids) => ids.includes('<sent1@box.example>') }), true);
  const event = mailEvent(letter({ text: 'Нужен роутер\n\nOn Sun wrote:\n> old' }), account);
  validateEvent(event);
  assert.equal(event.author, 'contact:email:anna@client.example');
  assert.equal(event.payload.text, 'Нужен роутер');
  assert.deepEqual((event.payload.data!.email as Record<string, unknown>).quoted, true);
  const mine = mailEvent(letter({ folder: 'sent', from: { address: 'me@box.example', name: '' }, to: ['anna@client.example'], messageId: '<m2@box.example>' }), account);
  assert.equal(mine.author, 'me');
  assert.equal((mine.payload.data!.email as { address: string }).address, 'anna@client.example');
  assert.equal(partyOf('contact:email:Anna@Client.example'), 'mail:anna@client.example');
});

test('a mailbox as entered: checked, kept with mode 600, never listed with its password', () => {
  assert.equal(accountProblem({ ...account, imap_port: 0 }), 'Порт — число от 1 до 65535');
  assert.equal(accountProblem({ ...account, password: '' }), 'Нужен пароль приложения');
  assert.equal(accountProblem(account), null);
  const dir = mkdtempSync(join(tmpdir(), 'stream-mail-'));
  try {
    const store = new EmailAccounts(join(dir, 'email-accounts.json'));
    const saved = store.add({ ...account, address: ' Me@Box.example ' });
    assert.equal(saved.key, account.key);
    assert.equal(JSON.stringify(store.list()).includes('secret-app-password'), false);
    if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'email-accounts.json')).mode & 0o777, 0o600);
    assert.equal(new EmailAccounts(join(dir, 'email-accounts.json')).get(account.key)?.password, 'secret-app-password');
    assert.equal(store.remove(account.key), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const event = (fields: Partial<JournalEvent>): JournalEvent => ({ id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: '2026-12-06T10:00:00.000Z', kind: 'text', payload: { text: 'x' }, ...fields });

test('the contract: a letter only from source email; a reply to a box needs an address and a subject; marks belong to listed addresses', () => {
  const storage = temporaryStore();
  try {
    const { store } = storage;
    assert.throws(() => store.appendEvent(event({ source: 'email' })), /нет payload.data.email/);
    assert.throws(() => store.appendEvent(event({ payload: { text: 'x', data: { outbound: { connector: account.key, chat_id: '+48600100200', subject: 'x' } } } })), /неверный формат|только на адрес/);
    assert.throws(() => store.appendEvent(event({ payload: { text: 'x', data: { outbound: { connector: account.key, chat_id: 'anna@client.example' } } } })), /нет темы/);
    assert.equal(store.appendEvent(event({ payload: { text: 'x', data: { outbound: { connector: account.key, chat_id: 'anna@client.example', subject: 'Re: Заявка', in_reply_to: '<m1@client.example>' } } } })).created, true);
    const person = (contact: Record<string, unknown>) => event({ kind: 'contact_change', payload: { ref: { type: 'person', id: randomUUID() }, data: { contact: { op: 'create', name: 'Анна', ...contact } } } });
    assert.equal(store.appendEvent(person({ emails: ['anna@client.example'], email_labels: { 'anna@client.example': 'рабочий' } })).created, true);
    assert.throws(() => store.appendEvent(person({ emails: ['anna@client.example'], email_labels: { 'other@x.example': 'личный' } })), /нет в списке/);
    assert.throws(() => store.appendEvent(person({ emails: ['anna@client.example'], email_labels: { 'anna@client.example': 'x'.repeat(41) } })), /до 40/);
    const company = event({ kind: 'counterparty_change', payload: { ref: { type: 'counterparty', id: randomUUID() }, data: { counterparty: { op: 'create', title: 'ООО Ромашка', emails: ['buh@romashka.example'], email_labels: { 'buh@romashka.example': 'бухгалтерия' } } } } });
    assert.equal(store.appendEvent(company).created, true);
  } finally { storage.cleanup(); }
});

// The client on a fake box, through the server's routes.
async function withBox() {
  const mail = fakeMail();
  const f = await fixture({ email: { factory: mail.factory } });
  const post = (path: string, body: unknown) => f.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  // Anna is in the directory.
  await post('/api/events', event({ kind: 'contact_change', payload: { ref: { type: 'person', id: randomUUID() }, data: { contact: { op: 'create', name: 'Анна', emails: ['anna@client.example'] } } } }));
  assert.equal((await post('/api/email/accounts', { ...account, password: 'app-pass' })).status, 201);
  await waitFor(() => mail.boxes.length === 1);
  return { mail, f, post };
}
const letters = (f: Awaited<ReturnType<typeof fixture>>) => f.store.listEvents({ limit: 200 }).events.filter((item) => item.source === 'email');
const actionOf = (f: Awaited<ReturnType<typeof fixture>>, id: string) => f.store.actions.get(`${id}`) ?? f.store.actions.recent(20).find((item) => item.source_event === id);

test('a box: known letters written once, unknown ones counted, a reply goes «Re:» in the thread and its copy is not a second letter', async () => {
  const { mail, f, post } = await withBox();
  try {
    const box = mail.last();
    await waitFor(() => f.store.status.get(account.key)?.state === 'ok');
    box.put('inbox', { messageId: '<m1@client.example>', text: 'Нужен роутер' });
    box.put('inbox', { messageId: '<spam@shop.example>', from: { address: 'news@shop.example', name: 'Shop' } });
    await waitFor(() => letters(f).length === 1);
    const client = (f as unknown as { store: unknown }).store; void client;
    const accounts = await (await f.request('/api/email/accounts')).json() as { accounts: { key: string; password?: string; unknown: { address: string }[] }[] };
    assert.equal(accounts.accounts[0]!.password, undefined, 'never the password');
    assert.deepEqual(accounts.accounts[0]!.unknown.map((item) => item.address), ['news@shop.example']);
    const incoming = letters(f)[0]!;
    // The owner answers from the chat: the reply chat carries the subject and the letter.
    const chat = chatOf(incoming);
    assert.deepEqual([chat.account, chat.chat_id, chat.subject], [account.key, 'anna@client.example', 'Заявка']);
    const reply = event({ payload: { text: 'Завтра в 10', data: { outbound: outboundData(chat, null, {}) } } });
    assert.deepEqual((reply.payload.data!.outbound as Record<string, unknown>).subject, 'Re: Заявка');
    assert.equal((await post('/api/events', reply)).status, 201);
    await waitFor(() => box.sent.length === 1, 3000);
    assert.deepEqual(box.sent[0], { from: 'me@box.example', to: 'anna@client.example', subject: 'Re: Заявка', text: 'Завтра в 10', inReplyTo: '<m1@client.example>' });
    await waitFor(() => actionOf(f, reply.id)?.status === 'done', 3000);
    // The copy in «Отправленные» is read back: not a second letter. A letter answering mine from a new address is kept.
    box.put('inbox', { messageId: '<m3@x.example>', from: { address: 'boss@client.example', name: 'Босс' }, inReplyTo: '<sent1@box.example>', text: 'Подтверждаю' });
    await waitFor(() => letters(f).length === 2);
    const second = letters(f).find((item) => item.payload.text === 'Подтверждаю')!;
    assert.equal(second.author, 'contact:email:boss@client.example');
    assert.equal(letters(f).filter((item) => item.author === 'me').length, 0, 'the sent copy is not written again');
  } finally { await f.stop(); }
});

test('a box that refuses the login says so on «Система»; it can be removed', async () => {
  const mail = fakeMail();
  mail.failNext(true);
  const f = await fixture({ email: { factory: mail.factory } });
  try {
    const post = (body: unknown) => f.request('/api/email/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post({ ...account, imap_host: '' })).status, 400);
    assert.equal((await post(account)).status, 201);
    await waitFor(() => f.store.status.get(account.key)?.state === 'login_required');
    assert.match(f.store.status.get(account.key)!.detail ?? '', /логин или пароль/);
    assert.equal((await f.request(`/api/email/accounts/${account.key}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual(((await (await f.request('/api/email/accounts')).json()) as { accounts: unknown[] }).accounts, []);
  } finally { await f.stop(); }
});

test('the client side: a letter\'s chat, conversation, head and subject; addresses with marks; where a letter can go', () => {
  const incoming = mailEvent(letter(), account);
  assert.equal(conversationOf(incoming), 'mail:anna@client.example');
  const same = chatOf(incoming);
  const otherBox = { ...same, account: 'email_aaaa1111', message_id: undefined, subject: undefined };
  assert.equal(outboundData(same, { event: incoming }, {}).in_reply_to, same.message_id);
  const switched = outboundData(otherBox, { event: incoming }, {}, { subject: 'Другая тема' });
  assert.equal(switched.in_reply_to, undefined);
  assert.equal(switched.subject, 'Другая тема');
  assert.equal(sourceKey(incoming), 'email');
  assert.equal(messengerLabel(incoming).head, 'Почта · Анна <anna@client.example> · «Заявка на роутер»');
  assert.equal(mailSubject({ subject: 'Re: Заявка' }), 'Re: Заявка', 'never «Re: Re:»');
  assert.equal(mailSubject({}, ' Счёт за декабрь '), 'Счёт за декабрь');
  assert.equal(mailSubject({}), 'Без темы');
  assert.equal(needsSubject([{ account: account.key, chat_id: 'a@b.example' }]), true);
  assert.equal(needsSubject([{ account: account.key, chat_id: 'a@b.example', subject: 'x' }]), false);
  assert.deepEqual(emailEntries(['A@x.example', 'a@x.example', 'b@x.example'], { 'a@x.example': 'рабочий' }), [{ address: 'a@x.example', label: 'рабочий' }, { address: 'b@x.example', label: '' }]);
  assert.deepEqual(emailChange([{ address: 'a@x.example', label: ' личный ' }, { address: 'b@x.example', label: '' }]), { emails: ['a@x.example', 'b@x.example'], email_labels: { 'a@x.example': 'личный' } });
  const company = { id: 'c1', title: 'ООО Ромашка', status: 'active', emails: ['buh@romashka.example', 'anna@client.example'], emailLabels: { 'buh@romashka.example': 'бухгалтерия' } };
  const person = { emails: ['anna@client.example'], emailLabels: { 'anna@client.example': 'рабочий' }, roles: [{ counterparty: 'c1', title: 'менеджер' }] };
  const targets = emailTargets(person, [company]);
  assert.deepEqual(targets.map(targetText), ['anna@client.example · рабочий', 'ООО Ромашка · бухгалтерия']);
  const boxes = [{ key: 'email_aaaa1111' }, { key: account.key }];
  assert.equal(boxFor('anna@client.example', [{ key: 'mail:anna@client.example', views: [{ event: incoming }] }], boxes), account.key);
  assert.equal(boxFor('new@x.example', [], boxes), 'email_aaaa1111');
  const [folded] = foldPeople([event({ kind: 'contact_change', payload: { ref: { type: 'person', id: 'p1' }, data: { contact: { op: 'create', name: 'Анна', emails: ['Anna@Client.example'] } } } })]);
  assert.ok(folded.points.includes('mail:anna@client.example'));
  assert.deepEqual(boxDefaults('me@gmail.com').imap_host, 'imap.gmail.com');
  assert.deepEqual(boxDefaults('me@naserwis.example').smtp_host, 'smtp.naserwis.example');
});

test('the client alone: the copy of my reply in «Отправленные» is not a second letter; my letter from another program is mine; a restart reads only what is new', async () => {
  const { EmailClient } = await import('../src/email/client.ts');
  const { LiveFeed } = await import('../src/server/live.ts');
  const storage = temporaryStore();
  const dir = mkdtempSync(join(tmpdir(), 'stream-mailstate-'));
  const mail = fakeMail();
  try {
    const { store } = storage;
    store.appendEvent(event({ kind: 'contact_change', payload: { ref: { type: 'person', id: randomUUID() }, data: { contact: { op: 'create', name: 'Анна', emails: ['anna@client.example'] } } } }));
    const client = new EmailClient({ account, store, live: new LiveFeed(), factory: mail.factory, dir, retryMs: 10 });
    client.start();
    await waitFor(() => store.status.get(account.key)?.state === 'ok');
    const box = mail.last();
    box.put('inbox', { messageId: '<m1@client.example>' });
    const reply = event({ payload: { text: 'Ок', data: { outbound: { connector: account.key, chat_id: 'anna@client.example', subject: 'Re: Заявка', in_reply_to: '<m1@client.example>' } } } });
    store.appendEvent(reply);
    await waitFor(() => box.sent.length === 1, 3000);
    box.put('sent', { messageId: '<other@box.example>', folder: 'sent', from: { address: 'me@box.example', name: '' }, to: ['anna@client.example'], text: 'С телефона' });
    await client.poll();
    const mails = () => store.listEvents({ limit: 100 }).events.filter((item) => item.source === 'email');
    assert.deepEqual(mails().map((item) => [item.author, item.payload.text]).sort(), [['contact:email:anna@client.example', 'Добрый день'], ['me', 'С телефона']]);
    client.stop();
    // A new connection (a restart): the same letters are not read again; a new one is.
    const again = new EmailClient({ account, store, live: new LiveFeed(), factory: mail.factory, dir, retryMs: 10 });
    again.start();
    await waitFor(() => mail.boxes.length === 2);
    const next = mail.last();
    next.folders = { inbox: [...box.folders.inbox], sent: [...box.folders.sent] };
    next.put('inbox', { messageId: '<m4@client.example>', text: 'Ещё вопрос' });
    await again.poll();
    assert.equal(mails().length, 3);
    again.stop();
  } finally { storage.cleanup(); rmSync(dir, { recursive: true, force: true }); }
});
