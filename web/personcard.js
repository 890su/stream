// The person card in the right panel (contacts design §6): on top the company, a call and a message per number and the
// contact's channels, source-level editing, Google sync, tasks and notes.
import { editProfile } from './contactprofile.js';
import { reviewGoogle } from './contactsync.js';
import { ROLE_KEYS } from './parties.js';
import { isOpen, STATUSES } from './taskfold.js';
import { pointsOf } from './contacts.js';
import { contactActions } from './contactacts.js';
import { sourceCards, nameParts, chatOwners } from './contactlinks.js';
import { liveNotes } from './notes.js';
import { snippet } from './projection.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

// A new person from a conversation: a Telegram chat gives its user id, a number gives the phone; own notes and split
// conversations are not a person.
// A group chat and a short service number are not a person: they would give no point and a new record on every tap.
export function personFromConversation(conversation) {
  const key = conversation?.key ?? '';
  const name = String(conversation?.title ?? '').trim().slice(0, 120) || key;
  const draft = key.startsWith('tg:') && !conversation.group ? { name, phones: [], telegram: [key.slice(3)] }
    : key.startsWith('tel:') ? { name, phones: [key.slice(4)], telegram: [] }
    : key.startsWith('mail:') ? { name, phones: [], telegram: [], emails: [key.slice(5)] } : null;
  return draft && pointsOf(draft).length ? draft : null;
}

// Other active people who share a point with this one: the triage takes the first one made (contacts.js personOf).
export function samePoints(person, people) {
  const points = new Set(person.points);
  return people.filter((other) => other.id !== person.id && other.status !== 'deleted' && other.points.some((point) => points.has(point)));
}

// A list typed in one field: split by commas, semicolons and new lines; trimmed, no blanks or repeats.
export function splitList(text) {
  return [...new Set(String(text ?? '').split(/[,;\n]/).map((item) => item.trim()).filter(Boolean))];
}

// Include message links and role-only tasks, retaining the original open-only default.
export function personTasks(person, tasks, conversations = [], scope = 'active') {
  const points = new Set([...person.points, ...(person.bound ?? [])]);
  const ids = new Set(conversations.filter((c) => !c.group && points.has(c.key)).flatMap((c) => c.views.map((v) => v.id)));
  return tasks.filter((task) => !task.trashed && (scope === 'all' || (scope === 'done' ? task.status === 'done' : isOpen(task)))
    && ((task.messages ?? []).some((id) => ids.has(id)) || ROLE_KEYS.some((key) => [task.roles?.[key]].flat().some((party) => points.has(party)))));
}

const taskScopes = new Map();
function relatedTasks(box, person, ctx) {
  const owners = chatOwners(ctx.people ?? [person]);
  const own = (key) => owners.get(key)?.id === person.id;
  const scoped = { ...person, points: person.points.filter(own), bound: person.bound?.filter(own) };
  const all = personTasks(scoped, ctx.tasks, ctx.conversations, 'all').sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const tabs = element('div', 'chips profile-tabs');
  const list = element('div', 'profile-tasks');
  function draw(scope) {
    tabs.replaceChildren();
    list.replaceChildren();
    for (const [key, title, rows] of [['active', 'Активные', all.filter(isOpen)], ['done', 'Завершённые', all.filter((t) => t.status === 'done')], ['all', 'Все', all]]) {
      const tab = button('chip', title + ' · ' + rows.length, () => { taskScopes.set(person.id, key); draw(key); });
      tab.setAttribute('aria-pressed', String(scope === key));
      tabs.append(tab);
      if (scope !== key) continue;
      for (const task of rows) list.append(button('link-button card-link', (STATUSES[task.status] ?? '') + ' · ' + task.title, () => ctx.onOpenTask(task.id)));
      if (!rows.length) list.append(element('p', 'system-detail', 'Нет задач в этой группе'));
    }
  }
  draw(taskScopes.get(person.id) ?? 'active');
  box.append(element('p', 'picker-section', 'Связанные задачи'), tabs, list);
}

function fields(box, person, ctx, combined) {
  if (combined.sources) box.append(button('link-button card-link', 'Изменить контакт', () => editProfile(person, ctx)));
  const parts = nameParts(person);
  for (const [label, text] of [['Имя', parts.given], ['Фамилия', parts.family], ['Телефоны', person.phones.join(' · ')],
    ['Почта', person.emails.join(' · ')], ['Telegram ID', person.telegram.join(' · ')], ['Адреса', person.addresses.join(' · ')], ['Заметка', person.note]]) {
    if (text) box.append(element('p', 'system-detail', label + ' · ' + text));
  }
  const copies = person.google ?? [];
  if (copies.length) {
    box.append(element('p', 'picker-section', 'Где хранится'));
    for (const copy of copies) {
      const parts = [copy.account, copy.deleted ? 'удалён в Google' : 'Google Контакты'];
      if (!copy.deleted) for (const role of copy.organizations ?? []) parts.push([role.name, role.title].filter(Boolean).join(' — '));
      box.append(element('p', 'system-detail', parts.join(' · ')));
      if (!copy.deleted) box.append(button('link-button card-link', 'Сверить с Google · ' + copy.account, () => reviewGoogle(person, combined, copy, ctx)));
    }
  }
}

export function personCard(person, ctx) {
  const box = element('div', 'details-card');
  if (person.status !== 'deleted') {
    box.append(element('h3', 'contact-name', person.name));
    if (!person.sources) box.append(button('link-button card-link', 'Изменить контакт', () => editProfile(person, ctx)));
    if (ctx.contacts) box.append(...ctx.contacts.controls(person));
    box.append(...contactActions(person, ctx));
  }
  for (const match of person.telegramMatches ?? []) box.append(element('p', 'system-detail', 'Telegram ID ' + match.key.slice(3) + ' · совпал номер ' + match.phone));
  if (!person.sources) fields(box, person, ctx, person);
  else {
    box.append(element('p', 'picker-section', 'Изменить исходные карточки · ' + person.sources.length));
    for (const source of sourceCards(person)) {
      const part = element('details', 'contact-source');
      part.open = source.id === person.id;
      part.append(element('summary', '', source.name + (source.id === person.id ? ' · основная' : '')));
      fields(part, source, ctx, person);
      box.append(part);
    }
  }
  const byId = new Map(ctx.counterparties.map((item) => [item.id, item]));
  const roles = person.roles.filter((role) => byId.has(role.counterparty));
  if (roles.length) {
    box.append(element('p', 'picker-section', 'Контрагенты'));
    for (const role of roles) box.append(button('link-button card-link', `◆ ${byId.get(role.counterparty).title}${role.title ? ` — ${role.title}` : ''}`, () => ctx.onOpenCounterparty(role.counterparty)));
  }
  relatedTasks(box, person, ctx);
  const notes = liveNotes((ctx.views ?? []).filter((v) => v.refs?.people?.includes(person.id)));
  if (notes.length) {
    box.append(element('p', 'picker-section', 'Связанные заметки · ' + notes.length));
    for (const view of notes) box.append(button('link-button card-link', snippet(view) || 'Заметка', () => ctx.openNote({ view })));
  }
  if (person.status !== 'deleted' && !person.decisions?.some((d) => d.action !== 'distinct')) {
    box.append(button('link-button muted', 'Удалить из справочника', () => ctx.savePerson(person.id, { op: 'update', status: 'deleted' })));
  }
  return box;
}
