// The task card: Doit.im's task page («Задача», taskpage.js) and the conversation («Переписка») — the title with ✎ and ⚡,
// the line of dates and the project on top, under them one person's whole chat or the task's comments, the tiles of the
// task's people at the bottom (2026-12-06: no shared thread; a chat is linked by its contact in a role — «Связать» 🔗).
import { checklistBlock } from './checklist.js';
import { personOf } from './contacts.js';
import { actionBar } from './taskbar.js';
import { contactLinks } from './taskcard.js';
import { counterpartyLine } from './counterpartyline.js';
import { taskParties, participantsBlock } from './participants.js';
import { partyName, PARTY_LABELS } from './parties.js';
import { STATUSES, isOpen } from './taskfold.js';
import { metaParts, metaLine, cardTabs, cardFoot, boltButton } from './cardparts.js';
import { taskPage } from './taskpage.js';
import { recheckList } from './recheck.js';
import { has } from './features.js';
import { sharedBlock, commentAudience } from './sharedblock.js';
import { commentsShared, watchersOf } from './given.js';
import { draftCard } from './taskdraft.js';
import { accountInfo, channelBadge } from './channels.js';
import { recipientHint, talkResolve, cardChat, openingParties } from './tasktalk.js';
import { partyConversation, cardOrder, pagerOrder, readOrder, talkPane, lastSpeaker, frontOrder, messageParties } from './cardtalk.js';
import { pageTabs } from './taskpanes.js';
import { orderBlock, orderText } from './orderline.js';
import { icon as drawIcon, icon } from './icons.js';

const day = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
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

function iconButton(name, className, label, onClick) {
  const node = button(`icon-button ${className}`, '', onClick, label);
  node.title = label;
  node.append(drawIcon(name, 'ui-icon'));
  return node;
}

function titleBlock(task, save) {
  if (task.given) return element('span', 'details-title', task.title); // its keeper names it (CONCEPT.md §2.16)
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

function reportBlock(report, fields) {
  const box = element('div', 'details-report');
  for (const [key, value] of Object.entries(report)) {
    if (key === 'missing' || key === 'currency' || key === 'note' || !fields[key]) continue; // «Результат» is the page's last line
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

// The interlocutors at the bottom (2026-12-06): «Комментарии» first — the task's comments, the input writes one; a tap on
// a person opens their whole chat and the input answers them. Each tile with a chat shows its channel; a long press on
// one with several chats chooses the channel; the icon edits roles, «+» adds one. The chosen goes leftmost — after a
// swipe only once the owner types (cardpick.js).
function peopleStrip(task, { directory, conversations, views, save, onAdd, onFeed = () => {}, onOpenChat = () => {}, onChannel = () => false, talk }, order, state, chatFor) {
  const node = element('div', `task-people task-people-bottom${stripOpen ? ' open' : ''}`);
  const commenting = state.party === null;
  const feedTile = button(`person-tile feed-tile${commenting ? ' selected' : ''}`, '', onFeed, 'Комментарии задачи');
  feedTile.setAttribute('aria-pressed', String(commenting));
  feedTile.append(icon('note', 'feed-icon'), element('span', 'feed-name', 'Комментарии'));
  const chosen = [state.party].filter(Boolean);
  const front = frontOrder(order, state.party, !talk?.swiped);
  const channelOf = (party) => { const chat = chatFor(party); return chat ? channelBadge(accountInfo(chat.account), undefined, 14) : null; };
  const external = participantsBlock(task, { strip: true, views, nameOf: namer(directory, conversations, views), people: directory?.people ?? [],
    save, savePerson: directory?.savePerson, onAdd, menuGroup: 'chat', emptyLabel: 'Нет собеседников — «Связать», чтобы добавить',
    // A tap opens that person's chat; a long press chooses its channel.
    select: { order: front, selected: chosen, onSelect: onOpenChat, onHold: onChannel, channelOf } });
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

// The people of a task beside its list: each opens their own chat in the centre; «Вся переписка» — the whole card.
function sidePeople(task, parties, { nameOf, chatFor, ctx }) {
  const box = element('div', 'side-people');
  box.append(element('p', 'picker-section', 'Переписка'));
  const row = element('div', 'side-people-row');
  for (const party of parties) {
    const chip = button('chip suggest side-person', nameOf(party), () => ctx.onPartyChat?.(party), chatFor(party) ? 'Открыть чат' : 'Чата нет');
    chip.disabled = !chatFor(party);
    row.append(chip);
  }
  if (ctx.onWhole) row.append(button('link-button side-whole', task.messages?.length ? `Вся переписка · ${task.messages.length}` : 'Открыть целиком', ctx.onWhole));
  box.append(row);
  return box;
}

// The task card (owner, 2026-11-22): like a conversation — on top the title, the line of dates and the counterparty
// and the cuts; under them the conversation with the chosen interlocutor (or the task's comments); the interlocutors
// at the bottom. ctx.talk — the talk state (tasktalk.js talkNext; null — fresh); ctx.fold — the open cut; onFold(key),
// onShowTalk(), onTalk(party), onScope(scope), onChannel(party), onRetry(action id).
// ctx.part (2026-12-06, a wide screen): 'talk' — the centre: the title and the conversation, no tabs; 'page' — the right
// panel: the line of dates, the action bar and the task page, no title, conversation or people; 'side' (task views §7) —
// the right panel beside a list: the page with its title, and the people whose chats open in the centre (sideCtx).
export function taskDetails(original, ctx) {
  let task = original;
  const { views, save, saveTo, notify, projects, contexts = [], knownTags = [], newContext = null, doneCards, fields, cardSettings, directory, bar,
    conversations, onDone, talk, bubble, redraw, fold = null, onFold = () => {}, onShowTalk = () => {}, now = new Date(), part = null } = ctx;
  const box = element('div', 'details-task card-as-chat');
  // The people of the task's conversations join its tiles as plain members (a role or a mute saves them for good).
  const roled = taskParties(task, views);
  const extra = messageParties(task, conversations).filter((party) => !roled.external.includes(party));
  if (extra.length) task = { ...task, roles: { ...task.roles, members: [...(task.roles?.members ?? []), ...extra] } };
  const groups = extra.length ? taskParties(task, views) : roled;
  const muted = task.muted ?? [];
  const recent = cardOrder(groups.external, { stored: readOrder(task.id), lastAuthor: lastSpeaker(views, groups.external, muted) });
  const order = pagerOrder(recent, talk?.order);
  // Who the card talks with (tasktalk.js talkResolve): at opening the chat of the last writer who has one.
  const nameOf = namer(directory, conversations, views);
  const chatFor = (party) => cardChat(party, { taskViews: views, conversations, muted, channels: talk?.channels ?? {} });
  const reachable = (party) => Boolean(chatFor(party));
  const fallback = openingParties(views, groups.external, { reachable, recent, muted });
  const state = talkResolve(talk, { parties: groups.external, reachable, fallback });
  // The person whose chat shows; null — the task's comments and log (⚡ and every change with its time), like Doit.im.
  const selected = state.party;

  // The head on a phone (owner, 2026-11-30, «ничего не влезает»): ○ the title ⚡ and one row of tabs; the line «когда ·
  // срок · проект» goes into the screen's header (`headline`); the rest of the screen is the open tab's — the
  // conversation by default, or the subtasks, the description, the fields.
  const head = element('div', 'task-chat-head');
  const paged = part === 'page' || part === 'side';
  const shownBar = paged ? ctx.quick ?? bar : part === 'talk' ? null : bar;
  if (shownBar) {
    const actions = element('div', 'card-bar');
    actions.append(actionBar(task, shownBar));
    head.append(actions);
  }
  const counterparty = task.counterparty ? directory?.counterparties.find((item) => item.id === task.counterparty) : null;
  const counterpartyChip = counterparty ? button('chip suggest task-chip', `${counterparty.kind === 'address' ? '⌂' : '◆'} ${counterparty.title}`, () => directory?.onOpen?.(counterparty.id), 'Карточка контрагента') : null;
  const project = task.project ? projects.find((item) => item.id === task.project) : null;
  const contextTitle = task.context ? contexts.find((item) => item.id === task.context)?.title ?? null : null;
  const headline = metaLine(metaParts(task, { now, projectTitle: project?.title ?? null, contextTitle }), () => (ctx.onEdit ? ctx.onEdit() : onFold('page')));
  // ○ and the title: the round mark closes the task (and takes back a closed one), like every task manager.
  const titleRow = element('div', 'card-title-row');
  const closed = ['done', 'cancelled'].includes(task.status);
  const mark = button(`task-check icon-button card-done${closed ? ' checked' : ''}`, '', onDone, closed ? 'Вернуть в работу' : task.status === 'review' ? 'Проверил' : 'Готово');
  mark.append(element('span', 'task-check-ring'));
  titleRow.append(mark, titleBlock(task, save));
  // ✎ «Изменить» left of ⚡ (owner, 2026-12-06); 🔗 «Связать» here only when no right panel stands beside the title.
  const editButton = () => iconButton('edit', 'card-edit', 'Изменить задачу', () => ctx.onEdit?.());
  const linkButton = () => iconButton('link', 'card-link', 'Связать задачу', (event) => ctx.onLink?.(event.currentTarget));
  if (ctx.onEdit) titleRow.append(editButton());
  if (ctx.onLink && part === null) titleRow.append(linkButton());
  const focus = ctx.quick ?? bar; // ⚡: in work now (the one before is paused), again — a pause
  if (focus?.quick && isOpen(task)) titleRow.append(boltButton(task, () => (task.status === 'doing' ? focus.quick.pause(task) : focus.quick.start(task, focus.current)), 'task-now card-now'));
  const state2 = [task.status !== 'todo' && !(task.given && task.status === 'inbox') ? STATUSES[task.status] : '', task.resumeNote && task.resumeNote !== 'в работе' ? `дальше: ${task.resumeNote}` : ''].filter(Boolean);
  const card = doneCards.card(task);
  if (paged) {
    // The right panel starts with when and where (a tap — «Изменить») and ✎ 🔗 at its right; the title stays over the
    // conversation.
    const top = element('div', 'card-page-top');
    top.append(metaLine(metaParts(task, { now, projectTitle: project?.title ?? null, contextTitle }), () => (ctx.onEdit ? ctx.onEdit() : null)));
    const tools = element('div', 'card-page-tools');
    if (ctx.onEdit) tools.append(editButton());
    if (ctx.onLink) tools.append(linkButton());
    top.append(tools);
    head.prepend(top);
    if (part === 'side') {
      head.append(titleRow);
      if (state2.length) head.append(element('p', 'card-headline', state2.join(' · ')));
      if (card) head.append(card);
    }
  } else {
    head.append(titleRow);
    if (state2.length) head.append(element('p', 'card-headline', state2.join(' · ')));
    if (card) head.append(card);
    const draft = draftCard(task, { notify }); // #поручить: the text to the executor, to copy when there is no chat with them
    if (draft) head.append(draft);
  }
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

  // The tabs' bodies. «Задача» is Doit.im's task page (taskpage.js): the description, the subtasks,
  // then what Stream adds (people, counterparty, the recheck, the report) and the foot with the estimate and the bin; the
  // fields themselves are edited in the window «Изменить» (taskeditor.js, owner 2026-12-02).
  const contacts = () => {
    // A call and a map in one tap: the author from the directory, the counterparty's address.
    const person = directory && task.roles?.author ? personOf(task.roles.author, directory.people) : null;
    const links = directory ? contactLinks({ person, counterparty }) : [];
    if (!links.length) return null;
    const row = element('div', 'card-contacts');
    for (const link of links) {
      const node = Object.assign(document.createElement('a'), { className: `chip suggest card-contact ${link.kind}`, href: link.href });
      node.append(drawIcon(link.kind === 'tel' ? 'phone' : 'pin', 'chip-icon'), link.text);
      if (link.kind === 'map') { node.target = '_blank'; node.rel = 'noopener'; }
      row.append(node);
    }
    return row;
  };
  const pageTab = () => {
    const rest = [];
    // The task's order in the project's bot, or «Отдать в работу» (orderline.js).
    const order = ctx.orders ? orderBlock(task, { project, bots: ctx.orders.bots, onSend: (item, bot) => ctx.orders.open(item, bot, orderText(original, { nameOf, counterparty: counterparty?.title })) }) : null;
    if (order) rest.push(order);
    const recheck = recheckBlock();
    if (recheck) rest.push(recheck);
    // Who does what and for whom in a task given to me is its keeper's (CONCEPT.md §2.16).
    if (!task.given) rest.push(internalPeople(task, ctx, groups));
    if (directory && !task.filed && !task.given) rest.push(counterpartyLine(task, { ...directory, save }));
    const createdBy = { me: 'создано вами', system: 'создано автоматически' };
    const origin = createdBy[task.createdBy] ?? (task.given ? 'поручено вам' : null) ?? `создано разбором${task.confidence !== undefined ? ` · уверенность ${Math.round(task.confidence * 100)}%` : ''}`;
    rest.push(element('p', 'details-meta', `${origin} · ${clock.format(new Date(task.createdAt))}`));
    // The task before this one in the row (src/tasks/repeat.ts): its comments, works and report stay there.
    const before = task.repeat_of ? ctx.tasksById?.get(task.repeat_of) : null;
    if (before && ctx.onTask) rest.push(button('link-button', `Прошлый раз: ${day.format(new Date(before.doneAt ?? before.updatedAt))}`, () => ctx.onTask(before.id)));
    // The closing report (reportsheet.js): its fields here, «Результат» as the page's last line (taskpanes.js).
    if (task.status === 'done') {
      if (task.report) rest.push(element('p', 'picker-section', 'Отчёт'), reportBlock(task.report, fields));
      const label = task.report?.missing?.length ? 'Заполнить отчёт' : task.report ? 'Изменить отчёт' : 'Написать отчёт';
      if (!card) rest.push(button('link-button', label, () => doneCards.start(task)));
    }
    const shared = sharedBlock(task, { save, notify });
    return [...(shared ? [shared] : []), taskPage(task, { subtasks: checklistBlock(task, { save, saveTo, notify }), contacts: contacts(), foot: cardFoot(task, { save, quick: focus, now }), rest })];
  };
  const done = task.items?.filter((item) => item.done).length ?? 0;
  const tabs = [
    // «Задача · Комментарии · Лог» inside the page (taskpanes.js, owner 2026-12-06).
    { key: 'page', title: 'Задача', count: task.items?.length ? `${done}/${task.items.length}` : waitingProposals ? `ИИ ${waitingProposals}` : '',
      nodes: () => pageTabs(task, { page: pageTab, views, bubble, nameOf, viewOf: ctx.viewOf ?? (() => null), works: ctx.works ?? null, onComment: ctx.onComment ?? null,
        onMessage: ctx.onMessage ?? null, redraw }) },
    { key: null, title: 'Переписка', count: task.messages?.length ? String(task.messages.length) : '' },
  ];
  // Without chats (the tasks app) a phone shows the page alone: its own tabs hold the comments, and there are no interlocutors.
  const chatless = !has('chat');
  const strip = () => (chatless ? [] : [peopleStrip(task, ctx, recent, state, chatFor)]);
  const open = paged || (!part && chatless) ? tabs[0] : part === 'talk' ? null : tabs.find((tab) => tab.key === fold && tab.key !== null) ?? null;
  if (!part && !chatless) head.append(cardTabs(tabs, open?.key ?? null, (key) => (key === null ? onShowTalk() : key !== fold ? onFold(key) : null)));
  box.append(head);
  if (paged) {
    box.classList.add('card-page-panel');
    const body = element('div', 'card-tab-body tab-page');
    body.append(...open.nodes());
    box.append(body);
    if (part === 'side' && !chatless) box.append(sidePeople(task, groups.external.filter((party) => !muted.includes(party)), { nameOf, chatFor, ctx }));
  } else if (open) {
    // Another tab than the conversation: its body takes the screen; the people and the input stay below.
    const body = element('div', `card-tab-body tab-${open.key}`);
    body.setAttribute('role', 'tabpanel');
    body.append(...open.nodes());
    box.append(body, ...strip());
  }

  // The chosen person's whole chat, or the task's comments when nobody is (CONCEPT.md §5, 2026-12-06).
  const conversation = selected ? partyConversation(selected, conversations) : null;
  const name = selected ? nameOf(selected) : 'Комментарии задачи';
  if (!open) {
    box.append(talkPane({ task, party: selected, conversation, chat: selected ? chatFor(selected) : null, taskViews: views, bubble, name,
      onMode: redraw }));
    const audience = selected ? null : commentAudience(task, redraw);
    if (audience) box.append(audience);
    box.append(...strip());
  }
  // Where «Отправить» sends: the chat of the person shown, or nothing — a comment.
  const chats = selected ? [chatFor(selected)].filter(Boolean) : [];
  const hint = !selected && commentsShared(task) ? `Комментарий — увидит ${watchersOf(task).join(', ')}` : !selected ? recipientHint([]) : recipientHint(selected, chats[0] ? conversation : null, name, chats[0] ?? null);
  return { node: box, headline, order, talk: state, hint, chats, chatOf: chatFor, comments: !selected, conversation: selected ? conversation : null,
    parties: groups.external.filter((party) => !muted.includes(party)), name: nameOf };
}
