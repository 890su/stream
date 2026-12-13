// The address book in the left panel (docs/plans/2026-11-21-workspace-redesign-design.md): pinned chats
// («Избранные», folded), then the directory's people and everyone else I have a private chat or calls with (2026-12-03),
// by latest message, with their company; searched by name, company, job, address, e-mail or number; each knows its
// latest conversation over any of its points. A search also finds the remaining conversations (groups) by name. A tap
// opens that conversation in the centre and a person's card on the right (drawer.js). The list shows a page at a time
// and takes the next one when its end comes into view. contactList is pure.
import { conversationParty } from './cardtalk.js';
import { contactName, contactWork } from './contactacts.js';
import { chatOwners, sourceCards } from './contactlinks.js';

const PAGE = 60; // an imported address book holds thousands
const digits = (text) => String(text).replace(/\D/g, '');
const plain = (text) => String(text ?? '').toLowerCase().replaceAll('ё', 'е');

// Someone to list without an address book record: a private chat or a number — not a group, my notes or a task.
const correspondent = (item) => !item.group && /^(?:tg:(?!-)|tel:|viber:|wa:)/.test(item.key);

// [{ id, name, work, phone, key, last }] — `key` / `last`: the latest conversation of the person, or null; `id` is null
// for a correspondent the address book does not have.
export function contactList(people, conversations, query = '', counterparties = []) {
  const wanted = plain(query).trim();
  const words = wanted.split(/\s+/).filter(Boolean);
  const number = /^[+\d ()./-]+$/.test(wanted) ? digits(wanted) : '';
  const matches = (parts, points) => {
    const text = plain(parts.join(' '));
    return words.every((word) => text.includes(word))
      || (number.length >= 3 && points.some((point) => digits(point).includes(number)));
  };
  const owners = chatOwners(people);
  const latest = new Map(); // contact -> the newest unambiguous or explicitly bound conversation
  for (const item of conversations) {
    const owner = !item.group && owners.get(item.key);
    if (!owner) continue;
    const known = latest.get(owner.id);
    if (!known || String(item.last ?? '') > String(known.last ?? '')) latest.set(owner.id, item);
  }
  const active = people.filter((person) => person.status !== 'deleted');
  const known = new Set([...owners].filter(([, p]) => p).map(([key]) => key));
  const others = conversations
    .filter((item) => correspondent(item) && !known.has(item.key) && !known.has(conversationParty(item)))
    .filter((item) => !wanted || matches([item.title], item.key.startsWith('tel:') ? [item.key] : []))
    .map((item) => ({ id: null, name: item.title, work: '', phone: item.key.startsWith('tel:') ? item.key.slice(4) : null, key: item.key, last: item.last ?? null }));
  return active
    .filter((person) => !wanted || matches([contactName(person, counterparties), ...sourceCards(person).map((part) => part.name), contactWork(person, counterparties), ...(person.addresses ?? []), ...(person.emails ?? [])], person.points))
    .map((person) => {
      const chat = latest.get(person.id);
      const phone = person.points.find((point) => point.startsWith('tel:'))?.slice(4) ?? null;
      return { id: person.id, name: contactName(person, counterparties), work: contactWork(person, counterparties), phone, key: chat?.key ?? null, last: chat?.last ?? null };
    })
    .concat(others)
    .sort((a, b) => String(b.last ?? '').localeCompare(String(a.last ?? '')) || a.name.localeCompare(b.name, 'ru'));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function age(ts) {
  if (!ts) return 'нет сообщений';
  const days = Math.floor((Date.now() - Date.parse(ts)) / 86_400_000);
  return days <= 0 ? 'сегодня' : `${days} дн. назад`;
}

// Reused inside organizations: opening a row keeps the existing chat/person-card behavior.
export function contactRow(contact, onOpen) {
  const row = element('button', 'drawer-contact contact-row');
  row.type = 'button';
  row.dataset.contact = contact.id ?? contact.key;
  row.append(element('span', 'drawer-title', contact.name),
    ...(contact.work ? [element('span', 'contact-work', contact.work)] : []),
    element('span', 'drawer-count', [contact.phone === contact.name ? null : contact.phone, age(contact.last)].filter(Boolean).join(' · ')));
  row.onclick = () => onOpen(contact);
  return row;
}

// The next page comes by itself when «Ещё» scrolls into view; a tap on it does the same.
function watchEnd(more) {
  if (typeof IntersectionObserver !== 'function') return;
  new IntersectionObserver((entries, observer) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    more.onclick();
  }).observe(more);
}

// A conversation row: its title and how long ago.
export function conversationRow({ title, last, preview }, onClick) {
  const row = element('button', 'drawer-contact');
  row.type = 'button';
  row.append(element('span', 'drawer-title', title), element('span', 'drawer-count', age(last)));
  if (preview) row.append(element('span', 'drawer-preview', preview));
  row.onclick = onClick;
  return row;
}

// The search field and the rows; `onOpen(contact)` on a tap. `state` keeps the query between redraws. `pinned` —
// [{ key, title, last }]; `search(query)` — conversations by name or number; `onConversation(key)` opens one.
export function contactsNodes({ people, conversations, counterparties = [], state, onOpen, onDuplicates, pinned = [], search: findConversations = () => [], onConversation = () => {} }) {
  const favourites = element('details', 'drawer-disclosure');
  favourites.open = state.favouritesOpen ?? false;
  favourites.addEventListener('toggle', () => { state.favouritesOpen = favourites.open; });
  favourites.append(element('summary', 'drawer-summary', 'Избранные'), ...pinned.map((item) => conversationRow(item, () => onConversation(item.key))));
  const search = element('input', 'view-search contacts-search');
  search.type = 'search';
  search.placeholder = 'Имя, фирма или номер';
  search.setAttribute('aria-label', 'Найти контакт по имени, фирме или номеру');
  search.value = state.query ?? '';
  const rows = element('div', 'contacts-rows');
  const draw = () => {
    const query = search.value.trim();
    const list = contactList(people, conversations, search.value, counterparties);
    const listed = new Set(list.map((contact) => contact.key));
    const chats = query ? findConversations(query).filter((item) => !listed.has(item.key)) : [];
    const shown = state.shown ?? PAGE;
    const contacts = list.slice(0, shown).map((contact) => contactRow(contact, onOpen));
    if (list.length > shown) {
      const more = element('button', 'link-button contacts-more', `Ещё ${list.length - shown}`);
      more.type = 'button';
      more.onclick = () => { state.shown = shown + PAGE * 2; draw(); };
      contacts.push(more);
      watchEnd(more);
    }
    const found = chats.length ? [element('h3', 'drawer-section', 'Чаты'), ...chats.map((item) => conversationRow(item, () => onConversation(item.key)))] : [];
    const empty = list.length || chats.length ? [] : [element('p', 'drawer-empty', query ? 'Никого не нашлось по имени или номеру' : 'Контактов нет — они появятся из чатов или из Google Контактов: ⋮ → Система')];
    const noBook = people.some((person) => person.google?.some((copy) => !copy.deleted)) ? []
      : [element('p', 'drawer-empty', 'Адресная книга Google не загружена — ищется только по переписке. ⋮ → Система → Google Календарь → «Подключить Google Контакты» (аккаунтов можно подключить сколько нужно).')];
    rows.replaceChildren(...noBook, ...(chats.length && list.length ? [element('h3', 'drawer-section', 'Контакты')] : []), ...contacts, ...found, ...empty);
    favourites.hidden = !pinned.length || Boolean(query);
  };
  search.oninput = () => { state.query = search.value; state.shown = PAGE; draw(); };
  draw();
  if (!onDuplicates) return [favourites, search, rows];
  const duplicates = element('button', 'link-button directory-duplicates', 'Возможные дубли');
  duplicates.type = 'button';
  duplicates.onclick = () => onDuplicates();
  return [favourites, search, duplicates, rows];
}
