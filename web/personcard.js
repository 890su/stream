// The person card in the right panel (contacts design §6): on top the company, a call and a message per number and the
// contact's chats (contactacts.js); then name, phones, e-mail, Telegram, addresses, a note — each
// edited in place and saved as a `contact_change` with the changed field; job titles at counterparties (a tap opens
// the counterparty); open tasks through the person's points. Pure helpers are tested in node.
import { emailBlock } from './emaillist.js';
import { ROLE_KEYS } from './parties.js';
import { isOpen } from './taskfold.js';
import { holding } from './holdrender.js';
import { pointsOf } from './contacts.js';
import { contactActions } from './contactacts.js';
import { sourceCards } from './contactlinks.js';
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

// Open tasks where one of the person's points has a role.
export function personTasks(person, tasks) {
  const points = new Set(person.points);
  return tasks.filter((task) => isOpen(task) && ROLE_KEYS.some((key) => [task.roles?.[key]].flat().some((party) => points.has(party))));
}

// E-mail has its own block with marks (emaillist.js).
const FIELDS = [['phones', 'Телефоны'], ['telegram', 'Telegram (id)'], ['addresses', 'Адреса']];

// ctx: { counterparties, tasks, savePerson(id, change), onOpenCounterparty(id), onOpenTask(id), conversations,
//   openChat(key), writeTo(chat) }
function fields(box, person, ctx) {
  const save = (change) => ctx.savePerson(person.id, { op: 'update', ...change });
  // One field: shown as text, a tap turns it into an input; Enter or leaving it saves.
  const field = (label, value, onSave, { multiline = false } = {}) => {
    const row = element('div', 'card-field');
    const show = () => {
      holding(row, false);
      row.replaceChildren(element('span', 'picker-section', label), button('link-button card-value', value || '—', edit, `${label}: изменить`));
    };
    const edit = () => {
      holding(row);
      const input = Object.assign(document.createElement(multiline ? 'textarea' : 'input'), { className: 'details-input', value });
      const done = () => { const next = input.value.trim(); if (next !== value) onSave(next); show(); };
      input.onblur = done;
      input.onkeydown = (event) => { if (event.key === 'Enter' && !multiline) { event.preventDefault(); input.blur(); } };
      row.replaceChildren(element('span', 'picker-section', label), input);
      input.focus();
    };
    show();
    return row;
  };
  box.append(field('Имя', person.name, (name) => { if (name) save({ name: name.slice(0, 120) }); }));
  for (const [key, label] of FIELDS) box.append(field(label, person[key].join(', '), (text) => save({ [key]: splitList(text) }), { multiline: key === 'addresses' }));
  box.append(emailBlock({ emails: person.emails, labels: person.emailLabels ?? {}, suggestions: ctx.emailMarks ?? [], onSave: (change) => save(change) }));
  box.append(field('Заметка', person.note, (note) => save({ note: note.slice(0, 1000) }), { multiline: true }));

  const copies = person.google ?? [];
  if (copies.length) {
    box.append(element('p', 'picker-section', 'Где хранится'));
    for (const copy of copies) {
      const parts = [copy.account, copy.deleted ? 'удалён в Google' : 'Google Контакты'];
      if (!copy.deleted) for (const role of copy.organizations ?? []) parts.push([role.name, role.title].filter(Boolean).join(' — '));
      box.append(element('p', 'system-detail', parts.join(' · ')));
    }
  }
}

export function personCard(person, ctx) {
  const box = element('div', 'details-card');
  if (person.status !== 'deleted') {
    box.append(element('h3', 'contact-name', person.name));
    if (ctx.contacts) box.append(...ctx.contacts.controls(person));
    box.append(...contactActions(person, ctx));
  }
  if (!person.sources) fields(box, person, ctx);
  else {
    box.append(element('p', 'picker-section', 'Исходные карточки · ' + person.sources.length));
    for (const source of sourceCards(person)) {
      const part = element('details', 'contact-source');
      part.append(element('summary', '', source.name + (source.id === person.id ? ' · основная' : '')));
      fields(part, source, ctx);
      box.append(part);
    }
  }
  const byId = new Map(ctx.counterparties.map((item) => [item.id, item]));
  const roles = person.roles.filter((role) => byId.has(role.counterparty));
  if (roles.length) {
    box.append(element('p', 'picker-section', 'Контрагенты'));
    for (const role of roles) box.append(button('link-button card-link', `◆ ${byId.get(role.counterparty).title}${role.title ? ` — ${role.title}` : ''}`, () => ctx.onOpenCounterparty(role.counterparty)));
  }
  const tasks = personTasks(person, ctx.tasks);
  if (tasks.length) {
    box.append(element('p', 'picker-section', 'Открытые задачи'));
    for (const task of tasks) box.append(button('link-button card-link', task.title, () => ctx.onOpenTask(task.id)));
  }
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
