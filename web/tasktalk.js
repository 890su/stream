// The task card «По задаче» (CONCEPT.md §5, 2026-11-24): the task's discussion from every conversation and channel in
// time order, each message with a folded «контекст» — its neighbours in its conversation that are not in the task;
// whom the input writes to (the chosen tile; the hint names it) and the long-press list of recipients on «Отправить».
// Since 2026-11-25 the input can write to several people at once: a chat per person, the targets of a sending, the
// «кто → кому · канал» labels and the broadcast entries; the card's talk state behind 💬 (`talkNext`, `talkResolve`,
// `cardChat`, `partyOfChat`). All pure (tested in node).
import { commentViews, partyConversation, lastSpeaker, pickParty } from './cardtalk.js';
import { partyOfEvent, PARTY_LABELS } from './parties.js';
import { chatOf } from './projection.js';
import { conversationOf, directionOf } from './conversations.js';
import { replyChats } from './peoplerow.js';
import { accountTitle } from './tgbubble.js';

const CONTEXT = 1; // neighbours on each side, at most

// [{ view, before: [views], after: [views] }] — the task's messages that live in a conversation (not its comments), by
// time; `before`/`after` — up to CONTEXT neighbours of the same conversation, stopping at another message of the task,
// each shown once.
export function taskThread(taskViews, conversations) {
  const comments = new Set(commentViews(taskViews));
  const inTask = new Set(taskViews.map((view) => view.id));
  const where = new Map();
  for (const conversation of conversations) {
    const live = conversation.views.filter((view) => !view.deleted).sort((a, b) => String(a.event.ts).localeCompare(String(b.event.ts)));
    live.forEach((view, index) => where.set(view.id, { list: live, index }));
  }
  const shown = new Set(inTask);
  const take = (list, from, step) => {
    const found = [];
    for (let index = from + step; index >= 0 && index < list.length && found.length < CONTEXT; index += step) {
      const view = list[index];
      if (inTask.has(view.id)) break;
      if (shown.has(view.id)) break;
      found.push(view);
    }
    for (const view of found) shown.add(view.id);
    return step < 0 ? found.reverse() : found;
  };
  return taskViews.filter((view) => !view.deleted && !comments.has(view) && where.has(view.id))
    .sort((a, b) => String(a.event.ts).localeCompare(String(b.event.ts)))
    .map((view) => {
      const { list, index } = where.get(view.id);
      const before = take(list, index, -1);
      const after = take(list, index, 1);
      return { view, before, after };
    });
}

const COMMENT = 'Комментарий к задаче';

// The long-press list: [{ party, chat, label }] — each person with each chat of theirs a reply can go to, the comment last.
export function recipientOptions(parties, conversations, nameOf) {
  const options = [];
  for (const party of parties) {
    const conversation = partyConversation(party, conversations);
    for (const chat of replyChats(conversation)) if (!chat.group) options.push({ party, chat, label: `${nameOf(party)} · ${accountTitle(chat.account)}` });
  }
  options.push({ party: null, chat: null, label: COMMENT });
  return options;
}

// The input's hint: whom a message goes to, short enough for one line on a phone («→ Анна · TG BY»).
// `party` may also be a list of names (the selected people): two or more → «Сообщение для 2: Анна, Пётр».
const shortChannel = (account) => accountTitle(account).replace(/^Telegram\s*/, 'TG ').replace(/^WhatsApp\s*/, 'WA ');
// `chosen` — the chat the message goes through when it is not the conversation's latest (a channel chosen on the tile).
export function recipientHint(party, conversation, name, chosen = null) {
  if (Array.isArray(party)) {
    if (party.length >= 2) return `Сообщение для ${party.length}: ${party.join(', ')}`;
    return party.length ? `→ ${party[0]}` : COMMENT;
  }
  if (!party) return COMMENT;
  const chat = chosen ?? replyChats(conversation)[0];
  return chat ? `→ ${name} · ${shortChannel(chat.account)}` : `→ ${name} (нет чата: заметка в задаче)`;
}

// The mark on a person's tile in place of 📣: the channel the next message goes through.
export const channelIcon = (account) => (String(account).startsWith('whatsapp_') ? 'WA' : shortChannel(account));

const byTime = (a, b) => String(a.event.ts).localeCompare(String(b.event.ts));

// The chat a message to `party` goes through: the chosen one (`override`, a chat key) if it is among the person's chats,
// else the chat of their latest message in the task, else their latest chat. Groups never; null — no chat to answer in.
export function partyChat(party, taskViews, conversations, override = null) {
  const chats = replyChats(partyConversation(party, conversations)).filter((chat) => !chat.group);
  if (!chats.length) return null;
  const chosen = override && chats.find((chat) => chat.key === override);
  if (chosen) return chosen;
  for (const view of [...taskViews].sort(byTime).reverse()) {
    if (view.deleted || partyOfEvent(view.event) !== party) continue;
    const written = chatOf(view.event);
    const found = written && chats.find((chat) => chat.key === written.key);
    if (found) return found;
  }
  return chats[0];
}

// «Анна → я · TG BY» for a message of theirs, «я → Анна · TG BY» for mine, «я → Анна, Пётр» for a broadcast (`recipients`
// — display names; its marks name the channels). Whose it is goes by the direction (conversations.js directionOf): the
// phone stores its calls and SMS as mine either way.
export function threadLabel(view, nameOf, recipients = []) {
  const chat = chatOf(view.event);
  const via = chat ? ` · ${channelIcon(chat.account)}` : '';
  if (directionOf(view.event) === 'out') {
    if (recipients.length > 1) return `я → ${recipients.join(', ')}`;
    const party = conversationOf(view.event);
    const name = recipients[0] ?? view.event.payload?.data?.outbound?.chat_title ?? (party && party !== 'me' ? nameOf(party) : null);
    return name ? `я → ${name}${via}` : 'я';
  }
  return `${nameOf(partyOfEvent(view.event))} → я${via}`;
}

// The replies of one sending (`outbound.broadcast`) become one entry at the place of the first: `recipients` (chat
// titles) and `deliveries` — [{ key, account, title, delivery }] per chat, delivery null while there is none.
export function broadcastGroups(thread) {
  const groups = new Map();
  for (const item of thread) {
    const id = item.view.event.payload?.data?.outbound?.broadcast;
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(item);
  }
  const result = [];
  for (const item of thread) {
    const id = item.view.event.payload?.data?.outbound?.broadcast;
    const members = id && groups.get(id);
    if (!members || members.length < 2) { result.push(item); continue; }
    if (members[0] !== item) continue;
    const deliveries = members.map(({ view }) => {
      const chat = chatOf(view.event);
      return { key: chat?.key ?? null, account: chat?.account ?? null, title: chat?.title ?? '', delivery: view.delivery ?? null };
    });
    result.push({ ...item, recipients: deliveries.map((entry) => entry.title), deliveries, views: members.map(({ view }) => view) });
  }
  return result;
}

// The card's talk behind 💬 (design 2026-11-25): { scope: 'task' — «по задаче», several people chosen (`chosen`, in
// tap order), or 'chat' — one person's whole conversation (`party`); party — also the last person chosen, kept for the
// switch; null in the chat — the task's comments; channels — { party: chat key } chosen by a long press on the tile }.
// `notice` — what to tell the owner when the action did nothing. Actions: tap { party, reachable } — a tile; only
// { party, channel? } — «Ответить», the long-press list «Кому отправить» (party null — the comment); swipe { party } —
// the next interlocutor's whole conversation (in «по задаче» too: several chosen are not cut to one in place); scope
// { scope } — 💬 or the head's toggle; channel { party, key }.
export const NO_CHAT = 'нет чата для ответа';
export function talkNext(state, action) {
  const chosen = state.chosen ?? [];
  const next = { ...state, chosen, channels: state.channels ?? {}, notice: null };
  if (action.type === 'tap') {
    const { party } = action;
    if (state.scope === 'chat') return { ...next, party, chosen: [party] };
    if (chosen.includes(party)) {
      const rest = chosen.filter((item) => item !== party);
      return { ...next, chosen: rest, party: rest.at(-1) ?? party };
    }
    if (!action.reachable) return { ...next, notice: NO_CHAT };
    return { ...next, chosen: [...chosen, party], party };
  }
  if (action.type === 'only') {
    const { party, channel } = action;
    if (!party) return { ...next, chosen: [], party: state.scope === 'chat' ? null : state.party };
    return { ...next, chosen: [party], party, channels: channel ? { ...next.channels, [party]: channel } : next.channels };
  }
  if (action.type === 'swipe') return { ...next, scope: 'chat', party: action.party, chosen: [action.party] };
  if (action.type === 'scope') {
    if (action.scope === 'chat') {
      const party = chosen.at(-1) ?? state.party ?? null;
      return { ...next, scope: 'chat', party, chosen: party ? [party] : [] };
    }
    return { ...next, scope: 'task', chosen: state.party ? [state.party] : [] };
  }
  if (action.type === 'channel') return { ...next, channels: { ...next.channels, [action.party]: action.key } };
  return next;
}

// Who the card opens on, best first: the last writer with a reply chat, the most recent one with a chat, then — for
// the chat only — the last writer at all (a caller) and the most recent one. `recent` — the tiles' order.
export function openingParties(views, parties, { reachable, recent = parties, muted = [] }) {
  const reach = parties.filter((party) => reachable(party));
  return [lastSpeaker(views, reach, muted), pickParty(undefined, reach, recent, muted), lastSpeaker(views, parties, muted), pickParty(undefined, parties, recent, muted)];
}

// The state as the card draws it: «по задаче» at opening with the first of `fallback` (a party or a list, best first —
// openingParties) that has a chat chosen, nobody when nobody has one; people no longer in the task (`parties`) or
// without a chat now (`reachable`) drop out of `chosen`.
export function talkResolve(state, { parties, reachable, fallback = null }) {
  const scope = state?.scope ?? 'task';
  const candidates = [fallback].flat().filter((party) => party && parties.includes(party));
  const chosen = state?.chosen === undefined ? candidates.filter((party) => reachable(party)).slice(0, 1)
    : state.chosen.filter((party) => parties.includes(party) && reachable(party));
  const party = state?.party === null ? null : state?.party && parties.includes(state.party) ? state.party
    : chosen.at(-1) ?? candidates[0] ?? null;
  return { swiped: false, order: [], ...state, scope, chosen, party, channels: state?.channels ?? {}, notice: null };
}

// The chat a message from the card goes to for one person: theirs (partyChat, with the tile's channel), a group in the
// group; none for a muted participant, a name-only one, me, the AI or the system.
export function cardChat(party, { taskViews = [], conversations = [], muted = [], channels = {} } = {}) {
  if (!party || muted.includes(party) || party.startsWith('name:') || Object.hasOwn(PARTY_LABELS, party)) return null;
  const chat = partyChat(party, taskViews, conversations, channels[party] ?? null);
  if (chat) return chat;
  const reply = partyConversation(party, conversations)?.reply;
  return reply?.group ? reply : null;
}

// The task participant a recipient chosen outside the card («связь») belongs to: one of whose chats (or whose group's
// chat) it is; null — not one of the task's people.
export function partyOfChat(chat, parties, conversations) {
  if (!chat) return null;
  return parties.find((party) => {
    const conversation = partyConversation(party, conversations);
    return replyChats(conversation).some((item) => item.key === chat.key) || conversation?.reply?.key === chat.key;
  }) ?? null;
}

// The shared thread «по задаче» with the task's comments (mine, the AI's, the system's notes in the task) by time, each
// labelled «я · комментарий» — a message written with nobody chosen shows there (design 2026-11-25).
const COMMENT_BY = { me: 'я', ai: 'ИИ', system: 'система' };
export function threadWithComments(thread, taskViews) {
  const comments = commentViews(taskViews).filter((view) => !view.deleted)
    .map((view) => ({ view, before: [], after: [], label: `${COMMENT_BY[view.event.author] ?? 'я'} · комментарий`, comment: true }));
  return [...thread, ...comments].sort((a, b) => byTime(a.view, b.view));
}
