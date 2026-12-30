// A tile of the «Беседы» list (CONCEPT.md §5, docs/plans/2026-11-20-queue-and-task-screen-design.md; reworked
// 2026-12-02): on the left — the channel's icon with its short caption («BY», «PL»), the contact; the conversation's one
// active task (with «?» when the AI chose it) or «Активных задач: N ⌄» (tilespread.js); two lines of the last message; a small
// line — «❓ …» (the AI's newest waiting question, v21) or what holds it, the counterparty, a tag or two. On the right,
// top down: the time, a round badge with the number of unread messages (like Telegram's), an hourglass with how long it
// waits — minutes, hours or days, nothing else. A tile of a conversation that waits for nothing (`archived`) says when it
// was handled or until when it is snoozed. tileTask, pickTask and tileFacts are pure (tested in node); convRow builds the DOM.
import { isNote } from './notes.js';
import { snippet } from './projection.js';
import { isOpen, dueState } from './taskfold.js';
import { conversationQuestions, shortAsk } from './askline.js';
import { setIcon, icon } from './icons.js';
import { channelInfo, channelBadge } from './channels.js';
import { tileTaskLine } from './tilespread.js';
import { element } from './dom.js';

const time = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const KIND_ICONS = { chat: 'chat', group: 'group', phone: 'phone', me: 'note' };

const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
export const tasksLabel = (n) => `${n} ${plural(n, 'задача', 'задачи', 'задач')}`;

// Urgency of open tasks: overdue, due today, waiting for a decision, then the most recently changed (topic.js too).
export function byUrgency(now = new Date()) {
  const rank = (task) => {
    const due = dueState(task, now);
    return due === 'overdue' ? 0 : due === 'today' ? 1 : ['inbox', 'review'].includes(task.status) ? 2 : 3;
  };
  return (a, b) => rank(a) - rank(b) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
}

// The task a swipe or a tap opens: the most urgent open one (byUrgency).
export function pickTask(conversation, now = new Date()) {
  return conversation.tasks.filter((task) => isOpen(task) && !task.filed).sort(byUrgency(now))[0] ?? null;
}

// The task of a tile: the most urgent open one holding a waiting message — the AI put it there (`guessed`) —, else
// the conversation's most urgent open task, else null.
export function tileTask(conversation, now = new Date()) {
  const pending = new Set((conversation.queue?.pending ?? []).map((view) => view.id));
  const real = conversation.tasks.filter((task) => !task.unconfirmed); // the AI's unconfirmed task is the topic's offer, not its task
  const holding = real.filter((task) => (task.messages ?? []).some((id) => pending.has(id)));
  const guessed = pickTask({ tasks: holding }, now);
  if (guessed) return { task: guessed, guessed: true };
  const task = pickTask({ tasks: real }, now);
  return task ? { task, guessed: false } : null;
}

// The tasks a tile lists: the head's list when the feed gave it (`chatTasks`, chatlinks.js — its messages' tasks and those its
// person has a role in, owner 2026-12-30), else its messages' tasks.
export const listedTasks = (conversation, now = new Date()) => conversation.chatTasks ?? tileTasks(conversation, now);

// Every open task of a conversation, in the order the tile's list shows them (owner, 2026-12-02): the tile's own task
// first, then the others by their latest message in the conversation, the newest first. The AI's unconfirmed tasks and
// filed ones are not the conversation's tasks.
export function tileTasks(conversation, now = new Date()) {
  const first = tileTask(conversation, now)?.task ?? null;
  const at = new Map(conversation.views.filter((view) => !view.deleted).map((view, index) => [view.id, index]));
  const last = (task) => Math.max(-1, ...(task.messages ?? []).map((id) => at.get(id) ?? -1));
  const rest = conversation.tasks.filter((task) => isOpen(task) && !task.filed && !task.unconfirmed && task.id !== first?.id)
    .sort((a, b) => last(b) - last(a) || byUrgency(now)(a, b));
  return first ? [first, ...rest] : rest;
}

// The channel of a message in short: TG BY, TG PL, WA PL, Viber, SMS, Тел (also the task log's origin, tasklog.js).
export function channelOf(event) {
  const data = event?.payload?.data ?? {};
  if (data.telegram) return `TG ${String(data.telegram.account).toUpperCase()}`;
  if (data.whatsapp) return `WA ${String(data.whatsapp.account).toUpperCase()}`;
  if (data.viber) return 'Viber';
  const connector = data.outbound?.connector ?? '';
  if (connector.startsWith('telegram_')) return `TG ${connector.slice(9).toUpperCase()}`;
  if (connector.startsWith('whatsapp_')) return `WA ${connector.slice(9).toUpperCase()}`;
  if (connector === 'viber') return 'Viber';
  if (event?.kind === 'sms') return 'SMS';
  if (event?.kind === 'call') return 'Тел';
  return 'Я';
}

const moment = (iso, now) => { const at = new Date(iso); return at.toDateString() === now.toDateString() ? time.format(at) : `${date.format(at)}, ${time.format(at)}`; };

const waitedLabel = (ms) => {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} ч` : `${Math.floor(hours / 24)} дн`;
};

// What a tile says. `hotHours` — `hot_wait_hours` of the pulse; `counterparties` — the directory's; `questions` — the
// AI's waiting questions by message (questions.js): read directly, since `queue.open` is null while incoming waits.
export function tileFacts(conversation, { now = new Date(), hotHours = 2, counterparties = [], questions = new Map() } = {}) {
  const live = conversation.views.filter((view) => !view.deleted);
  const last = live.at(-1);
  const spoken = live.findLast((view) => !isNote(view)) ?? last; // a note says nothing about the chat's channel (§2.13)
  const pending = conversation.queue?.pending ?? [];
  const at = new Date(conversation.last);
  const chosen = tileTask(conversation, now);
  const waitedMs = conversation.queue?.moment ? now.getTime() - Date.parse(conversation.queue.moment) : 0;
  const question = conversationQuestions(conversation, questions)[0];
  const ask = question ? shortAsk(question.text) : null;
  const counterparty = chosen?.task.counterparty ? counterparties.find((item) => item.id === chosen.task.counterparty)?.title ?? null : null;
  return {
    kind: conversation.key === 'me' || conversation.key.startsWith('task:') ? 'me' : conversation.group ? 'group' : conversation.key.startsWith('tel:') && ['call', 'sms'].includes(spoken?.event.kind) ? 'phone' : 'chat',
    channel: channelOf((pending.at(-1) ?? spoken)?.event),
    channelInfo: channelInfo((pending.at(-1) ?? spoken)?.event),
    title: conversation.title,
    task: chosen ? { id: chosen.task.id, title: chosen.task.title, guessed: chosen.guessed } : null,
    snippet: last ? `${isNote(last) ? 'Заметка: ' : ''}${snippet(last)}` : '',
    mine: last?.event.author === 'me' && !isNote(last) && !['call', 'sms'].includes(last.event.kind),
    when: at.toDateString() === now.toDateString() ? time.format(at) : date.format(at),
    waited: waitedLabel(waitedMs),
    // Unfinished (queue.js): what the other side still waits for; the state line says it instead of «ждёт».
    open: conversation.queue?.open ?? null,
    ask,
    section: conversation.queue?.section ?? null,
    // «Прочитанные» wait for nothing: no state line (owner, 2026-12-01 — «прочитана …» is not needed), only
    // «из архива» after ↧ (queue.js `requeued`).
    state: conversation.queue?.section === 'read' ? (conversation.queue.requeued ? 'из архива' : '')
      : ask ? `${ask} · ${waitedLabel(waitedMs)}` : conversation.queue?.open ? `${conversation.queue.open} · ${waitedLabel(waitedMs)}` : `ждёт ${waitedLabel(waitedMs)}`,
    // What holds the conversation, without the waiting time (that is the hourglass): the AI's question or its reason.
    reason: conversation.queue?.section === 'read' ? '' : ask ?? conversation.queue?.open ?? '',
    // The hourglass: how long it has waited, while it waits for me (new or to decide) or has unread messages (owner,
    // 2026-12-15: under the unread badge, in both lists).
    wait: (['new', 'decide'].includes(conversation.queue?.section) || (conversation.queue?.unread ?? 0) > 0) && conversation.queue?.moment ? waitedLabel(waitedMs) : '',
    hot: waitedMs >= hotHours * 3_600_000,
    count: conversation.queue?.unread ?? 0,
    counterparty,
    tags: [...new Set(pending.flatMap((view) => view.tags ?? []))].slice(0, 2),
    // The archive (queue.js archiveList): handled when, or snoozed until when.
    handled: conversation.handledAt ? moment(conversation.handledAt, now) : null,
    snoozedUntil: conversation.queue?.snoozedUntil ? moment(conversation.queue.snoozedUntil, now) : null,
  };
}

// The tile: a tap anywhere opens the conversation, on its task line — the task. `on` — { open(key), openTask(id),
// remind(row, conversation) }; `decorate` adds the swipes; `archived` — a conversation that waits for nothing; `looks` —
// how the owner set the channels to look.
export function convRow(conversation, { now = new Date(), hotHours, counterparties, questions, on, decorate, archived = false, looks = {} }) {
  const facts = tileFacts(conversation, { now, hotHours, counterparties, questions });
  const row = element('div', `conv-tile${archived ? ' archived' : facts.hot && facts.section !== 'read' ? ' hot' : ''}${!archived && facts.count > 0 ? ' unread' : ''}`);
  row.dataset.conversation = conversation.key;
  const body = element('div', 'conv-body');
  body.setAttribute('role', 'button');
  body.tabIndex = 0;
  const state = archived ? (facts.snoozedUntil ? `отложена до ${facts.snoozedUntil}` : facts.handled ? `разобрана ${facts.handled}` : '') : facts.state;
  body.setAttribute('aria-label', [facts.title, facts.channel, facts.task?.title, facts.snippet, state].filter(Boolean).join(', '));
  const main = element('div', 'conv-main');
  const head = element('div', 'conv-head');
  head.append(channelBadge(facts.channelInfo, looks, 18));
  if (facts.kind === 'group') head.append(setIcon(element('span', 'conv-kind'), KIND_ICONS.group));
  head.append(element('span', 'conv-title', facts.title));
  // Line 2: the conversation's active tasks, only to see and to open (tilespread.js); linking, closing and adding are in
  // the head of the open conversation (owner, 2026-12-02).
  const tasks = on.openTask ? tileTaskLine(row, conversation, listedTasks(conversation, now), { openTask: on.openTask, guessed: Boolean(facts.task?.guessed) }) : null;
  const taskLine = tasks?.line ?? (facts.task && !on.openTask ? element('div', 'conv-task', facts.task.title) : null);
  const text = element('div', 'conv-snippet', `${facts.mine ? 'Вы: ' : ''}${facts.snippet}`);
  const metaText = [archived ? state : facts.reason, facts.counterparty ?? '', ...facts.tags].filter(Boolean).join(' · ');
  const meta = metaText ? element('div', `conv-meta${facts.ask && !archived ? ' asks' : ''}`, metaText) : null;
  main.append(...[head, taskLine, text, meta].filter(Boolean));
  // The right column: the time, the unread badge, the hourglass with the wait.
  const side = element('div', 'conv-side');
  side.append(element('span', 'conv-time', facts.when));
  if (!archived && facts.count > 0) {
    const badge = element('span', 'conv-badge', facts.count > 99 ? '99+' : String(facts.count));
    badge.setAttribute('aria-label', `Непрочитанных: ${facts.count}`);
    side.append(badge);
  }
  if (!archived && facts.wait) {
    const wait = element('span', `conv-wait${facts.hot ? ' hot' : ''}`);
    wait.setAttribute('aria-label', `Ждёт ${facts.wait}`);
    wait.append(icon('hourglass', 'conv-wait-icon'), facts.wait);
    side.append(wait);
  }
  // A tile with no unread badge has «напомнить» in its bottom right corner, on a computer and on a phone (owner,
  // 2026-12-02): the same tiles as a long press — put it off, to the end of the queue, to the archive.
  if (!archived && !facts.count && on.remind) {
    const remind = element('button', 'conv-remind');
    remind.type = 'button';
    remind.setAttribute('aria-label', 'Напомнить или в архив');
    remind.title = 'Напомнить · в архив';
    remind.append(icon('bell', 'conv-remind-icon'));
    remind.onclick = (event) => { event.stopPropagation(); on.remind(row, conversation); };
    remind.onkeydown = (event) => event.stopPropagation();
    side.append(remind);
  }
  body.append(main, side);
  body.onclick = () => on.open(conversation.key);
  body.onkeydown = (event) => { if (event.key === 'Enter' && event.target === body) on.open(conversation.key); };
  // No buttons (owner, 2026-11-22): a swipe — or the mouse at an edge — puts it off, to the end of the queue or to the
  // archive (convquick.js, snoozetiles.js); the conversation's head has ⏱ ↧ 🗄 too.
  row.append(body);
  tasks?.mount(); // a tile spread before the redraw is spread again
  decorate?.(row, conversation); // swipes: to the archive and the task (convquick.js)
  return row;
}
