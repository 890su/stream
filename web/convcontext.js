// The right panel beside an open chat (owner, 2026-12-06): who it is — the contact and their organizations, the
// contact's other channels, the chat's tasks with a field for a new one, and the chat's acts: to the archive, remind and
// archive (the dials of a tile's long press, snoozetiles.js), to the end of the queue.
import { chatPerson, chatProof } from './contactlinks.js';
import { contactActions, contactName, contactWork } from './contactacts.js';
import { chatTasks } from './chatlinks.js';
import { snoozeTiles } from './snoozetiles.js';
import { accountTitle } from './tgbubble.js';
import { chatOf } from './projection.js';
import { icon } from './icons.js';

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

// The person of a chat from the directory (null — a group, or nobody known yet) and their counterparties.
export function chatContact(conversation, { people = [], counterparties = [] } = {}) {
  const person = chatPerson(people, conversation);
  const ids = new Set((person?.roles ?? []).map((role) => role.counterparty));
  return { person, organizations: counterparties.filter((item) => ids.has(item.id) && item.status !== 'archived') };
}

// The channel a chat comes by: the account of its newest message.
const channelOf = (conversation) => {
  if (conversation.parts) return [...new Set(conversation.views.map((v) => chatOf(v.event)?.account).filter(Boolean).map(accountTitle))].join(' · ');
  const view = conversation.views?.findLast?.((item) => !item.deleted && chatOf(item.event));
  return view ? accountTitle(chatOf(view.event).account) : '';
};

// ctx: { people, counterparties, conversations, queueConfig, quick (convquick.js), onPerson(), openCounterparty(id),
// openTask(id), openChat(key), writeTo(chat), onLeave() — the chat leaves the centre after an archive or a snooze }.
export function convContextNodes(conversation, ctx) {
  const { person, organizations } = chatContact(conversation, ctx);
  const nodes = [];

  // Who: the name opens the contact's card (a chat with nobody known makes one, as the chat head does).
  const who = element('div', 'context-who');
  const name = button('details-title context-name', person ? contactName(person, ctx.counterparties) : conversation.title, () => ctx.onPerson?.(),
    person ? 'Карточка контакта' : 'Выбрать контакт для чата');
  who.append(name);
  const channel = channelOf(conversation);
  if (channel) who.append(element('p', 'details-meta', channel));
  nodes.push(who);
  if (!person && chatProof(conversation)) nodes.push(button('link-button card-link', 'Привязать к контакту', () => ctx.onPerson?.()));

  if (organizations.length) {
    const chips = element('div', 'chips context-orgs');
    for (const item of organizations) {
      const chip = button('chip suggest', `${item.kind === 'address' ? '⌂' : '◆'} ${item.title}`, () => ctx.openCounterparty?.(item.id), `Карточка: ${item.title}`);
      chips.append(chip);
    }
    nodes.push(element('p', 'picker-section', 'Организация'), chips);
  } else if (person && contactWork(person, ctx.counterparties)) {
    nodes.push(element('p', 'picker-section', 'Организация'), element('p', 'reach-work', contactWork(person, ctx.counterparties)));
  }

  // The contact's other channels: a call and a first message per number, the other chats (not this one).
  if (person) {
    const others = (ctx.conversations ?? []).filter((item) => item.key !== conversation.key && !conversation.parts?.some((part) => part.key === item.key));
    const reach = contactActions(person, { conversations: others, people: ctx.people, counterparties: ctx.counterparties, openChat: ctx.openChat, writeTo: ctx.writeTo, notify: ctx.notify })
      .filter((node) => !node.classList.contains('reach-work'));
    if (reach.length) nodes.push(element('p', 'picker-section', 'Каналы связи'), ...reach);
  }

  // The chat's open tasks, and a new one with what waits in the chat.
  nodes.push(element('p', 'picker-section', 'Задачи'));
  const tasks = chatTasks(conversation, ctx.tasks ?? []);
  for (const task of tasks) {
    const row = button(`task-row ${task.status}`, '', () => ctx.openTask?.(task.id), `Открыть задачу «${task.title}»`);
    row.append(element('span', 'task-title', task.title));
    nodes.push(row);
  }
  if (!tasks.length) nodes.push(element('p', 'details-meta', 'Связанных задач нет'));
  const form = element('form', 'context-new-task');
  const input = Object.assign(document.createElement('input'), { className: 'details-input', placeholder: 'Новая задача из чата', enterKeyHint: 'done', maxLength: 200 });
  input.setAttribute('aria-label', 'Новая задача из чата');
  form.append(input, button('chip suggest', 'Создать', () => form.requestSubmit()));
  form.onsubmit = async (event) => {
    event.preventDefault();
    const title = input.value.trim();
    if (!title || !ctx.quick) return;
    input.disabled = true;
    const made = await ctx.quick.newTask(conversation, title);
    input.disabled = false;
    if (made) input.value = '';
  };
  nodes.push(form);

  // The chat's acts. In a list it can be put away; my notes and a task's own thread cannot.
  if (ctx.quick && conversation.key !== 'me' && !conversation.key.startsWith('task:')) {
    nodes.push(element('p', 'picker-section', 'Действия'));
    const acts = element('div', 'chips context-acts');
    const dials = element('div', 'context-dials');
    const archive = button('chip suggest', '', () => ctx.quick.archive(conversation).then((done) => { if (done) ctx.onLeave?.(); }), 'В архив');
    archive.append(icon('archive', 'chip-icon'), 'В архив');
    const remind = button('chip suggest', '', () => snoozeTiles(dials, { config: ctx.queueConfig, on: {
      snooze: (until) => { ctx.quick.snooze(conversation, until); ctx.onLeave?.(); },
      archive: () => ctx.quick.archive(conversation).then((done) => { if (done) ctx.onLeave?.(); }),
    } }), 'Напомнить и в архив');
    remind.append(icon('bell', 'chip-icon'), 'Напомнить и в архив…');
    const requeue = button('chip suggest', 'В конец очереди', () => { ctx.quick.requeue(conversation); ctx.onLeave?.(); });
    acts.append(archive, remind, requeue);
    nodes.push(acts, dials);
  }
  return nodes;
}
