// The address book in the left panel (docs/plans/2026-11-21-workspace-redesign-design.md): pinned chats
// («Избранные», folded), the directory's people by latest message with their company, searched by name, company, job,
// address, e-mail or number; each knows its latest conversation over any of its points. A search also finds
// conversations by name or number (since 2026-11-22, when the queue left the panel). A tap opens that conversation in
// the centre and the person's card on the right (drawer.js). The list shows a page at a time. contactList is pure.
import { conversationParty } from './cardtalk.js';
import { contactName, contactWork } from './contactacts.js';

const PAGE = 60; // an imported address book holds thousands
const digits = (text) => String(text).replace(/\D/g, '');
const plain = (text) => String(text ?? '').toLowerCase().replaceAll('ё', 'е');

// [{ id, name, work, phone, key, last }] — `key` / `last`: the latest conversation of the person, or null.
export function contactList(people, conversations, query = '', counterparties = []) {
  const wanted = plain(query).trim();
  const words = wanted.split(/\s+/).filter(Boolean);
  const number = /^[+\d ()./-]+$/.test(wanted) ? digits(wanted) : '';
  const matches = (person) => {
    const text = plain([contactName(person, counterparties), person.name, contactWork(person, counterparties), ...(person.addresses ?? []), ...(person.emails ?? [])].join(' '));
    return words.every((word) => text.includes(word))
      || (number.length >= 3 && person.points.some((point) => digits(point).includes(number)));
  };
  const latest = new Map(); // point -> the newest conversation for it
  for (const item of conversations) {
    const party = conversationParty(item) ?? item.key;
    const known = latest.get(party);
    if (!known || String(item.last ?? '') > String(known.last ?? '')) latest.set(party, item);
  }
  return people
    .filter((person) => person.status !== 'deleted')
    .filter((person) => !wanted || matches(person))
    .map((person) => {
      const chat = person.points.map((point) => latest.get(point)).filter(Boolean)
        .sort((a, b) => String(b.last ?? '').localeCompare(String(a.last ?? '')))[0] ?? null;
      const phone = person.points.find((point) => point.startsWith('tel:'))?.slice(4) ?? null;
      return { id: person.id, name: contactName(person, counterparties), work: contactWork(person, counterparties), phone, key: chat?.key ?? null, last: chat?.last ?? null };
    })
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
export function contactsNodes({ people, conversations, counterparties = [], state, onOpen, pinned = [], search: findConversations = () => [], onConversation = () => {} }) {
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
    const chats = query ? findConversations(query) : [];
    const shown = state.shown ?? PAGE;
    const contacts = list.slice(0, shown).map((contact) => {
      const row = element('button', 'drawer-contact contact-row');
      row.type = 'button';
      row.append(element('span', 'drawer-title', contact.name),
        ...(contact.work ? [element('span', 'contact-work', contact.work)] : []),
        element('span', 'drawer-count', [contact.phone, age(contact.last)].filter(Boolean).join(' · ')));
      row.onclick = () => onOpen(contact);
      return row;
    });
    if (list.length > shown) {
      const more = element('button', 'link-button contacts-more', `Ещё ${list.length - shown}`);
      more.type = 'button';
      more.onclick = () => { state.shown = shown + PAGE * 2; draw(); };
      contacts.push(more);
    }
    const found = chats.length ? [element('h3', 'drawer-section', 'Чаты'), ...chats.map((item) => conversationRow(item, () => onConversation(item.key)))] : [];
    const empty = list.length || chats.length ? [] : [element('p', 'drawer-empty', query ? 'Никого не нашлось по имени или номеру' : 'Контактов нет — они появятся из чатов или из Google Контактов: ⋮ → Система')];
    rows.replaceChildren(...(chats.length && list.length ? [element('h3', 'drawer-section', 'Контакты')] : []), ...contacts, ...found, ...empty);
    favourites.hidden = !pinned.length || Boolean(query);
  };
  search.oninput = () => { state.query = search.value; state.shown = PAGE; draw(); };
  draw();
  return [favourites, search, rows];
}
