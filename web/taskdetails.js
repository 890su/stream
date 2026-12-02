// The task card (owner, 2026-11-22): it reads like a conversation — the title, the line of dates and the counterparty
// and the cuts «Описание · Чеклист · Подробности» on top, the conversation under them — «по задаче» with the people
// chosen, one person's whole chat or the task's comments — and 💬 with the interlocutors at the bottom (2026-11-25).
import { checklistBlock } from './checklist.js';
import { projectLine } from './projectpanel.js';
import { personOf } from './contacts.js';
import { actionBar } from './taskbar.js';
import { contactLinks } from './taskcard.js';
import { counterpartyLine } from './counterpartyline.js';
import { taskParties, participantsBlock } from './participants.js';
import { partyName, PARTY_LABELS } from './parties.js';
import { STATUSES, isOpen } from './taskfold.js';
import { metaParts, metaLine, cardTabs, cardFoot, boltButton } from './cardparts.js';
import { whenWindow } from './whenpicker.js';
import { dueChips } from './taskactions.js';
import { taskChips } from './taskchips.js';
import { recheckList } from './recheck.js';
import { draftCard } from './taskdraft.js';
import { taskThread, recipientHint, talkResolve, cardChat, channelIcon, threadLabel, broadcastGroups, openingParties, threadWithComments } from './tasktalk.js';
import { partyConversation, cardOrder, pagerOrder, readOrder, talkPane, lastSpeaker, taskActivity, frontOrder, messageParties } from './cardtalk.js';
import { setIcon, icon as drawIcon, icon } from './icons.js';

const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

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

function titleBlock(task, save) {
  const title = button('details-title', task.title, () => {
    const form = element('form', 'details-rename');
    const input = Object.assign(document.createElement('input'), { value: task.title, maxLength: 200, enterKeyHint: 'done' });
    input.setAttribute('aria-label', 'Название задачи');
    form.append(input, button('link-button', 'Готово', () => form.requestSubmit()));
    form.onsubmit = (event) => {
      event.preventDefault();
      const next = input.value.trim();
      if (next && next !== task.title) save({ op: 'update', title: next });
      form.replaceWith(titleBlock({ ...task, title: next || task.title }, save));
    };
    title.replaceWith(form);
    input.focus();
    input.select();
  }, 'Переименовать задачу');
  return title;
}

// The description: the task's note; a tap edits it in place.
function descriptionBlock(task, save) {
  const text = button(`card-description${task.note ? '' : ' empty'}`, task.note || '+ описание', () => {
    const form = element('form', 'details-rename card-description-form');
    const input = Object.assign(document.createElement('textarea'), { value: task.note ?? '', maxLength: 1000, rows: 3 });
    input.setAttribute('aria-label', 'Описание задачи');
    form.append(input, button('link-button', 'Готово', () => form.requestSubmit()));
    form.onsubmit = (event) => {
      event.preventDefault();
      const next = input.value.trim();
      if (next !== (task.note ?? '')) save({ op: 'update', note: next });
      form.replaceWith(descriptionBlock({ ...task, note: next }, save));
    };
    text.replaceWith(form);
    input.focus();
  }, 'Изменить описание');
  return text;
}

function reportBlock(report, fields) {
  const box = element('div', 'details-report');
  for (const [key, value] of Object.entries(report)) {
    if (key === 'missing' || key === 'currency' || !fields[key]) continue;
    const shown = fields[key].type === 'money' ? `${value} ${report.currency ?? ''}`.trim()
      : fields[key].type === 'datetime' ? clock.format(new Date(value)) : Array.isArray(value) ? value.join(' ') : String(value);
    box.append(element('div', 'details-fact', `${fields[key].title}: ${shown}`));
  }
  if (report.missing?.length) box.append(element('div', 'details-fact muted', `Не заполнено: ${report.missing.map((key) => fields[key]?.title ?? key).join(', ')}`));
  return box;
}

export { personParty } from './parties.js'; // moved: the action bar types people in too (taskbar.js)

// A participant's name: the directory's, else their conversation's title, else as the messages say.
const namer = (directory, conversations, views) => (party) => directory?.people.find((person) => person.status !== 'deleted' && person.points.includes(party))?.name
  ?? (!Object.hasOwn(PARTY_LABELS, party) ? partyConversation(party, conversations)?.title : null) ?? partyName(party, views);

// 💬 and the interlocutors at the bottom (design 2026-11-25). 💬 on — «по задаче»: a tap chooses a person or takes
// them out, several get one message each, nobody — the task's comment; off — a tap opens that person's whole chat.
// Each tile with a chat shows its channel; a long press on one with several chats chooses the channel; the icon edits
// roles, «+» adds one. The chosen go leftmost — in the chat after a swipe only once the owner types (cardpick.js).
function peopleStrip(task, { directory, conversations, views, save, onTalk, onAdd, onFeed = () => {}, onOpenChat = () => {}, onChannel = () => false, talk }, order, state, chatFor) {
  const node = element('div', `task-people task-people-bottom${stripOpen ? ' open' : ''}`);
  const byTask = state.scope === 'task';
  // «Лента» first: the task's messages of every conversation and its comments by time (owner, 2026-12-01).
  const feedTile = button(`person-tile feed-tile${byTask ? ' selected' : ''}`, '', onFeed, 'Лента задачи: вся переписка и комментарии');
  feedTile.setAttribute('aria-pressed', String(byTask));
  feedTile.append(icon('chat', 'feed-icon'), element('span', 'feed-name', 'Лента'));
  // In the thread the chosen are recipients (📣); in a chat — the person whose chat it is.
  const chosen = byTask ? state.chosen : [state.party].filter(Boolean);
  const front = byTask ? [...chosen, ...order.filter((party) => !chosen.includes(party))] : frontOrder(order, state.party, !talk?.swiped);
  const channelOf = (party) => { const chat = chatFor(party); return chat ? channelIcon(chat.account) : null; };
  const external = participantsBlock(task, { strip: true, views, nameOf: namer(directory, conversations, views), people: directory?.people ?? [],
    save, savePerson: directory?.savePerson, onAdd, menuGroup: 'chat', emptyLabel: 'Нет собеседников — пишите в ленту задачи',
    // A tap opens that person's chat; a long press in the thread adds or takes out a recipient, in a chat — its channel.
    select: { order: front, selected: chosen, onSelect: onOpenChat, onHold: (party) => (byTask ? onTalk(party) : onChannel(party)), channelOf } });
  external.classList.add('task-external-people');
  node.append(feedTile, external);
  // More people than fit: ⌄ with their count unfolds the whole list (owner, 2026-12-01).
  const count = order.length;
  if (count > 1) {
    const more = button('icon-button people-more', '', () => { stripOpen = !stripOpen; node.classList.toggle('open', stripOpen); more.setAttribute('aria-expanded', String(stripOpen)); },
      `Все собеседники: ${count}`);
    more.setAttribute('aria-expanded', String(stripOpen));
    more.append(element('span', 'people-more-count', String(count)), element('span', 'people-more-arrow', '⌄'));
    node.append(more);
  }
  return node;
}

// The strip of interlocutors unfolded to every person (the choice lasts while the app is open).
let stripOpen = false;

// Я, ИИ, Система and their roles — in «Подробности».
function internalPeople(task, { directory, conversations, views, save }, groups) {
  const block = participantsBlock(task, { strip: true, views, nameOf: namer(directory, conversations, views), people: directory?.people ?? [],
    save, savePerson: directory?.savePerson, hideAdd: true, compactRoles: true, menuGroup: 'internal', select: { order: groups.internal, selected: null, onSelect: () => {} } });
  block.classList.add('task-internal-people');
  return block;
}

// The task card (owner, 2026-11-22): like a conversation — on top the title, the line of dates and the counterparty
// and the cuts; under them the conversation with the chosen interlocutor (or the task's comments); the interlocutors
// at the bottom. ctx.talk — the talk state (tasktalk.js talkNext; null — fresh); ctx.fold — the open cut; onFold(key),
// onShowTalk(), onTalk(party), onScope(scope), onChannel(party), onReply(view), onRetry(action id).
export function taskDetails(original, ctx) {
  let task = original;
  const { views, save, saveTo, notify, projects, contexts = [], knownTags = [], newContext = null, doneCards, fields, cardSettings, directory, bar,
    conversations, onDone, talk, bubble, redraw, fold = null, onFold = () => {}, onShowTalk = () => {}, now = new Date() } = ctx;
  const box = element('div', 'details-task card-as-chat');
  // The people of the task's conversations join its tiles as plain members (a role or a mute saves them for good).
  const roled = taskParties(task, views);
  const extra = messageParties(task, conversations).filter((party) => !roled.external.includes(party));
  if (extra.length) task = { ...task, roles: { ...task.roles, members: [...(task.roles?.members ?? []), ...extra] } };
  const groups = extra.length ? taskParties(task, views) : roled;
  const muted = task.muted ?? [];
  const recent = cardOrder(groups.external, { stored: readOrder(task.id), lastAuthor: lastSpeaker(views, groups.external, muted) });
  const order = pagerOrder(recent, talk?.order);
  // Who the card talks with (tasktalk.js talkResolve): at opening «по задаче» with the last writer who has a chat.
  const nameOf = namer(directory, conversations, views);
  const chatFor = (party) => cardChat(party, { taskViews: views, conversations, muted, channels: talk?.channels ?? {} });
  const reachable = (party) => Boolean(chatFor(party));
  const fallback = openingParties(views, groups.external, { reachable, recent, muted });
  const state = talkResolve(talk, { parties: groups.external, reachable, fallback });
  // Nobody to talk with: the card shows the task's comments and log (⚡ and every change with its time), like Doit.im.
  const byTask = state.scope === 'task' && groups.external.length > 0;
  // «по задаче»: the last chosen (null — nobody: the input writes a comment); the chat: its person (null — the comments).
  const selected = byTask ? state.chosen.at(-1) ?? null : state.party;

  // The head on a phone (owner, 2026-11-30, «ничего не влезает»): ○ the title ⚡ and one row of tabs; the line «когда ·
  // срок · проект» goes into the screen's header (`headline`); the rest of the screen is the open tab's — the
  // conversation by default, or the subtasks, the description, the fields.
  const head = element('div', 'task-chat-head');
  if (bar) {
    const actions = element('div', 'card-bar');
    actions.append(actionBar(task, bar));
    head.append(actions);
  }
  const counterparty = task.counterparty ? directory?.counterparties.find((item) => item.id === task.counterparty) : null;
  const counterpartyChip = counterparty ? button('chip suggest task-chip', `${counterparty.kind === 'address' ? '⌂' : '◆'} ${counterparty.title}`, () => directory?.onOpen?.(counterparty.id), 'Карточка контрагента') : null;
  const project = task.project ? projects.find((item) => item.id === task.project) : null;
  const headline = metaLine(metaParts(task, { now, projectTitle: project?.title ?? null }), () => { if (fold !== 'more') onFold('more'); });
  // ○ and the title: the round mark closes the task (and takes back a closed one), like every task manager.
  const titleRow = element('div', 'card-title-row');
  const closed = ['done', 'cancelled'].includes(task.status);
  const mark = button(`task-check icon-button card-done${closed ? ' checked' : ''}`, '', onDone, closed ? 'Вернуть в работу' : task.status === 'review' ? 'Проверил' : 'Готово');
  mark.append(element('span', 'task-check-ring'));
  titleRow.append(mark, titleBlock(task, save));
  const focus = ctx.quick ?? bar; // ⚡: in work now (the one before is paused), again — a pause
  if (focus?.quick && isOpen(task)) titleRow.append(boltButton(task, () => (task.status === 'doing' ? focus.quick.pause(task) : focus.quick.start(task, focus.current)), 'task-now card-now'));
  head.append(titleRow);
  const state2 = [task.status !== 'todo' ? STATUSES[task.status] : '', task.resumeNote && task.resumeNote !== 'в работе' ? `дальше: ${task.resumeNote}` : ''].filter(Boolean);
  if (state2.length) head.append(element('p', 'card-headline', state2.join(' · ')));
  const card = doneCards.card(task);
  if (card) head.append(card);
  const draft = draftCard(task, { notify }); // #поручить: the text to the executor, to copy when there is no chat with them
  if (draft) head.append(draft);
  // «✨ Сверить с перепиской» (recheck.js): the record against its conversations — only proposals, ✓ ✕ under the button;
  // it lives in «Поля», whose tab counts the waiting proposals.
  const recheckBlock = () => {
    if (!ctx.recheck || !task.messages?.length) return null;
    const recheck = element('div', 'card-recheck');
    const run = button('link-button card-recheck-run', '', ctx.recheck.run);
    run.append(drawIcon('sparkle', 'row-icon'), ctx.recheck.busy ? 'Сверяю…' : 'Сверить с перепиской');
    run.disabled = Boolean(ctx.recheck.busy);
    recheck.append(run);
    const list = recheckList(ctx.recheck);
    if (list) recheck.append(list);
    return recheck;
  };
  const waitingProposals = ctx.recheck?.proposals?.length ?? 0;

  // The tabs' bodies.
  const subtasks = () => [checklistBlock(task, { save, saveTo, notify }) ?? element('p', 'card-empty', 'Подзадач нет')];
  const description = () => {
    const nodes = [descriptionBlock(task, save)];
    // A call and a map in one tap: the author from the directory, the counterparty's address.
    const person = directory && task.roles?.author ? personOf(task.roles.author, directory.people) : null;
    const links = directory ? contactLinks({ person, counterparty }) : [];
    if (links.length) {
      const contacts = element('div', 'card-contacts');
      for (const link of links) {
        const node = Object.assign(document.createElement('a'), { className: `chip suggest card-contact ${link.kind}`, href: link.href });
        node.append(drawIcon(link.kind === 'tel' ? 'phone' : 'pin', 'chip-icon'), link.text);
        if (link.kind === 'map') { node.target = '_blank'; node.rel = 'noopener'; }
        contacts.append(node);
      }
      nodes.push(contacts);
    }
    return nodes;
  };
  const fieldsTab = () => {
    // When first: the box with its day and time, the due (the «Когда?» window); then the fields, the estimate and 🗑.
    const nodes = isOpen(task) ? [whenWindow(task, { now,
      onBox: (change) => { if (Object.keys(change).length) save({ op: 'update', ...change }); },
      onDue: (due) => save({ op: 'update', due }), onClose: onShowTalk })] : [];
    nodes.push(taskChips(task, { save, now, dueChips, settings: cardSettings, project: projectLine(task, { projects, save }), counterparty: counterpartyChip, contexts, knownTags, newContext }));
    nodes.push(cardFoot(task, { save, quick: focus, now }));
    const recheck = recheckBlock();
    if (recheck) nodes.push(recheck);
    nodes.push(internalPeople(task, ctx, groups));
    if (directory && !task.filed) nodes.push(counterpartyLine(task, { ...directory, save }));
    const createdBy = { me: 'создано вами', system: 'создано автоматически' };
    const origin = createdBy[task.createdBy] ?? `создано разбором${task.confidence !== undefined ? ` · уверенность ${Math.round(task.confidence * 100)}%` : ''}`;
    nodes.push(element('p', 'details-meta', `${origin} · ${clock.format(new Date(task.createdAt))}`));
    if (task.report && task.status === 'done') {
      nodes.push(element('p', 'picker-section', 'Отчёт'), reportBlock(task.report, fields));
      if (task.report.missing?.length && !card) nodes.push(button('link-button', 'Заполнить отчёт', () => doneCards.start(task)));
    }
    return nodes;
  };
  const done = task.items?.filter((item) => item.done).length ?? 0;
  const tabs = [
    { key: null, title: 'Переписка', count: task.messages?.length ? String(task.messages.length) : '' },
    { key: 'checklist', title: 'Подзадачи', count: task.items?.length ? `${done}/${task.items.length}` : '', nodes: subtasks },
    { key: 'description', title: 'Описание', count: task.note ? '•' : '', nodes: description },
    { key: 'more', title: 'Поля', count: waitingProposals ? `ИИ ${waitingProposals}` : '', nodes: fieldsTab },
  ];
  const open = tabs.find((tab) => tab.key === fold && tab.key !== null) ?? null;
  head.append(cardTabs(tabs, open?.key ?? null, (key) => (key === null ? onShowTalk() : key !== fold ? onFold(key) : null)));
  box.append(head);
  if (open) {
    // Another tab than the conversation: its body takes the screen; the people and the input stay below.
    const body = element('div', `card-tab-body tab-${open.key}`);
    body.setAttribute('role', 'tabpanel');
    body.append(...open.nodes());
    box.append(body, peopleStrip(task, ctx, recent, state, chatFor));
  }

  // «По задаче» — always the shared thread: the task's messages of every conversation with folded context, «кто → кому
  // · канал», a broadcast as one entry with a mark per recipient, and the task's comments by time; or the chosen one's
  // whole conversation, the task's comments when nobody is (CONCEPT.md §5, 2026-11-25).
  const conversation = selected ? partyConversation(selected, conversations) : null;
  const thread = byTask ? threadWithComments(broadcastGroups(taskThread(views, conversations)).map((item) => ({ ...item,
    label: threadLabel(item.view, nameOf, item.recipients ?? []),
    deliveries: item.deliveries?.map((entry) => ({ ...entry, channel: channelIcon(entry.account) })) })), views) : [];
  const name = selected ? nameOf(selected) : byTask ? 'Лента задачи' : 'Комментарии задачи';
  if (!open) {
    box.append(talkPane({ task, party: selected, conversation, taskViews: views, bubble, name, scope: byTask ? 'task' : state.scope === 'task' ? 'chat' : state.scope, thread,
      onScope: ctx.onScope ?? (() => {}), onReply: ctx.onReply ?? (() => {}), onRetry: ctx.onRetry ?? (() => {}),
      log: taskActivity(task), unlink: (ids) => save({ op: 'update', remove: [ids].flat() }), onMode: redraw }));
    box.append(peopleStrip(task, ctx, recent, state, chatFor));
  }
  // Where «Отправить» sends: each chosen person's chat (two or more — one broadcast), the chat's person, or nothing.
  const chats = !selected ? [] : byTask ? state.chosen.map(chatFor).filter((chat, index, list) => chat && list.findIndex((other) => other?.key === chat.key) === index)
    : [chatFor(selected)].filter(Boolean);
  const hint = !selected ? recipientHint([]) : byTask && state.chosen.length > 1 ? recipientHint(state.chosen.map(nameOf))
    : recipientHint(selected, chats[0] ? conversation : null, name, chats[0] ?? null);
  return { node: box, headline, order, talk: state, hint, chats, chatOf: chatFor, comments: !selected, conversation: !byTask && selected ? conversation : null,
    parties: groups.external.filter((party) => !muted.includes(party)), name: nameOf };
}
