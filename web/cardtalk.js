// Resolves task conversations and renders their messages and activity.

import { noteCount, showNotes } from './notes.js';
import { paintNoteButton } from './notemode.js';
import { isParty, partyOfEvent, PARTY_LABELS } from './parties.js';
import { chatOf } from './projection.js';
import { viewsOfChat } from './peoplerow.js';
import { directionOf } from './conversations.js';
import { TRIGGER_PX, zoneOf } from './swipezones.js';
import { describeChange } from './taskfold.js';

export function conversationParty(conversation) {
  const { key, group, title } = conversation;
  const party = key.startsWith('tg:') && (group || key.startsWith('tg:-')) ? `group:${key}` : key;
  if ((party.startsWith('tg:') || party.startsWith('group:tg:') || party.startsWith('tel:')) && isParty(party)) return party;
  if (/^(?:wa|viber|tel):/.test(key)) {
    const name = (key.startsWith('tel:') ? key.slice(4) : title ?? '').trim().slice(0, 115);
    return name ? `name:${name}` : null;
  }
  return null;
}

// Name-only chats can be read when unambiguous. Callers never use such a match as a recipient.
export function partyConversation(party, conversations) {
  const matches = conversations.filter((item) => conversationParty(item) === party);
  return matches.length === 1 ? matches[0] : null;
}

// Who wrote last among the participants: a group message counts for the group tile when the group is a participant;
// a muted participant (no answers go to them) is skipped. null — nobody but me.
export function lastSpeaker(views, parties, muted = []) {
  const known = new Set(parties);
  const off = new Set(muted);
  for (const view of [...views].reverse()) {
    const chat = chatOf(view.event);
    const group = chat?.group || view.event?.payload?.data?.telegram?.chat_type === 'group' || view.event?.payload?.data?.telegram?.chat_type === 'supergroup';
    const candidates = [group ? `group:tg:${view.event.payload.data.telegram?.chat_id ?? chat?.chat_id}` : null, partyOfEvent(view.event)];
    const party = candidates.find((item) => item && item !== 'me' && known.has(item) && !off.has(item));
    if (party) return party;
  }
  return null;
}

// The order of the tiles: the remembered recent ones first (the chosen one leftmost), then the rest as the task names
// them. Without a remembered choice the first is whoever wrote last in the task, else «Я».
export function cardOrder(parties, { stored = [], lastAuthor = null } = {}) {
  const known = new Set(parties);
  const recent = stored.filter((party) => known.has(party));
  const first = recent.length ? [] : [lastAuthor && known.has(lastAuthor) ? lastAuthor : parties.includes('me') ? 'me' : parties[0]].filter(Boolean);
  return [...new Set([...recent, ...first, ...parties])];
}

// Who the card's conversation is with (owner, 2026-11-22): the chosen interlocutor; null — the task's comments (the
// chosen one switched off, or nobody to talk to); not chosen yet (undefined, or one no longer in the task) — the most
// recent one that is not muted.
export function pickParty(chosen, parties, recent, muted = []) {
  if (chosen === null) return null;
  if (chosen && parties.includes(chosen)) return chosen;
  return recent.find((party) => parties.includes(party) && !muted.includes(party)) ?? null;
}

// The people of the conversations the task's messages come from (a task made from a chat), in the order of the
// conversations list — the card talks with them even when they have no role in the task.
export function messageParties(task, conversations) {
  const ids = new Set(task.messages ?? []);
  const parties = conversations.filter((item) => item.views.some((view) => ids.has(view.id))).map(conversationParty).filter(Boolean);
  return [...new Set(parties)];
}

// The task's comments: notes of mine, the AI's and the system's in the task — not chat messages, my replies to a chat
// or calls and SMS (those are in the conversations).
export function commentViews(views) {
  return views.filter((view) => ['me', 'ai', 'system'].includes(view.event.author) && !view.event.payload?.data?.outbound
    && view.event.kind !== 'call' && view.event.kind !== 'sms');
}

// After a swipe the chosen tile moves leftmost only once the owner starts typing (design 2026-11-21).
export function frontOrder(order, party, typed) {
  if (!typed || !order.includes(party)) return order;
  return [party, ...order.filter((item) => item !== party)];
}

// The pager keeps its order even while the strip moves the selected tile to the front.
export function pagerOrder(parties, previous = []) {
  return [...previous.filter((party) => parties.includes(party)), ...parties.filter((party) => !previous.includes(party))];
}

// Keep the participant strip and inputs out of the edge gesture.
export function bindTalkSwipe(screen, active, move) {
  let start = null;
  screen.addEventListener('touchstart', (event) => {
    start = null;
    if (!active() || event.touches.length !== 1 || event.target.closest?.('input, textarea, .people-cloud')) return;
    const touch = event.touches[0];
    if (zoneOf(touch.clientX, window.innerWidth) !== 'middle') start = touch;
  }, { passive: true });
  screen.addEventListener('touchcancel', () => { start = null; }, { passive: true });
  screen.addEventListener('touchend', (event) => {
    if (!start || !active()) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.clientX;
    const dy = touch.clientY - start.clientY;
    start = null;
    if (Math.abs(dx) >= TRIGGER_PX && Math.abs(dx) >= Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
  }, { passive: true });
}

// The task's own feed: messages and changes ({ ts, text }) by time.
export function withLog(views, log = []) {
  const items = [...views.map((view) => ({ kind: 'message', view, ts: view.event.ts })), ...log.map((entry) => ({ kind: 'log', ts: entry.ts, text: entry.text }))];
  return items.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}

const ORDER_KEY = 'stream.cardOrder.';
export const readOrder = (taskId) => { try { return JSON.parse(localStorage.getItem(ORDER_KEY + taskId) ?? '[]'); } catch { return []; } };
export const writeOrder = (taskId, order) => { try { localStorage.setItem(ORDER_KEY + taskId, JSON.stringify(order.slice(0, 12))); } catch { /* storage may be blocked */ } };
const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// A change of the manual order only (a drag) is not shown; leaving «в работе» says how long it was (⚡, 2026-11-30).
export function taskActivity(task) {
  let since = null;
  return (task.history ?? []).flatMap(({ author, change, ts }) => {
    if (change && Object.keys(change).every((key) => key === 'op' || key === 'order')) return [];
    const party = author === 'me' ? 'me' : change?.processor || author === 'ai' ? 'ai' : 'system';
    const who = { me: 'вы', ai: 'ИИ', system: 'система' }[party];
    let text = describeChange(change ?? {});
    if (change?.status && change.status !== 'doing' && since !== null) text += ` · в работе ${Math.max(1, Math.round((Date.parse(ts) - since) / 60_000))} мин`;
    if (change?.status) since = change.status === 'doing' ? Date.parse(ts) : null;
    return [{ ts, party, text: `${who}: ${text}` }];
  });
}

// Someone else's message in a chat — the one «Ответить» answers (not mine, not a note, the AI's or the system's); an
// incoming SMS too, stored as mine by the phone (conversations.js directionOf).
const isOther = (view) => !['ai', 'system'].includes(view.event.author) && directionOf(view.event) === 'in' && Boolean(chatOf(view.event));
const contextItem = (item) => { item.classList.add('talk-context-message'); return item; };
function scopeButton(text, onClick) {
  const node = element('button', 'link-button card-talk-scope', text);
  node.type = 'button';
  node.onclick = onClick;
  return node;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Under a broadcast in «По задаче»: a mark per recipient — ✓ sent, ✕ not (with «Повторить»), … on its way.
function broadcastTicks(deliveries, onRetry) {
  const line = element('div', 'talk-broadcast');
  for (const { title, channel, delivery } of deliveries) {
    const status = delivery?.status ?? 'waiting';
    const failed = status === 'failed' || status === 'rejected';
    const tick = element('span', `talk-tick ${status}`, `${status === 'done' ? '✓' : failed ? '✕' : '…'} ${channel} · ${title}`);
    if (delivery?.error) tick.title = delivery.error;
    if (status === 'failed' && delivery.action) {
      const retry = element('button', 'link-button', 'Повторить');
      retry.type = 'button';
      retry.setAttribute('aria-label', `Повторить: ${title}`);
      retry.onclick = (event) => { event.stopPropagation(); onRetry(delivery.action); };
      tick.append(' · ', retry);
    }
    line.append(tick);
  }
  return line;
}

// Message ids whose «контекст» is unfolded in «По задаче», for this session; «Заметки N» of a task's card.
const openContext = new Set();
const noteModes = new Map(); // task id -> all · only · none

// One conversation of the task. ctx: { task, party (null — the task's comments; in «По задаче» — nobody chosen, the
// thread still shows), conversation (or null), taskViews,
// bubble(view), unlink(id | ids), name, log ([{ ts, text }] — the task's changes, shown in the comments), scope ('task' —
// «По задаче»: `thread` (tasktalk.js taskThread, broadcastGroups) — the task's messages of every conversation with
// folded context and the task's comments (`comment`), each `label` «кто → кому · канал» or «я · комментарий», a
// broadcast with `deliveries` [{ title, channel, delivery }];
// 'chat' — the chosen person's whole conversation), onScope(next), onReply(view) — «Ответить» under someone's message,
// onRetry(action id) — «Повторить» for one recipient of a broadcast, onMode() — a redraw }. Nothing is folded by task
// (owner, 2026-11-24); the task's own messages are marked.
export function talkPane({ task, party, conversation, chat = null, taskViews, bubble, unlink, name, log = [], scope = 'chat', thread = [], onScope = () => {}, onReply = () => {}, onRetry = () => {}, onMode = () => {} }) {
  const box = element('div', 'card-talk');
  const comments = party === null && scope !== 'task';
  const internal = comments || (party !== null && Object.hasOwn(PARTY_LABELS, party));
  const every = comments ? commentViews(taskViews) : party === 'me' ? taskViews : internal ? taskViews.filter((view) => partyOfEvent(view.event) === party)
    : viewsOfChat((conversation?.views ?? []).filter((view) => !view.deleted), chat, conversation);
  const byTask = !internal && scope === 'task';
  const noteMode = noteModes.get(task.id) ?? 'all';
  const notes = noteCount(byTask ? thread.map((item) => item.view) : every);
  const views = showNotes(every, noteMode);
  const entries = noteMode === 'all' ? thread : thread.filter((item) => showNotes([item.view], noteMode).length);
  const head = element('div', 'card-talk-head');
  if (byTask) head.append(element('span', 'card-talk-title', 'Лента задачи'));
  else if (internal || !conversation) head.append(element('span', 'card-talk-title', comments ? 'Комментарии задачи' : internal ? (party === 'me' ? 'Лента задачи' : name) : `${name}: переписки нет`));
  else head.append(element('span', 'card-talk-title', name));
  if (!internal) {
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', byTask ? 'Лента задачи' : `Переписка: ${name}`);
    if (byTask && conversation) head.append(scopeButton(`Вся переписка с ${name}`, () => onScope('chat')));
    if (!byTask) head.append(scopeButton('Лента задачи', () => onScope('task')));
  }
  if (notes || noteMode !== 'all') {
    const filter = element('button', 'note-mode');
    filter.type = 'button';
    head.append(paintNoteButton(filter, { count: notes, mode: noteMode, onPick: (next) => { noteModes.set(task.id, next); onMode(); } }));
  }
  box.append(head);
  const list = element('div', 'details-talk');
  const message = (view, { label = null, group = null, comment = false } = {}) => {
    const item = element('div', `details-message${!internal && !comment && task.messages.includes(view.id) ? ' task-linked' : ''}${group ? ' broadcast-entry' : ''}${comment ? ' talk-comment' : ''}`);
    if (label) item.append(element('div', 'talk-label', label));
    item.append(bubble(view));
    if (group) item.append(broadcastTicks(group.deliveries, onRetry));
    if (!internal && isOther(view)) {
      const reply = element('button', 'link-button talk-reply', 'Ответить');
      reply.type = 'button';
      reply.setAttribute('aria-label', 'Ответить на это сообщение');
      reply.onclick = (event) => { event.stopPropagation(); onReply(view); };
      item.append(reply);
    }
    if (task.messages.includes(view.id)) {
      const remove = element('button', 'icon-button details-unlink', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Убрать сообщение из задачи');
      remove.onclick = (event) => { event.stopPropagation(); unlink(group ? group.views.map((each) => each.id) : view.id); };
      item.append(remove);
    }
    return item;
  };
  if (internal) {
    const activity = noteMode === 'only' ? [] : comments || party === 'me' ? log : log.filter((item) => item.party === party);
    for (const item of withLog(views, activity)) {
      if (item.kind === 'message') list.append(message(item.view));
      else {
        const time = element('time', null, clock.format(new Date(item.ts)));
        time.dateTime = item.ts;
        const line = element('div', 'talk-log');
        line.append(time, document.createTextNode(` · ${item.text}`));
        list.append(line);
      }
    }
    if (!views.length && !activity.length) list.append(element('p', 'drawer-empty', comments ? 'Комментариев пока нет: напишите ниже — запись останется в задаче' : 'Записей пока нет'));
    box.append(list);
    return box;
  }
  if (byTask) {
    for (const { view, before, after, label, deliveries, views: members, comment } of entries) {
      const around = before.length + after.length;
      const open = openContext.has(view.id);
      if (around) {
        const toggle = element('button', `talk-context${open ? ' open' : ''}`, open ? 'свернуть контекст' : `контекст · ${around}`);
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', String(open));
        toggle.onclick = () => { if (open) openContext.delete(view.id); else openContext.add(view.id); onMode(); };
        list.append(toggle);
      }
      if (open) for (const near of before) list.append(contextItem(message(near)));
      list.append(message(view, { label, group: deliveries ? { deliveries, views: members } : null, comment }));
      if (open) for (const near of after) list.append(contextItem(message(near)));
    }
    if (!entries.length) list.append(element('p', 'drawer-empty', 'В задаче пока нет сообщений: напишите ниже — без выбранных собеседников это комментарий'));
  } else {
    for (const view of views) list.append(message(view));
    if (!views.length) list.append(element('p', 'drawer-empty', 'Сообщений с этим участником пока нет'));
  }
  box.append(list);
  return box;
}
