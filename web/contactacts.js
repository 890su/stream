// A contact as the address book shows it: the company and job (Google copies and counterparties; a company the name
// already carries is not repeated), the accounts a number can be written to first, the contact's chats. All pure; the
// card's icons are reachicons.js.
import { CHANNELS } from './channels.js';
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
  // Else the name the person set in Telegram, found by the number (owner, 2026-12-15): shown, never written by itself.
  return (unnamed && (jobs(person, counterparties).find((job) => job.company)?.company || person.telegramMatches?.find((m) => m.name)?.name)) || person.name;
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
