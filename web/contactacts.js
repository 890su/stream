// A contact as the address book shows it and the ways to reach them: the company and job (Google copies and
// counterparties; a company the name already carries is not repeated), a call and a first message per number, and
// the chats the contact already has. `contactName`, `contactWork`, `reachOptions` and `numberAccounts` are pure.
import { emailTargets, targetText, boxFor, mailChat } from './emailtargets.js';
import { mailboxes } from './mailbox.js';
import { CHANNELS, accountInfo, channelBadge } from './channels.js';
import { accountTitle } from './tgbubble.js';
import { chatOwners, jobsOf } from './contactlinks.js';

const jobs = (person, counterparties) => {
  const byId = new Map(counterparties.map((item) => [item.id, item.title]));
  return [
    ...jobsOf(person).map(({ name, title }) => ({ company: name ?? '', title: title ?? '' })),
    ...(person.roles ?? []).filter((role) => byId.has(role.counterparty)).map((role) => ({ company: byId.get(role.counterparty), title: role.title ?? '' })),
  ];
};

// The name to show: a contact Google knows only by a company arrived named by its number — the company names it.
export function contactName(person, counterparties = []) {
  const unnamed = person.name === 'Без имени' || [...(person.phones ?? []), ...(person.emails ?? [])].includes(person.name);
  return (unnamed && jobs(person, counterparties).find((job) => job.company)?.company) || person.name;
}

const words = (text) => ` ${String(text).toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

// «Компания — должность», comma between several. The owner's Google names carry «Организация, Адрес» in the surname
// (2026-12-03), so a company standing in the name as whole words is left out.
export function contactWork(person, counterparties = []) {
  const name = words(contactName(person, counterparties));
  const lines = jobs(person, counterparties).map(({ company, title }) => [name.includes(words(company)) ? '' : company, title].filter(Boolean).join(' — '));
  return [...new Set(lines.filter(Boolean))].join(', ');
}

// The accounts a number can be written to first: SMS (the phone), and with a country code — Viber and WhatsApp.
export const numberAccounts = (number) => ['sms', ...(number.startsWith('+') ? [...CHANNELS.map((item) => item.key).filter((key) => key.startsWith('whatsapp_')), 'viber'] : [])];

// { numbers: [{ number, chats — to write to first }], conversations — the contact's existing ones, the newest first }.
export function reachOptions(person, conversations, counterparties = [], people = [person]) {
  const title = contactName(person, counterparties);
  const numbers = person.points.filter((point) => point.startsWith('tel:')).map((point) => point.slice(4))
    .map((number) => ({ number, chats: numberAccounts(number).map((account) => ({ key: `${account}|${number}`, account, chat_id: number, title, group: false })) }));
  const owners = chatOwners(people.length ? people : [person]);
  const known = conversations.filter((item) => !item.group && owners.get(item.key)?.id === person.id)
    .sort((a, b) => String(b.last ?? '').localeCompare(String(a.last ?? '')));
  return { numbers, conversations: known };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chip(tag, info, text, label) {
  const node = element(tag, 'chip reach-chip');
  node.append(channelBadge(info, undefined, 18), element('span', '', text));
  node.setAttribute('aria-label', label);
  return node;
}

// The block on top of the person card. ctx: { conversations, counterparties, openChat(key), writeTo(chat) }.
export function contactActions(person, ctx) {
  const reach = reachOptions(person, ctx.conversations ?? [], ctx.counterparties, ctx.people);
  const nodes = [];
  for (const { number, chats } of reach.numbers) {
    const chips = element('div', 'chips reach-chips');
    const call = chip('a', { key: 'phone', glyph: 'call' }, 'Позвонить', `Позвонить ${number}`);
    call.href = `tel:${number}`;
    chips.append(call, ...chats.map((item) => {
      const name = accountTitle(item.account);
      const node = chip('button', accountInfo(item.account), name, `Написать ${number}: ${name}`);
      node.type = 'button';
      node.onclick = () => ctx.writeTo?.(item);
      return node;
    }));
    const row = element('div', 'person-phone');
    row.append(element('strong', 'person-number', number), chips);
    nodes.push(row);
  }
  // Letters (CONCEPT.md §8.5): the person's addresses and those of their companies, each with its mark.
  const targets = emailTargets(person, ctx.counterparties ?? []);
  if (targets.length) {
    const chips = element('div', 'chips reach-chips');
    for (const target of targets) {
      const node = chip('button', { key: 'email', glyph: 'mail' }, targetText(target), `Написать письмо: ${target.address}${target.company ? ` (${target.company})` : ''}`);
      node.type = 'button';
      node.title = target.address;
      node.onclick = () => {
        const account = boxFor(target.address, ctx.conversations ?? [], mailboxes()); // read now: the list may come after the card
        if (!account) { ctx.notify?.('Сначала добавьте почтовый ящик на экране «Система»'); return; }
        ctx.writeTo?.(mailChat(target, account, target.company ? `${target.company} · ${target.label || target.address}` : contactName(person, ctx.counterparties)));
      };
      chips.append(node);
    }
    chips.className = 'person-mail';
    nodes.push(element('h4', 'person-label', 'Почта'), chips);
  }
  if (reach.conversations.length) nodes.push(element('h4', 'person-label', 'Чаты'));
  for (const item of reach.conversations) {
    const open = element('button', 'link-button card-link', `Открыть чат: ${item.title}`);
    open.type = 'button';
    open.onclick = () => ctx.openChat?.(item.key);
    nodes.push(open);
  }
  return nodes;
}
