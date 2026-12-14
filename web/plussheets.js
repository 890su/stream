// What «+» makes besides a task (plusmenu.js; owner, 2026-12-02): a project, a contact, a conversation. A conversation
// is picked among the existing ones and the directory, or begun with a typed number — that chat becomes the recipient
// of the next message; nothing is sent here. `contactDraft`, `typedNumber` and `chatChoices` are pure — tested in node.
import { popup } from './plusmenu.js';
import { KINDS, defaultSections } from './projects.js';
import { contactList, conversationRow } from './contactspanel.js';
import { personOf } from './contacts.js';
import { phoneNumber } from './parties.js';
import { accountInfo, channelBadge } from './channels.js';
import { numberAccounts } from './contactacts.js';
import { accountTitle } from './tgbubble.js';

const SHOWN = 12; // conversations offered before anything is typed

const line = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

// The `contact_change` create fields of a typed contact, or null without a name.
export function contactDraft(name, phone) {
  const title = line(name).slice(0, 120);
  if (!title) return null;
  const number = line(phone);
  return { op: 'create', name: title, ...(number ? { phones: [number] } : {}) };
}

// A typed phone number in one form, or null when the line is not a number.
export function typedNumber(query) {
  const text = line(query);
  if (!/^[+\d ()./-]+$/.test(text)) return null;
  const number = phoneNumber(text);
  return /^\+?\d{7,15}$/.test(number) ? number : null;
}

export { numberAccounts };

// { chats — existing conversations, the latest first; people — contacts with a number and no conversation yet;
//   fresh — chats to begin with the typed number }.
export function chatChoices(query, { conversations, people }) {
  const wanted = line(query).toLowerCase();
  const number = typedNumber(query);
  const digits = wanted.replace(/\D/g, '');
  const found = contactList(people, conversations, query);
  const byContact = new Set(wanted ? found.map((item) => item.key).filter(Boolean) : []);
  const chats = conversations
    .filter((item) => item.key !== 'me' && !item.key.startsWith('task:'))
    .filter((item) => !wanted || byContact.has(item.key) || item.title.toLowerCase().includes(wanted) || (digits.length >= 3 && item.key.replace(/\D/g, '').includes(digits)))
    .sort((a, b) => String(b.last ?? '').localeCompare(String(a.last ?? '')))
    .slice(0, wanted ? 30 : SHOWN);
  const without = wanted ? found.filter((item) => !item.key && item.phone && phoneNumber(item.phone) !== number) : []; // the typed number itself is offered above
  const known = number ? personOf(`tel:${number}`, people) : null;
  const fresh = number ? numberAccounts(number).map((account) => ({ key: `${account}|${number}`, account, chat_id: number, title: known?.name ?? number, group: false })) : [];
  return { chats, people: without, fresh };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function field(placeholder, { type = 'text', max = 120 } = {}) {
  const input = element('input', 'details-input');
  Object.assign(input, { type, placeholder, maxLength: max, autocomplete: 'off' });
  input.setAttribute('aria-label', placeholder);
  return input;
}

// A sheet at the bottom with a heading; gone from the page once closed.
function sheet(title) {
  const dialog = element('dialog', 'sheet plus-sheet');
  dialog.setAttribute('aria-label', title);
  const form = element('form', 'sheet-body plus-form');
  form.append(element('h2', 'task-add-heading', title));
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  const window_ = popup(dialog);
  return { form, show: window_.show, close: window_.close };
}

function actions(form, label, close) {
  const row = element('div', 'dialog-actions');
  const cancel = element('button', 'link-button', 'Отмена');
  cancel.type = 'button';
  cancel.onclick = () => close();
  const submit = element('button', 'primary', label);
  submit.type = 'submit';
  row.append(cancel, submit);
  form.append(row);
}

// deps: { conversations(), people(), createProject(id, change) → Promise, openProject(id), createPerson(id, change) →
//   Promise, openPerson(id), openConversation(key), writeTo(chat), notify(text) }
export function setupPlusSheets(deps) {
  function project() {
    const { form, show, close } = sheet('Новый проект');
    const title = field('Название проекта');
    let kind = 'stream';
    const kinds = element('div', 'chips');
    kinds.setAttribute('role', 'radiogroup');
    kinds.setAttribute('aria-label', 'Вид проекта');
    const draw = () => kinds.replaceChildren(...Object.entries(KINDS).map(([id, name]) => {
      const chip = element('button', `chip ${kind === id ? 'on' : 'suggest'}`, name);
      chip.type = 'button';
      chip.setAttribute('role', 'radio');
      chip.setAttribute('aria-checked', String(kind === id));
      chip.onclick = () => { kind = id; draw(); };
      return chip;
    }));
    draw();
    form.append(title, kinds, element('p', 'hint', '«Поток» — работа без конца; проект с результатом — с планом и следующим шагом.'));
    actions(form, 'Создать', close);
    let busy = false;
    form.onsubmit = async (event) => {
      event.preventDefault();
      const name = line(title.value);
      if (!name || busy) { title.focus(); return; }
      busy = true;
      const id = crypto.randomUUID();
      try { await deps.createProject(id, { op: 'create', status: 'active', title: name, kind, sections: defaultSections(kind) }); } catch (error) { busy = false; deps.notify(error.message); return; }
      await close();
      deps.openProject(id);
    };
    show();
    title.focus();
  }

  function contact() {
    const { form, show, close } = sheet('Новый контакт');
    const name = field('Имя');
    const phone = field('Телефон (+48…), можно пустым', { type: 'tel', max: 40 });
    const family = field('Фамилия');
    const email = field('Электронная почта', { type: 'email', max: 200 });
    const destination = element('label', 'profile-input', deps.profileLabels?.google_destination ?? 'Сохранить в');
    const select = element('select', 'details-input');
    select.append(new Option('По умолчанию', 'default'), new Option('Только в Stream', 'local'));
    destination.append(select);
    form.append(name, family, phone, email, destination);
    deps.googleAccounts?.().then(({ accounts }) => {
      const writable = accounts.filter((a) => a.writable);
      const primary = writable.find((a) => a.primary);
      const initial = select.value;
      select.replaceChildren(new Option('Только в Stream', 'local'));
      for (const a of writable) select.append(new Option(a.email + (a.primary ? ' · основной' : ''), a.email));
      select.value = initial === 'local' ? 'local' : primary?.email ?? 'local';
    }).catch(() => { select.options[0].text = 'По умолчанию при подключении'; });
    actions(form, 'Создать', close);
    let busy = false;
    form.onsubmit = async (event) => {
      event.preventDefault();
      const given = line(name.value), last = line(family.value);
      const full = [given, last].filter(Boolean).join(' ');
      if (full.length > 120) { deps.notify('Имя и фамилия вместе до 120 символов'); return; }
      const draft = contactDraft(full, phone.value);
      if (!draft || busy) { name.focus(); return; }
      busy = true;
      draft.profile = { given, family: last };
      if (email.value.trim()) draft.emails = [email.value.trim().toLowerCase()];
      if (select.value !== 'default') draft.google_destination = select.value === 'local' ? null : select.value;
      const known = draft.phones ? personOf(`tel:${phoneNumber(draft.phones[0])}`, deps.people()) : null;
      if (known) { await close(); deps.notify(`Этот номер уже у контакта «${known.name}»`); deps.openPerson(known.id); return; }
      const id = crypto.randomUUID();
      try { await deps.createPerson(id, draft); } catch (error) { busy = false; deps.notify(error.message); return; }
      await close();
      deps.openPerson(id);
    };
    show();
    name.focus();
  }

  function chat() {
    const { form, show, close } = sheet('Новый чат');
    const search = field('Имя или номер', { type: 'search', max: 60 });
    const rows = element('div', 'plus-chats');
    const cancel = element('div', 'dialog-actions');
    const done = element('button', 'link-button', 'Отмена');
    done.type = 'button';
    done.onclick = () => close();
    cancel.append(done);
    form.append(search, rows, cancel);
    const go = async (next) => { await close(); next(); };
    const plain = (title, sub, onClick) => {
      const row = element('button', 'drawer-contact');
      row.type = 'button';
      row.append(element('span', 'drawer-title', title), element('span', 'drawer-count', sub));
      row.onclick = onClick;
      return row;
    };
    const draw = () => {
      const choices = chatChoices(search.value, { conversations: deps.conversations(), people: deps.people() });
      const fresh = choices.fresh.map((item) => {
        const row = plain(`Написать: ${accountTitle(item.account) || 'SMS'}`, item.title === item.chat_id ? item.chat_id : `${item.title} · ${item.chat_id}`, () => go(() => deps.writeTo(item)));
        row.querySelector('.drawer-title').prepend(channelBadge(accountInfo(item.account), undefined, 16), ' ');
        return row;
      });
      const chats = choices.chats.map((item) => conversationRow(item, () => go(() => deps.openConversation(item.key))));
      // A contact with no conversation yet: their number goes into the search, and the channels show.
      const people = choices.people.map((item) => plain(item.name, `${item.phone} · переписки ещё нет`, () => { search.value = item.phone; draw(); search.focus(); }));
      const empty = fresh.length || chats.length || people.length ? [] : [element('p', 'drawer-empty', 'Никого не нашлось. Наберите номер — можно написать первым.')];
      rows.replaceChildren(...fresh, ...chats, ...people, ...empty);
    };
    search.oninput = draw;
    form.onsubmit = (event) => event.preventDefault();
    draw();
    show();
    search.focus();
  }

  return { project, contact, chat };
}
