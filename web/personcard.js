// The person card in the right panel (contacts design §6): on top the company, a call and a message per number and the
// contact's channels, source-level editing, Google sync, tasks and notes.
import { editProfile } from './contactprofile.js';
import { accountPanel } from './contactaccounts.js';
import { ROLE_KEYS } from './parties.js';
import { isOpen, STATUSES } from './taskfold.js';
import { pointsOf } from './contacts.js';
import { contactActions, contactName, contactWork } from './contactacts.js';
import { sourceCards, chatOwners } from './contactlinks.js';
import { liveNotes } from './notes.js';
import { snippet } from './projection.js';
import { inviteButton } from './peoplebox.js';
import { has } from './features.js';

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
  box.append(tabs, list);
}

function information(person, ctx) {
  const panel = element('section', 'person-data');
  panel.append(...contactActions(person, ctx));
  const section = (label) => panel.append(element('h4', 'person-label', label));
  const telegram = [...new Set([...(person.telegram ?? []), ...(person.telegramMatches ?? []).map((m) => m.key.slice(3))])];
  if (telegram.length) {
    section('Telegram');
    for (const id of telegram) {
      const match = person.telegramMatches?.find((m) => m.key === 'tg:' + id);
      panel.append(element('p', 'person-value', 'ID ' + id + (match ? ' · совпал номер ' + match.phone : '')));
    }
  }
  if (person.addresses.length) {
    section('Адреса');
    for (const address of person.addresses) panel.append(element('p', 'person-value', address));
  }
  const byId = new Map(ctx.counterparties.map((item) => [item.id, item]));
  const roles = person.roles.filter((role) => byId.has(role.counterparty));
  if (roles.length) section('Контрагенты');
  for (const role of roles) panel.append(button('link-button card-link', byId.get(role.counterparty).title +
    (role.title ? ' · ' + role.title : ''), () => ctx.onOpenCounterparty(role.counterparty)));
  const ids = new Set(sourceCards(person).map((s) => s.id));
  const notes = liveNotes((ctx.views ?? []).filter((v) => v.refs?.people?.some((id) => ids.has(id))));
  const texts = new Set(sourceCards(person).map((s) => s.note).filter(Boolean));
  if (texts.size || notes.length) section('Заметки');
  for (const text of texts) panel.append(element('p', 'person-value', text));
  for (const view of notes) panel.append(button('link-button card-link', snippet(view) || 'Заметка', () => ctx.openNote({ view })));
  if (!panel.children.length) panel.append(element('p', 'person-caption', 'Добавьте телефон или почту через «Изменить».'));
  if (person.status !== 'deleted') {
    const more = element('details', 'person-tools');
    more.append(element('summary', '', 'Связи и управление'));
    if (ctx.contacts) more.append(...ctx.contacts.controls(person));
    if (has('system') && ctx.call) more.append(inviteButton({ name: person.name, id: person.id, ids: sourceCards(person).map((source) => source.id) }, ctx));
    if (!person.decisions?.some((d) => d.action !== 'distinct')) {
      more.append(button('link-button person-danger', 'Удалить из Stream', () => {
        if (confirm('Удалить «' + person.name + '» только из Stream? Копии в Google останутся.')) ctx.savePerson(person.id, { op: 'update', status: 'deleted' });
      }));
    }
    panel.append(more);
  }
  return panel;
}

let lastId, lastPane;
export function personCard(person, ctx) {
  const box = element('div', 'details-card person-card');
  const name = contactName(person, ctx.counterparties);
  const title = element('h3', 'contact-name', name);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((s) => Array.from(s)[0]).join('').toLocaleUpperCase('ru');
  const avatar = element('div', 'person-avatar', initials);
  avatar.setAttribute('aria-hidden', 'true');
  box.append(title, avatar);
  const work = contactWork(person, ctx.counterparties);
  if (work) box.append(element('p', 'reach-work', work));
  const tabs = element('div', 'person-nav');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Раздел карточки');
  const body = element('div', 'person-body');
  const options = [['info', 'Данные'], ['tasks', 'Задачи'], ['accounts', 'Аккаунты']];
  const buttons = options.map(([key, label]) => button('person-tab', label, () => show(key)));
  function show(key) {
    lastId = person.id;
    lastPane = key;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === key)));
    body.replaceChildren();
    if (key === 'tasks') relatedTasks(body, person, ctx);
    else if (key === 'accounts') body.append(accountPanel(person, ctx));
    else body.append(information(person, ctx));
  }
  if (person.status !== 'deleted') box.append(button('link-button person-edit', 'Изменить', () => {
    if (person.sources) show('accounts');
    else editProfile(person, ctx);
  }, 'Изменить контакт'));
  tabs.append(...buttons);
  box.append(tabs, body);
  show(lastId === person.id ? lastPane : 'info');
  return box;
}
