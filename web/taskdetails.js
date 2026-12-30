// The task card (owner, 2026-12-24): the page — everything of the task in one scroll (taskpage.js): fields as chips (cardfields.js),
// the description, the subtasks, «Ход работы» (processpane.js) — and, when the task has people, the conversation with one of them
// (a chat is linked by its contact in a role — «Связать»). The input writes where the owner looks: into the task, or to the person.
import { subtasksBlock } from './subtasks.js';
import { stageBar } from './stagebar.js';
import { orderActionBlock } from './orderactions.js';
import { personOf } from './contacts.js';
import { contactLinks } from './taskcard.js';
import { taskParties, participantsBlock, participants } from './participants.js';
import { leaveChange } from './chatlinks.js';
import { partyName, PARTY_LABELS } from './parties.js';
import { STATUSES, statusWord, isOpen, itemsProgress } from './taskfold.js';
import { boltButton } from './cardparts.js';
import { fieldChips, fieldRow } from './cardfields.js';
import { processPane } from './processpane.js';
import { taskPage, noteBlock } from './taskpage.js';
import { offerRow } from './foundrow.js';
import { recheckList } from './recheck.js';
import { has } from './features.js';
import { sharedBlock } from './sharedblock.js';
import { commentsShared, readersOf } from './given.js';
import { draftCard } from './taskdraft.js';
import { accountInfo, channelBadge } from './channels.js';
import { recipientHint, talkResolve, cardChat, openingParties } from './tasktalk.js';
import { partyConversation, cardOrder, pagerOrder, readOrder, talkPane, lastSpeaker, frontOrder, messageParties } from './cardtalk.js';
import { resultLine } from './taskpanes.js';
import { COUNTED } from './reportsheet.js';
import { familyWorks, stepsOf } from './family.js';
import { writeHint } from './quickwrite.js';
import { orderBlock, orderText } from './orderline.js';
import { icon as drawIcon } from './icons.js';
import { sideTalk, chooseTalk, newestParty } from './sidetabs.js';
import { cutOpen, setCut, cutFacts, cutLine, cutSections } from './taskcut.js';
import { chatCard } from './chatcard.js';
import { element, button } from './dom.js';

const WEEK = 7 * 86_400_000;
const day = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function iconButton(name, className, label, onClick) {
  const node = button(`icon-button ${className}`, '', onClick, label);
  node.title = label;
  node.append(drawIcon(name, 'ui-icon'));
  return node;
}

function titleBlock(task, save) {
  if (task.given) return element('span', 'details-title', task.title); // its keeper names it (CONCEPT.md §2.16)
  const title = button('details-title', task.title, () => {
    // The whole title, up to four lines and then a scroll (owner, 2026-12-24); Enter saves, Escape leaves it as it was.
    const form = element('form', 'details-rename');
    const input = Object.assign(document.createElement('textarea'), { value: task.title, maxLength: 200, enterKeyHint: 'done', rows: 1 });
    input.setAttribute('aria-label', 'Название задачи');
    const fit = () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight + 2}px`; };
    input.addEventListener('input', fit);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); form.replaceWith(titleBlock(task, save)); }
    });
    queueMicrotask(fit);
    form.append(input, button('link-button', 'Готово', () => form.requestSubmit()));
    form.onsubmit = (event) => {
      event.preventDefault();
      const next = input.value.replace(/\s*\n\s*/g, ' ').trim();
      if (next && next !== task.title) save({ op: 'update', title: next });
      form.replaceWith(titleBlock({ ...task, title: next || task.title }, save));
    };
    title.replaceWith(form);
    input.focus();
    input.select();
  }, 'Переименовать задачу');
  return title;
}

// `counted` — the task has report lines: their totals stand over «Ход работы», the numbers are not said twice.
function reportBlock(report, fields, counted) {
  const box = element('div', 'details-report');
  for (const [key, value] of Object.entries(report)) {
    if (key === 'missing' || key === 'currency' || key === 'note' || !fields[key] || (counted && COUNTED.includes(key))) continue; // «Результат» is the page's last line
    const shown = fields[key].type === 'money' ? `${value} ${report.currency ?? ''}`.trim()
      : fields[key].type === 'datetime' ? clock.format(new Date(value)) : Array.isArray(value) ? value.join(' ') : String(value);
    box.append(element('div', 'details-fact', `${fields[key].title}: ${shown}`));
  }
  const missing = (report.missing ?? []).filter((key) => !counted || !COUNTED.includes(key));
  if (missing.length) box.append(element('div', 'details-fact muted', `Не заполнено: ${missing.map((key) => fields[key]?.title ?? key).join(', ')}`));
  return box;
}

export { personParty } from './parties.js'; // moved: the action bar types people in too (taskbar.js)

// A participant's name: the directory's, else their conversation's title, else as the messages say.
export const namer = (directory, conversations, views) => (party) => directory?.people.find((person) => person.status !== 'deleted' && person.points.includes(party))?.name
  ?? (!Object.hasOwn(PARTY_LABELS, party) ? partyConversation(party, conversations)?.title : null) ?? partyName(party, views);

// The interlocutors under «Переписка» (2026-12-06; «Комментарии» left for «Процесс», owner 2026-12-19): a tap on a person
// opens their whole chat and the input answers them. Each tile with a chat shows its channel; a long press on
// one with several chats chooses the channel; the icon edits roles, «+» adds one. The chosen goes leftmost — after a
// swipe only once the owner types (cardpick.js).
function peopleStrip(task, { directory, conversations, views, save, onAdd, onOpenChat = () => {}, onChannel = () => false, talk, act, onPerson = null }, order, state, chatFor) {
  const node = element('div', `task-people task-people-bottom${stripOpen ? ' open' : ''}`);
  const chosen = state.off ? [] : [state.party].filter(Boolean);
  const front = frontOrder(order, state.party, !talk?.swiped);
  const channelOf = (party) => { const chat = chatFor(party); return chat ? channelBadge(accountInfo(chat.account), undefined, 14) : null; };
  const external = participantsBlock(task, { strip: true, views, nameOf: namer(directory, conversations, views), people: directory?.people ?? [],
    save, savePerson: directory?.savePerson, onAdd, menuGroup: 'chat', emptyLabel: 'Нет собеседников — «Связать», чтобы добавить',
    // A tap opens that person's chat; a long press chooses its channel.
    select: { order: front, selected: chosen, onSelect: onOpenChat, onHold: onChannel, channelOf, onPerson,
      // × on a tile not chosen (owner, 2026-12-24): out of the task, with «Вернуть».
      onRemove: act ? (party) => act(task, leaveChange(task, party, partyConversation(party, conversations)), `Убран из задачи: ${namer(directory, conversations, views)(party)}`) : null } });
  external.classList.add('task-external-people');
  node.append(external);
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

// ctx.talk — the talk state (tasktalk.js talkNext; null — fresh); ctx.fold — the open view ('page' | null — the talk); onFold(key),
// onShowTalk(), onChannel(party); onField(key) — opens a field of the page (fieldsheet.js), onMenu(anchor) — ⋯, onDate(found) — sets a
// date found in words, act(task, change, message) — a change with «Вернуть».
// ctx.part (docs/architecture/task-page.md): null — a phone's #task-screen: the page with the cut, its head goes to the screen's top
// bar (`headline`); 'side' — a computer's right panel and its centre (⤢): the page with the cut under a head of its own, the chat
// with the person picked, an input of its own (sideCtx, panelinput.js); 'page' — a phone's right panel slid over an open task: the
// whole page without a cut; 'chat' — the right panel beside an open chat: the page edited in place, no conversation (chatcard.js).
export function taskDetails(original, ctx) {
  let task = original;
  const { views, save, notify, projects, contexts = [], doneCards, fields, directory, bar,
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

  // The head: ☐, the title, ⚡. A phone puts it into the screen's header (`headline`) with its ⋯; a phone's panel over the task
  // (`page`) has no head of its own, a computer's view (`side`) has it on top.
  const head = element('div', 'task-chat-head');
  const paged = part === 'page' || part === 'side' || part === 'chat';
  const ownHead = part === 'side' || part === 'chat'; // ☐, the title, ⋯ and the description on top of the panel
  const counterparty = task.counterparty ? directory?.counterparties.find((item) => item.id === task.counterparty) : null;
  const project = task.project ? projects.find((item) => item.id === task.project) : null;
  const closed = ['done', 'cancelled'].includes(task.status);
  const mark = button(`task-check icon-button card-done${closed ? ' checked' : ''}`, '', onDone, closed ? 'Вернуть в работу' : task.status === 'review' ? 'Проверил' : 'Готово');
  mark.title = mark.getAttribute('aria-label');
  mark.append(element('span', 'task-check-ring'));
  const state2 = [task.status !== 'todo' && !task.stageNow && !(task.given && task.status === 'inbox') ? statusWord(task) : '', task.resumeNote && task.resumeNote !== 'в работе' ? `дальше: ${task.resumeNote}` : ''].filter(Boolean);
  const titleCell = element('div', 'card-title-cell');
  titleCell.append(titleBlock(task, save));
  if (state2.length) titleCell.append(element('p', 'card-headline', state2.join(' · ')));
  const titleRow = element('div', 'card-title-row');
  if (!task.remote) titleRow.append(mark);
  titleRow.append(titleCell);
  const focus = ctx.quick ?? bar; // ⚡: in work now (the one before is paused), again — a pause
  if (focus?.quick && isOpen(task)) titleRow.append(boltButton(task, () => (task.status === 'doing' ? focus.quick.pause(task) : focus.quick.start(task, focus.current)), 'task-now card-now'));
  const card = doneCards.card(task);
  if (ownHead) {
    const tools = element('div', 'card-page-tools');
    tools.append(iconButton('more', 'card-menu', 'Действия с задачей', (event) => ctx.onMenu?.(event.currentTarget)));
    titleRow.append(tools);
    head.append(titleRow);
    // The description in small words under the title (owner, 2026-12-24, docs/plans/2026-12-24-desktop-task-prototype).
    const note = noteBlock(task, { save, onDate: closed ? null : ctx.onDate ?? null, redraw, hint: true });
    if (note) { note.classList.add('task-note-head'); head.append(note); }
  }
  if (!paged) {
    if (card) head.append(card);
    const draft = draftCard(task, { notify }); // #поручить: the text to the executor, to copy when there is no chat with them
    if (draft) head.append(draft);
  } else if (ownHead && card) head.append(card);
  // «✨ Сверить с перепиской» (recheck.js, started from ⋯): its proposals with ✓ ✕ wait on top of the page.
  const recheckBlock = () => {
    if (!ctx.recheck || (!ctx.recheck.busy && !ctx.recheck.proposals?.length)) return null;
    const recheck = element('div', 'card-recheck');
    if (ctx.recheck.busy) recheck.append(element('p', 'details-meta', 'Сверяю с перепиской…'));
    const list = recheckList(ctx.recheck);
    if (list) recheck.append(list);
    return recheck;
  };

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
  const chatless = !has('chat');
  const talkable = !chatless && groups.external.some(reachable); // a name without a chat is nobody to talk with
  const panes = { views, bubble, nameOf, viewOf: ctx.viewOf ?? (() => null), works: ctx.works ?? null, onComment: ctx.onComment ?? null, onMessage: ctx.onMessage ?? null, onDate: closed ? null : ctx.onDate ?? null, redraw };
  const feedInCentre = part === 'page' && !talkable; // nobody to talk with: «Ход работы» stands on the task screen under a phone's panel
  // The parts of the page: what waits on top (the parent, an order, the stages, «Принять»), the fields' chips, what closes it.
  const pageTop = () => {
    const top = [];
    if (task.parentTask) top.push(button('link-button task-parent', `↳ ${task.parentTask.title}`, () => ctx.onTask?.(task.parentTask.id), `Часть задачи «${task.parentTask.title}»: открыть`));
    const shared = sharedBlock(task, { save, notify, give: false }); // «Поручить» is the field «Исполнитель»
    if (shared) top.push(shared);
    if (task.afterTask) top.push(button('link-button task-parent', `После «${task.afterTask.title}»`, () => ctx.onTask?.(task.afterTask.id), `Ждёт задачу «${task.afterTask.title}»: открыть`));
    const stages = task.remote ? null : stageBar(task, { onStage: ctx.onStage, onFinish: onDone });
    if (stages) top.push(stages);
    if (task.status === 'inbox' && !task.given && !closed && !task.remote) {
      const accept = button('chip suggest page-accept', 'Принять', () => ctx.act?.(task, { status: 'todo' }, `Принята: «${task.title}»`));
      top.push(accept);
    }
    // The task's order in the project's bot, or «Отдать в работу» (orderline.js).
    const order = ctx.orders ? orderBlock(task, { project, bots: ctx.orders.bots, onSend: (item, bot) => ctx.orders.open(item, bot, orderText(original, { nameOf, counterparty: counterparty?.title })) }) : null;
    if (order) top.push(order);
    if (task.remote) top.push(orderActionBlock(task, notify));
    const recheck = recheckBlock();
    if (recheck) top.push(recheck);
    return top;
  };
  const pageChips = () => {
    const doing = task.roles?.executors ?? [];
    const others = [...groups.external, ...groups.internal].filter((party) => party !== 'me' && !doing.includes(party));
    const chips = fieldChips(task, { now, projectTitle: project?.title ?? null, sectionTitle: project?.sections?.find((item) => item.id === task.section)?.title ?? null,
      contextTitle: task.context ? contexts.find((item) => item.id === task.context)?.title ?? null : null, clientTitle: counterparty?.title ?? null, nameOf, others,
      // The tasks app (design 2026-12-25-tasks-app-manager): no project, context or tags; the day and priority with «Сегодня и Фокус», shared ones
      // without a repeat or estimate of one's own.
      without: [...(directory && !task.filed ? [] : ['client']), ...(has('own') ? [] : ['project', 'context', 'tags', ...(task.given ? ['repeat', 'estimate'] : []), ...(has('focus') ? [] : ['start', 'priority'])])] });
    return chips;
  };
  const pageRest = () => {
    const rest = [];
    // The task before this one in the row (src/tasks/repeat.ts): its records and report stay there.
    const before = task.repeat_of ? ctx.tasksById?.get(task.repeat_of) : null;
    if (before && ctx.onTask) rest.push(button('link-button', `Прошлый раз: ${day.format(new Date(before.doneAt ?? before.updatedAt))}`, () => ctx.onTask(before.id)));
    // The closing report (reportsheet.js): its fields and «Результат».
    if (task.status === 'done') {
      if (task.report) rest.push(reportBlock(task.report, fields, familyWorks(task).length > 0));
      if (!card && !task.given && !task.remote) rest.push(button('link-button', task.report?.missing?.length ? 'Заполнить отчёт' : task.report ? 'Изменить отчёт' : 'Написать отчёт', () => doneCards.start(task)));
    }
    const result = resultLine(task);
    if (result) rest.push(result);
    return rest;
  };
  const steps = () => subtasksBlock(task, { save, nameOf, now, onStep: ctx.onStep, onStepWho: ctx.onStepWho, onStepDone: ctx.onStepDone });
  const lastAt = (party) => partyConversation(party, conversations)?.views?.filter((view) => !view.deleted).at(-1)?.event.ts ?? '';
  const offerOf = (view) => (panes.onDate && view.event.author !== 'me' && now - new Date(view.event.ts) < WEEK ? offerRow(view.text ?? '', view.event.ts, task, view.id, { onPick: panes.onDate, redraw }) : null);
  // The right panel next to the centre's conversation (a phone's panel over a task): the whole page as before.
  const pageNode = () => taskPage(task, { top: pageTop(), fields: fieldRow(pageChips(), (key) => ctx.onField?.(key), task.id), contacts: contacts(), subtasks: steps(), rest: pageRest(),
    feed: feedInCentre ? null : processPane(task, { ...panes, form: paged }), save, onDate: panes.onDate, redraw, note: 'top' });

  // The task's page with its cut (owner, 2026-12-24, docs/plans/2026-12-24-task-cut-prototype) — a phone and a computer's panel alike: the
  // stages, one line of the main facts with a round button; unfolded — «Когда · Люди · Подзадачи · Ещё» and «Ход работы», folded — the
  // conversation with the person shown (a computer: the newest chat, sidetabs.js; a phone: the card's talk, cardpick.js), the tiles over
  // the input; with nobody to talk with — «Ход работы».
  let selected = null;
  let open = 'page';
  let readable = null;
  // «Контакты» of the chat's card (owner, 2026-12-30): the tiles of every participant — the people of the task's messages too —, each
  // with its channel, name and role icons, × at the right; the icons open the roles, the name the person's card one step deeper.
  const chatTiles = () => {
    const channelOf = (party) => { const chat = chatFor(party); return chat ? channelBadge(accountInfo(chat.account), undefined, 16) : null; };
    return participantsBlock(task, { wrap: true, hideAdd: true, views, nameOf, people: directory?.people ?? [], save, savePerson: directory?.savePerson, menuGroup: 'chatcard',
      emptyLabel: 'Только вы — значок справа добавляет контакт', select: { order: participants(task).map((item) => item.party), selected: [], channelOf,
        onSelect: (party) => (party === 'me' || Object.hasOwn(PARTY_LABELS, party) || !ctx.onPerson ? false : ctx.onPerson(party)),
        onRemove: ctx.act ? (party) => ctx.act(task, leaveChange(task, party, partyConversation(party, conversations)), `Убран из задачи: ${nameOf(party)}`) : null } });
  };
  if (part === 'chat') {
    // The open chat's task beside it (owner, 2026-12-30, docs/plans/2026-12-30-chat-task-panel-design.md): everything edited in place,
    // no conversation, no tiles of people, the input writes into the task — the chat is in the centre.
    box.append(head);
    box.classList.add('card-page-panel', 'chat-card');
    box.append(chatCard(task, { top: pageTop(), chips: pageChips(), onField: (key) => ctx.onField?.(key), links: contacts(),
      people: chatless ? null : chatTiles(), onAdd: ctx.onAdd ?? null, subtasks: steps(),
      feed: processPane(task, { ...panes, form: false }), rest: pageRest() }));
    const input = ctx.panelInput?.(task, 'details', null);
    if (input) box.append(input);
    return { node: box, headline: null, tab: 'page', order: [], talk: state, hint: writeHint(task), chats: [], chatOf: chatFor, comments: true, conversation: null, readable: null,
      parties: groups.external.filter((party) => !muted.includes(party)), name: nameOf };
  }
  if (part === 'side' || part === null) {
    const unfolded = cutOpen(task.id);
    const reach = chatless ? [] : groups.external.filter((party) => !muted.includes(party) && chatFor(party));
    let off = false;
    if (part === 'side') {
      const talk = sideTalk(task.id);
      selected = reach.includes(talk.party) ? talk.party : newestParty(reach, lastAt);
      off = Boolean(talk.off && talk.party === selected);
    } else if (reach.length) {
      selected = reach.includes(state.party) ? state.party : [fallback].flat().find((party) => reach.includes(party)) ?? newestParty(reach, lastAt);
      off = Boolean(state.off);
    }
    box.append(head);
    box.classList.add('cut-page');
    if (part === 'side') box.classList.add('card-page-panel');
    const body = element('div', 'card-tab-body cut-body');
    if (part === null) {
      const note = noteBlock(task, { save, onDate: panes.onDate, redraw, hint: true });
      if (note) { note.classList.add('task-note-head'); body.append(note); }
    }
    const chips = pageChips();
    const count = participants(task).filter((item) => item.party !== 'me' && !Object.hasOwn(PARTY_LABELS, item.party)).length;
    body.append(...pageTop(), cutLine(task.id, cutFacts(chips, { steps: stepsOf(task).length ? itemsProgress(task) : '', people: count }), () => redraw()));
    let conversation = null;
    if (unfolded) {
      body.append(cutSections(task, chips, { onField: (key) => ctx.onField?.(key), people: ctx.people ? ctx.people(redraw) : null, subtasks: steps() }));
      const links = contacts();
      if (links) body.append(links);
      body.append(...pageRest(), processPane(task, { ...panes, form: false }));
    } else if (selected) {
      box.classList.add('cut-folded'); // the top stays, the conversation scrolls by itself
      conversation = partyConversation(selected, conversations);
      const pane = talkPane({ task, party: selected, conversation, chat: chatFor(selected), taskViews: views, bubble, name: nameOf(selected), onMode: redraw, offer: offerOf });
      readable = pane.readable;
      body.append(pane.node);
    } else body.append(processPane(task, { ...panes, form: false }));
    box.append(body);
    if (reach.length) {
      // Another interlocutor folds the details: their chat is what is wanted (owner, 2026-12-24).
      const choose = part === 'side' ? (party) => { chooseTalk(task.id, party, selected); setCut(task.id, false); redraw(); }
        : (party) => { setCut(task.id, false); ctx.onOpenChat?.(party); };
      box.append(peopleStrip(task, { ...ctx, ...(part === 'side' ? { talk: null, onChannel: () => false } : {}), onOpenChat: choose }, part === 'side' ? reach : recent,
        { ...state, party: selected, off }, chatFor));
    }
    if (part === 'side') {
      const input = ctx.panelInput?.(task, selected ? 'chats' : 'details', selected ? { party: selected, off, chat: chatFor(selected), conversation, name: nameOf(selected) } : null);
      if (input) box.append(input);
      return { node: box, headline: null, tab: 'page', order: [], talk: state, hint: writeHint(task), chats: [], chatOf: chatFor, comments: false, conversation: null, readable,
        parties: groups.external.filter((party) => !muted.includes(party)), name: nameOf };
    }
    open = selected && !unfolded ? 'talk' : 'page';
    state.off = off;
  } else {
    box.append(head);
    box.classList.add('card-page-panel');
    const body = element('div', 'card-tab-body tab-page');
    body.append(pageNode());
    box.append(body);
  }

  // Where «Отправить» sends: the chat of the person shown, else a comment of the task (CONCEPT.md §2.14 «Процесс»).
  const conversation = selected ? partyConversation(selected, conversations) : null;
  const chats = selected && !state.off ? [chatFor(selected)].filter(Boolean) : [];
  const hint = selected && state.off ? `Заметка в чате · ${nameOf(selected)}` : selected ? recipientHint(selected, chats[0] ? conversation : null, nameOf(selected), chats[0] ?? null)
    : isOpen(task) ? writeHint(task) : commentsShared(task) ? `Комментарий — увидит ${readersOf(task).join(', ')}` : 'Заметка';
  const drawnTalk = selected ? { ...state, party: selected, chosen: state.off ? [] : [selected] } : state;
  return { node: box, headline: paged ? null : titleRow, tab: open, order, talk: drawnTalk, hint, chats, chatOf: chatFor, comments: !selected, conversation, readable,
    parties: groups.external.filter((party) => !muted.includes(party)), name: nameOf };
}

