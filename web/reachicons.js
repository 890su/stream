// The ways to reach a person as icons without captions (owner, 2026-12-15): one row per number — a call, SMS, WhatsApp,
// Viber, and Telegram when its account matched the number — then Telegram not tied to a number, then the mail addresses.
// The account's PL/BY mark sits on the icon; the full name and the number are the tooltip and the accessible name. An
// icon of a channel the conversation already uses is marked. A Telegram account found by the number in the background
// (`known`, src/contacts/lookup.ts) stands in its row too; a number WhatsApp said it does not know has a pale icon. `reachRows` is pure (tested in node); `reachIcons` builds DOM.
import { chatOwners } from './contactlinks.js';
import { numberAccounts } from './contactacts.js';
import { replyChats } from './peoplerow.js';
import { accountInfo, channelIcon, lookOf, channelLooks } from './channels.js';
import { accountTitle } from './tgbubble.js';
import { emailTargets, targetText, boxFor, mailChat } from './emailtargets.js';
import { mailboxes } from './mailbox.js';

const digits = (text) => String(text ?? '').replace(/\D/g, '');
const telegram = (account) => accountInfo(account).glyph === 'telegram';
// One channel to one address, whatever way the number is written.
const routeId = (chat) => `${chat.account}|${digits(chat.chat_id) || chat.chat_id}`;

// { rows: [{ number | null, title, items: [{ kind: 'call', number } | { kind: 'write', chat, used } | { kind: 'telegram', id } | { kind: 'tasks', user, used }] }] }.
// A person not in the directory yet (`virtual`) owns its own points.
export function reachRows(person, { conversations = [], people = [], known = [], lookups = {} } = {}) {
  const owners = chatOwners(people.length ? people : [person]);
  const own = (key) => (person.virtual ? (person.points ?? []).includes(key) : owners.get(key)?.id === person.id);
  const mine = conversations.filter((c) => !c.group && (own(c.key) || c.parts?.some((part) => own(part.key))));
  const chats = new Map(); // routeId → the newest chat of a conversation
  for (const conversation of mine) for (const chat of [conversation, ...(conversation.parts ?? [])].flatMap(replyChats)) {
    if (chat.group || chat.account === 'call') continue;
    const id = routeId(chat);
    if (!chats.has(id) || String(chat.last) > String(chats.get(id).last)) chats.set(id, chat);
  }
  // Telegram chats known without a conversation yet: found by the number, or written to from elsewhere.
  for (const chat of known) {
    if (chat.group || !telegram(chat.account) || !own('tg:' + chat.chat_id)) continue;
    if (chats.has(routeId(chat))) { if (chat.phone) chats.set(routeId(chat), { ...chats.get(routeId(chat)), phone: chat.phone }); continue; }
    if (!mine.some((c) => c.key === 'tg:' + chat.chat_id)) chats.set(routeId(chat), { ...chat, fresh: true });
  }
  const without = new Set(lookups.without_whatsapp ?? []);
  const placed = new Set();
  const write = (chat) => {
    placed.add(routeId(chat));
    const have = chats.get(routeId(chat));
    const used = Boolean(have && !have.fresh);
    const absent = !used && String(chat.account).startsWith('whatsapp_') && without.has(chat.chat_id);
    return { kind: 'write', chat: have ?? chat, used, ...(absent ? { absent } : {}) };
  };
  const matches = person.telegramMatches ?? [];
  const rows = [];
  for (const point of person.points ?? []) {
    if (!point.startsWith('tel:') || !own(point)) continue;
    const number = point.slice(4);
    const items = [{ kind: 'call', number }];
    for (const account of numberAccounts(number)) items.push(write({ key: `${account}|${number}`, account, chat_id: number, title: person.name, group: false }));
    // Chats by this number another way (WhatsApp without «+», say) and Telegram whose account matched it.
    for (const chat of chats.values()) {
      if (placed.has(routeId(chat))) continue;
      const tg = telegram(chat.account) && (digits(chat.phone) === digits(number) || matches.some((m) => m.key === 'tg:' + chat.chat_id && digits(m.phone) === digits(number)));
      if (tg || (!telegram(chat.account) && !String(chat.account).startsWith('email_') && digits(chat.chat_id) === digits(number))) items.push(write(chat));
    }
    rows.push({ number, title: number, items });
  }
  // Telegram of no number: the chats, and an id with no chat yet.
  const tg = [...chats.values()].filter((chat) => telegram(chat.account) && !placed.has(routeId(chat))).map(write);
  const chatted = new Set(tg.map((item) => String(item.chat.chat_id)));
  const ids = [...new Set([...(person.telegram ?? []), ...(person.points ?? []).filter((p) => p.startsWith('tg:') && own(p)).map((p) => p.slice(3))])];
  for (const id of ids) if (!chatted.has(String(id)) && ![...placed].some((key) => key.endsWith('|' + id))) tg.push({ kind: 'telegram', id });
  if (tg.length) rows.push({ number: null, title: 'Telegram', items: tg });
  // Whatever else the conversation went by (a Viber chat known only by its name).
  const rest = [...chats.values()].filter((chat) => !placed.has(routeId(chat)) && !String(chat.account).startsWith('email_')).map(write);
  if (rest.length) rows.push({ number: null, title: 'Другие каналы', items: rest });
  // The tasks app (project app stage 3): their comments in my tasks and my answers, one conversation `user:<id>`.
  if (person.user) rows.push({ number: null, title: 'Задачи', items: [{ kind: 'tasks', user: person.user, used: conversations.some((c) => c.key === `user:${person.user}` || c.parts?.some((part) => part.key === `user:${person.user}`)) }] });
  return { rows };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(tag, info, label, used) {
  const node = element(tag, 'reach-icon' + (used ? ' used' : ''));
  const look = lookOf(info, channelLooks());
  node.append(channelIcon(look, 32));
  if (look.label) node.append(element('span', 'reach-mark', look.label));
  node.setAttribute('aria-label', label + (used ? ' · есть переписка' : ''));
  node.title = label + (used ? ' · есть переписка' : '');
  if (tag === 'button') node.type = 'button';
  return node;
}

// ctx: { conversations, people, counterparties, writeTo(chat), notify }.
export function reachIcons(person, ctx) {
  const nodes = [];
  for (const row of reachRows(person, ctx).rows) {
    const line = element('div', 'person-phone');
    const icons = element('div', 'reach-icons');
    for (const item of row.items) {
      if (item.kind === 'call') {
        const call = icon('a', { key: 'phone', glyph: 'call' }, `Позвонить ${item.number}`);
        call.href = `tel:${item.number}`;
        icons.append(call);
      } else if (item.kind === 'telegram') {
        const node = icon('button', { key: 'telegram', glyph: 'telegram' }, `Telegram ID ${item.id}`);
        node.classList.add('idle');
        node.onclick = () => ctx.notify?.('Переписки в Telegram ещё нет: напишите ему из Telegram, и чат появится здесь');
        icons.append(node);
      } else if (item.kind === 'tasks') {
        const node = icon('button', { key: 'tasks', glyph: 'tasks' }, 'Задачи · переписка в приложении', item.used);
        if (!item.used) node.classList.add('idle');
        node.onclick = () => (item.used && ctx.openChat ? ctx.openChat(`user:${item.user}`) : ctx.notify?.('Переписки в «Задачах» ещё нет: напишите в задаче, которую он видит'));
        icons.append(node);
      } else {
        const name = item.chat.account === 'sms' ? 'SMS' : accountTitle(item.chat.account);
        const node = icon('button', accountInfo(item.chat.account), `${name} · ${item.chat.chat_id}${item.absent ? ' · нет WhatsApp' : ''}`, item.used);
        if (item.absent) node.classList.add('idle');
        node.onclick = () => ctx.writeTo?.(item.chat);
        icons.append(node);
      }
    }
    line.append(element('strong', 'person-number', row.title), icons);
    nodes.push(line);
  }
  // Letters (CONCEPT.md §8.5): the person's addresses and those of their companies, each with its mark.
  for (const target of emailTargets(person, ctx.counterparties ?? [])) {
    const line = element('div', 'person-phone');
    const icons = element('div', 'reach-icons');
    const node = icon('button', { key: 'email', glyph: 'mail' }, `Написать письмо: ${target.address}${target.company ? ` (${target.company})` : ''}`);
    node.onclick = () => {
      const account = boxFor(target.address, ctx.conversations ?? [], mailboxes()); // read now: the list may come after the card
      if (!account) { ctx.notify?.('Сначала добавьте почтовый ящик на экране «Система»'); return; }
      ctx.writeTo?.(mailChat(target, account, target.company ? `${target.company} · ${target.label || target.address}` : person.name));
    };
    icons.append(node);
    line.append(element('strong', 'person-number', targetText(target)), icons);
    nodes.push(line);
  }
  return nodes;
}
