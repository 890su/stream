import assert from 'node:assert/strict';
import { test } from 'node:test';

// The task card's recipient wiring (web/cardpick.js) against a fake composer. Names and chats are made up.
(globalThis as any).document = { hidden: false, addEventListener() {}, querySelector: () => ({ addEventListener() {} }) };
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
const { setupCardTalk } = await import('../web/cardpick.js');

const ANNA = 'tel:+48600100200';
const anna = { key: 'viber|+48600100200', account: 'viber', chat_id: '+48600100200', title: 'Анна', group: false };
const stranger = { key: 'tg:900', account: 'telegram_by', title: 'Чужой' };
const view = { id: 'e1', event: { id: 'e1', ts: '2026-11-30T10:00:00Z', kind: 'message', payload: { data: { viber: { phone: '+48600100200', chat: 'Анна' } } } } };
const conversations = [{ key: ANNA, title: 'Анна', views: [view] }];

function setup(chatOf: (party: string) => unknown) {
  const calls: string[] = [];
  let recipient: any = null;
  let pick: any = null;
  const composer = {
    onRecipient: (fn: any) => { pick = fn; },
    recipient: () => recipient,
    choose: (chat: any) => { calls.push(`choose:${chat?.key ?? null}`); recipient = chat; },
    chat: (chat: any) => { calls.push(`chat:${chat?.key ?? null}`); recipient = chat; },
    chooseMany: () => {}, dropDefault: () => { calls.push('dropDefault'); }, dropReply: () => {},
    hint: (value: string) => { calls.push(`hint:${value}`); },
    queue: async (entry: any) => { calls.push(`read:${entry.event.payload.ref.id}`); }, reply: () => {},
  };
  let card: any;
  const result = () => ({ talk: { scope: 'task', chosen: [], party: null, channels: {} }, order: [ANNA], chats: [], hint: 'COMMENT',
    parties: [ANNA], chatOf, name: () => 'Анна', conversation: null, comments: true });
  const redraw = () => card.apply(result());
  card = setupCardTalk({ composer, notify: () => {}, conversations: () => conversations, taskId: () => 't1', redraw, showTalk: redraw });
  card.reset();
  card.enter();
  card.apply(result());
  calls.length = 0;
  return { card, composer, calls, pick: (chat: any) => { recipient = chat; pick(chat); }, hintNow: () => calls.filter((c) => c.startsWith('hint:')).at(-1) };
}

test('the comment option clears an outside pick from «связь» and the hint falls back to the comment', () => {
  const { card, composer, calls, pick, hintNow } = setup((party) => (party === ANNA ? anna : null));
  pick(stranger);
  assert.equal(composer.recipient()?.key, 'tg:900');
  assert.match(hintNow() ?? '', /Чужой/);
  const comment = card.recipients().find((option: any) => option.label.includes('омментарий'));
  calls.length = 0;
  comment.choose();
  assert.equal(composer.recipient(), null, 'the draft no longer goes to the stranger');
  assert.ok(calls.indexOf('choose:null') >= 0);
  assert.equal(hintNow(), 'hint:COMMENT');
});

test('a task person without a reachable chat picked in «связь» stays the recipient, hint and send agree', () => {
  const { composer, pick, hintNow } = setup(() => null);
  pick(anna);
  assert.equal(composer.recipient()?.key, anna.key);
  assert.match(hintNow() ?? '', /Анна/);
  assert.notEqual(hintNow(), 'hint:COMMENT');
});

test('an option with a chat still chooses that chat', () => {
  const { card, composer, calls } = setup((party) => (party === ANNA ? anna : null));
  const option = card.recipients().find((item: any) => item.label.includes('Анна'));
  option.choose();
  assert.ok(calls.includes(`choose:${anna.key}`));
  assert.equal(composer.recipient()?.key, anna.key);
});

test('only the rendered task chat marks incoming messages, not the folded overview or a hidden page', () => {
  const { card, calls } = setup(() => anna);
  const shown = { id: 'actual', event: { kind: 'text', author: 'contact:example', ts: '2026-12-28T10:00:00Z', payload: { data: { telegram: { account: 'pl', chat_id: '7' } } } } };
  const conversation = { views: [shown], queue: { pending: [] } };
  const result = { talk: { scope: 'chat' }, order: [], chats: [], hint: 'COMMENT', conversation, parties: [], comments: false };
  card.apply(result);
  assert.ok(!calls.includes('read:actual'));
  (globalThis as any).document.hidden = true;
  card.apply({ ...result, readable: { conversation, views: [shown] } });
  assert.ok(!calls.includes('read:actual'));
  (globalThis as any).document.hidden = false;
  card.apply({ ...result, readable: { conversation, views: [shown] } });
  card.apply({ ...result, readable: { conversation, views: [shown] } });
  assert.equal(calls.filter(item => item === 'read:actual').length, 1);
});
