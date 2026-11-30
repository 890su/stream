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
import { workedMinutes } from './focus.js';
import { whenWindow } from './whenpicker.js';
import { dueChips } from './taskactions.js';
import { taskChips, filledFacts, factsLine } from './taskchips.js';
import { recheckList } from './recheck.js';
import { draftCard } from './taskdraft.js';
import { taskThread, recipientHint, talkResolve, cardChat, channelIcon, threadLabel, broadcastGroups, openingParties, threadWithComments } from './tasktalk.js';
import { partyConversation, cardOrder, pagerOrder, readOrder, talkPane, lastSpeaker, taskActivity, frontOrder, messageParties } from './cardtalk.js';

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
function peopleStrip(task, { directory, conversations, views, save, onTalk, onAdd, onScope = () => {}, onChannel = () => false, talk }, order, state, chatFor) {
  const node = element('div', 'task-people task-people-bottom');
  const byTask = state.scope === 'task';
  const toggle = button('icon-button card-talk-toggle', '💬', () => onScope(byTask ? 'chat' : 'task'), 'Переписка по задаче');
  toggle.setAttribute('aria-pressed', String(byTask));
  toggle.title = byTask ? 'По задаче: выберите, кому писать' : 'Вся переписка с одним человеком';
  const chosen = byTask ? state.chosen : [state.party].filter(Boolean);
  const front = byTask ? [...chosen, ...order.filter((party) => !chosen.includes(party))] : frontOrder(order, state.party, !talk?.swiped);
  const channelOf = (party) => { const chat = chatFor(party); return chat ? channelIcon(chat.account) : null; };
  const external = participantsBlock(task, { strip: true, views, nameOf: namer(directory, conversations, views), people: directory?.people ?? [],
    save, savePerson: directory?.savePerson, onAdd, menuGroup: 'chat', emptyLabel: 'Нет собеседников — записи идут в комментарии',
    select: { order: front, selected: chosen, onSelect: onTalk, onHold: onChannel, channelOf } });
  external.classList.add('task-external-people');
  node.append(toggle, external);
  return node;
}

// Я, ИИ, Система and their roles — in «Подробности».
function internalPeople(task, { directory, conversations, views, save }, groups) {
  const block = participantsBlock(task, { strip: true, views, nameOf: namer(directory, conversations, views), people: directory?.people ?? [],
    save, savePerson: directory?.savePerson, hideAdd: true, compactRoles: true, menuGroup: 'internal', select: { order: groups.internal, selected: null, onSelect: () => {} } });
  block.classList.add('task-internal-people');
  return block;
}

// The cuts of the card (owner, 2026-11-22): «Описание», «Чеклист», «Подробности» — one open at a time; 💬 folds them
// and shows the conversation. `fold` — the open one's key or null.
function cutsRow(cuts, fold, onFold, onShowTalk) {
  const row = element('div', 'card-cuts');
  for (const cut of cuts) {
    const on = fold === cut.key;
    const node = button(`card-cut${on ? ' open' : ''}`, cut.title, () => onFold(cut.key));
    node.setAttribute('aria-expanded', String(on));
    row.append(node);
  }
  const talk = button('icon-button card-talk-open', '', onShowTalk, 'Беседа');
  talk.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 3V7a2 2 0 0 1 1-2Z"/><path d="M8 10h8m-8 3h5"/></svg>';
  talk.setAttribute('aria-expanded', String(!fold));
  row.append(talk);
  return row;
}

// The foot of the head, like Doit.im: the estimate (hours and minutes, saved on leaving a field), the time in work
// from the history (⚡), 🗑 — cancelled, with «Вернуть» in the toast.
function cardFoot(task, { save, bar, now }) {
  const foot = element('div', 'card-foot');
  const estimate = task.estimate_min ?? 0;
  const field = (value, label, max) => {
    const input = Object.assign(document.createElement('input'), { type: 'number', min: 0, max, inputMode: 'numeric', className: 'details-input card-estimate', value: value ? String(value) : '' });
    input.placeholder = '0';
    input.setAttribute('aria-label', label);
    return input;
  };
  const hours = field(Math.floor(estimate / 60), 'Оценка: часы', 999);
  const minutes = field(estimate % 60, 'Оценка: минуты', 59);
  const store = () => {
    const next = Math.max(0, (Number(hours.value) || 0) * 60 + (Number(minutes.value) || 0));
    if (next !== estimate) save({ op: 'update', estimate_min: next || null });
  };
  hours.onchange = store;
  minutes.onchange = store;
  const label = element('label', 'card-estimate-label');
  label.append(element('span', '', 'Оценка'), hours, element('span', '', 'ч'), minutes, element('span', '', 'мин'));
  foot.append(label);
  const worked = workedMinutes(task, now);
  if (worked) foot.append(element('span', 'card-worked', `⚡ ${worked >= 60 ? `${Math.floor(worked / 60)} ч ${worked % 60} мин` : `${worked} мин`}`));
  if (isOpen(task)) {
    const trash = button('icon-button card-trash', '🗑', () => {
      if (bar?.quick) bar.quick.act(task, { status: 'cancelled' }, `В корзине: «${task.title}»`);
      else save({ op: 'update', status: 'cancelled' });
    }, 'В корзину (отменить задачу)');
    trash.title = 'В корзину';
    foot.append(trash);
  }
  return foot;
}

// The task card (owner, 2026-11-22): like a conversation — on top the title, the line of dates and the counterparty
// and the cuts; under them the conversation with the chosen interlocutor (or the task's comments); the interlocutors
// at the bottom. ctx.talk — the talk state (tasktalk.js talkNext; null — fresh); ctx.fold — the open cut; onFold(key),
// onShowTalk(), onTalk(party), onScope(scope), onChannel(party), onReply(view), onRetry(action id).
export function taskDetails(original, ctx) {
  let task = original;
  const { views, save, saveTo, notify, projects, doneCards, fields, cardSettings, directory, bar,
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

  const head = element('div', 'task-chat-head');
  if (bar) {
    const actions = element('div', 'card-bar');
    actions.append(actionBar(task, bar));
    head.append(actions);
  }
  // ○ and the title: the round mark closes the task (and takes back a closed one), like every task manager.
  // Like Doit.im (owner, 2026-11-30): the box, the date and the project above the title — what is set, a tap opens
  // «✎ Изменить»; then ○ and the title with ⚡; the subtasks right under it; the estimate and 🗑 below the cuts.
  const counterparty = task.counterparty ? directory?.counterparties.find((item) => item.id === task.counterparty) : null;
  const counterpartyChip = counterparty ? button('chip suggest task-chip', `${counterparty.kind === 'address' ? '⌂' : '◆'} ${counterparty.title}`, () => directory?.onOpen?.(counterparty.id), 'Карточка контрагента') : null;
  const project = task.project ? projects.find((item) => item.id === task.project) : null;
  const facts = factsLine(filledFacts(task, { now, repeats: cardSettings?.repeats ?? [], projectTitle: project?.title ?? null, counterpartyTitle: counterparty?.title ?? null }),
    () => { if (fold !== 'more') onFold('more'); });
  if (facts) head.append(facts);
  const titleRow = element('div', 'card-title-row');
  const closed = ['done', 'cancelled'].includes(task.status);
  const mark = button(`task-check icon-button card-done${closed ? ' checked' : ''}`, '', onDone, closed ? 'Вернуть в работу' : task.status === 'review' ? 'Проверил' : 'Готово');
  mark.append(element('span', 'task-check-ring'));
  titleRow.append(mark, titleBlock(task, save));
  const lightningCtx = ctx.quick ?? bar;
  if (lightningCtx?.quick && isOpen(task)) {
    const doing = task.status === 'doing';
    const lightning = button(`task-now card-now${doing ? ' on' : ''}`, '⚡', () => (doing ? lightningCtx.quick.pause(task) : lightningCtx.quick.start(task, lightningCtx.current)), doing ? 'Пауза' : 'В работу сейчас');
    lightning.title = doing ? 'В работе — пауза' : 'В работу сейчас (Doit Now)';
    titleRow.append(lightning);
  }
  head.append(titleRow);
  if (task.status !== 'todo') head.append(element('p', 'card-headline', STATUSES[task.status]));
  if (task.resumeNote && task.resumeNote !== 'в работе') head.append(element('p', 'card-next', `дальше: ${task.resumeNote}`));
  const subtasks = checklistBlock(task, { save, saveTo, notify });
  if (subtasks) head.append(subtasks);
  const card = doneCards.card(task);
  if (card) head.append(card);
  const draft = draftCard(task, { notify }); // #поручить: the text to the executor, to copy when there is no chat with them
  if (draft) head.append(draft);
  // «✨ Сверить с перепиской» (recheck.js): the record against its conversations — only proposals, ✓ ✕ under the button;
  // it lives in «Подробности», whose title counts the waiting proposals.
  const recheckBlock = () => {
    if (!ctx.recheck || !task.messages?.length) return null;
    const recheck = element('div', 'card-recheck');
    const run = button('link-button card-recheck-run', ctx.recheck.busy ? '✨ Сверяю…' : '✨ Сверить с перепиской', ctx.recheck.run);
    run.disabled = Boolean(ctx.recheck.busy);
    recheck.append(run);
    const list = recheckList(ctx.recheck);
    if (list) recheck.append(list);
    return recheck;
  };
  const waitingProposals = ctx.recheck?.proposals?.length ?? 0;

  // The cuts.
  const description = () => {
    const nodes = [descriptionBlock(task, save)];
    // A call and a map in one tap: the author from the directory, the counterparty's address.
    const person = directory && task.roles?.author ? personOf(task.roles.author, directory.people) : null;
    const links = directory ? contactLinks({ person, counterparty }) : [];
    if (links.length) {
      const contacts = element('div', 'card-contacts');
      for (const link of links) {
        const node = Object.assign(document.createElement('a'), { className: `chip suggest card-contact ${link.kind}`, href: link.href, textContent: `${link.kind === 'tel' ? '📞' : '📍'} ${link.text}` });
        if (link.kind === 'map') { node.target = '_blank'; node.rel = 'noopener'; }
        contacts.append(node);
      }
      nodes.push(contacts);
    }
    return nodes;
  };
  const more = () => {
    // The fields first: the box with its day and time, the due (the «Когда?» window), then when, project,
    // counterparty, repeat — each a tap to change.
    const nodes = isOpen(task) ? [whenWindow(task, { now,
      onBox: (change) => { if (Object.keys(change).length) save({ op: 'update', ...change }); },
      onDue: (due) => save({ op: 'update', due }), onClose: () => onFold('more') })] : [];
    nodes.push(taskChips(task, { save, now, dueChips, settings: cardSettings, project: projectLine(task, { projects, save }), counterparty: counterpartyChip }));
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
  const cuts = [
    { key: 'description', title: task.note ? 'Описание' : 'Описание +', nodes: description },
    { key: 'more', title: waitingProposals ? `✎ Изменить ✨${waitingProposals}` : '✎ Изменить', nodes: more },
  ];
  head.append(cutsRow(cuts, fold, onFold, onShowTalk));
  const open = cuts.find((cut) => cut.key === fold);
  if (open) {
    const body = element('div', `card-cut-body cut-${open.key}`);
    body.append(...open.nodes());
    head.append(body);
  }
  head.append(cardFoot(task, { save, bar: lightningCtx, now }));
  box.append(head);

  // «По задаче» — always the shared thread: the task's messages of every conversation with folded context, «кто → кому
  // · канал», a broadcast as one entry with a mark per recipient, and the task's comments by time; or the chosen one's
  // whole conversation, the task's comments when nobody is (CONCEPT.md §5, 2026-11-25).
  const conversation = selected ? partyConversation(selected, conversations) : null;
  const thread = byTask ? threadWithComments(broadcastGroups(taskThread(views, conversations)).map((item) => ({ ...item,
    label: threadLabel(item.view, nameOf, item.recipients ?? []),
    deliveries: item.deliveries?.map((entry) => ({ ...entry, channel: channelIcon(entry.account) })) })), views) : [];
  const name = selected ? nameOf(selected) : byTask ? 'По задаче' : 'Комментарии задачи';
  box.append(talkPane({ task, party: selected, conversation, taskViews: views, bubble, name, scope: byTask ? 'task' : state.scope === 'task' ? 'chat' : state.scope, thread,
    onScope: ctx.onScope ?? (() => {}), onReply: ctx.onReply ?? (() => {}), onRetry: ctx.onRetry ?? (() => {}),
    log: taskActivity(task), unlink: (ids) => save({ op: 'update', remove: [ids].flat() }), onMode: redraw }));
  box.append(peopleStrip(task, ctx, recent, state, chatFor));
  // Where «Отправить» sends: each chosen person's chat (two or more — one broadcast), the chat's person, or nothing.
  const chats = !selected ? [] : byTask ? state.chosen.map(chatFor).filter((chat, index, list) => chat && list.findIndex((other) => other?.key === chat.key) === index)
    : [chatFor(selected)].filter(Boolean);
  const hint = !selected ? recipientHint([]) : byTask && state.chosen.length > 1 ? recipientHint(state.chosen.map(nameOf))
    : recipientHint(selected, chats[0] ? conversation : null, name, chats[0] ?? null);
  return { node: box, order, talk: state, hint, chats, chatOf: chatFor, comments: !selected, conversation: !byTask && selected ? conversation : null,
    parties: groups.external.filter((party) => !muted.includes(party)), name: nameOf };
}
