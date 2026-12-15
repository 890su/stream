// The right panel beside an open chat (owner, 2026-12-06). A chat with a known person is that person's card (2026-12-15,
// personcard.js) with the chat's acts (`chatActs`) and a field for a new task (`newTaskForm`) from here. An unknown
// number is a contact without a name (`convContextNodes`): its number, channel icons, «Добавить в контакты», the chat's
// tasks and the acts. A group: its title, channel, tasks and acts. The acts: to the archive, remind and archive (the
// dials of a tile's long press, snoozetiles.js), to the end of the queue.
import { chatPerson, chatProof } from './contactlinks.js';
import { chatTasks } from './chatlinks.js';
import { snoozeTiles } from './snoozetiles.js';
import { accountTitle } from './tgbubble.js';
import { chatOf } from './projection.js';
import { icon } from './icons.js';
import { reachIcons } from './reachicons.js';
import { personFromConversation } from './personcard.js';
import { pointsOf } from './contacts.js';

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

// A field for a new task with what waits in the chat. ctx: { quick (convquick.js) }.
export function newTaskForm(conversation, ctx) {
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
  return form;
}

// The chat's acts as icons in one row, the remind dials under it. Null where a chat cannot be put away (my notes, a
// task's own thread). ctx: { quick, queueConfig, onLeave() }.
export function chatActs(conversation, ctx) {
  if (!ctx.quick || conversation.key === 'me' || conversation.key.startsWith('task:')) return null;
  const box = element('div', 'context-acts-box');
  const acts = element('div', 'context-acts');
  const dials = element('div', 'context-dials');
  const act = (glyph, label, onClick) => {
    const node = button('icon-button context-act', '', onClick, label);
    node.title = label;
    node.append(icon(glyph, 'chip-icon'));
    return node;
  };
  const archive = () => ctx.quick.archive(conversation).then((done) => { if (done) ctx.onLeave?.(); });
  acts.append(
    act('archive', 'В архив', archive),
    act('bell', 'Напомнить и в архив', () => snoozeTiles(dials, { config: ctx.queueConfig, on: {
      snooze: (until) => { ctx.quick.snooze(conversation, until); ctx.onLeave?.(); },
      archive,
    } })),
    act('next', 'В конец очереди', () => { ctx.quick.requeue(conversation); ctx.onLeave?.(); }),
  );
  box.append(acts, dials);
  return box;
}

// A number nobody named yet (or a group). ctx: { people, counterparties, conversations, tasks, queueConfig, quick,
// onPerson() — name it or join it to a person, openCounterparty(id), openTask(id), writeTo(chat), notify, onLeave() }.
export function convContextNodes(conversation, ctx) {
  const { person, organizations } = chatContact(conversation, ctx);
  const nodes = [];
  const who = element('div', 'context-who');
  who.append(element('h3', 'details-title context-name', conversation.title));
  const channel = channelOf(conversation);
  if (channel) who.append(element('p', 'details-meta', channel));
  nodes.push(who);
  const acts = chatActs(conversation, ctx);
  if (acts) nodes.push(acts);
  const draft = !person && chatProof(conversation) ? personFromConversation(conversation) : null;
  if (draft) {
    nodes.push(element('p', 'details-meta', 'Нет в контактах'), button('chip suggest context-add', 'Добавить в контакты', () => ctx.onPerson?.(), 'Дать имя или объединить с контактом'));
    nodes.push(...reachIcons({ ...draft, points: pointsOf(draft), roles: [], virtual: true }, ctx));
  }
  if (organizations.length) {
    const chips = element('div', 'chips context-orgs');
    for (const item of organizations) chips.append(button('chip suggest', `${item.kind === 'address' ? '⌂' : '◆'} ${item.title}`, () => ctx.openCounterparty?.(item.id), `Карточка: ${item.title}`));
    nodes.push(element('p', 'picker-section', 'Организация'), chips);
  }
  nodes.push(element('p', 'picker-section', 'Задачи'));
  const tasks = chatTasks(conversation, ctx.tasks ?? []);
  for (const task of tasks) {
    const row = button(`task-row ${task.status}`, '', () => ctx.openTask?.(task.id), `Открыть задачу «${task.title}»`);
    row.append(element('span', 'task-title', task.title));
    nodes.push(row);
  }
  if (!tasks.length) nodes.push(element('p', 'details-meta', 'Связанных задач нет'));
  nodes.push(newTaskForm(conversation, ctx));
  return nodes;
}
