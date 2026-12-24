// The task card's talk (CONCEPT.md §5): whom the input writes to (the chosen tile; the hint names it), the long-press
// list of recipients on «Отправить», the chat a person is answered in and the card's talk state (`talkNext`,
// `talkResolve`, `cardChat`, `partyOfChat`). Since 2026-12-06 a tile shows that person's whole chat; the shared thread
// «По задаче» and the broadcast from the card are gone. All pure (tested in node).
import { partyConversation, lastSpeaker, pickParty } from './cardtalk.js';
import { partyOfEvent, PARTY_LABELS } from './parties.js';
import { chatOf } from './projection.js';
import { replyChats } from './peoplerow.js';
import { accountTitle } from './tgbubble.js';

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

// The card's talk (2026-12-06): { scope: 'chat' — always; party — the person whose whole chat shows (null — the task's
// comments); chosen — [party] or []; channels — { party: chat key } chosen by a long press on the tile }. `notice` —
// what to tell the owner when the action did nothing. Actions: tap { party } — a tile; only { party, channel? } —
// «Ответить», the long-press list «Кому отправить» (party null — the comment); swipe { party } — the next interlocutor;
// comments — the «Комментарии» tile; channel { party, key }. An old `scope` action leaves the chat as it is.
export const NO_CHAT = 'нет чата для ответа';
export function talkNext(state, action) {
  const next = { ...state, scope: 'chat', chosen: state.chosen ?? [], channels: state.channels ?? {}, notice: null, off: false };
  // The chosen tile tapped again (owner, 2026-12-24, as in a chat): its chat stays in view, the input writes a note into it.
  if (action.type === 'off') return state.party ? { ...next, chosen: [], off: true } : next;
  if (action.type === 'tap' || action.type === 'swipe') return { ...next, party: action.party, chosen: [action.party] };
  if (action.type === 'only') {
    const { party, channel } = action;
    if (!party) return { ...next, chosen: [], party: null };
    return { ...next, chosen: [party], party, channels: channel ? { ...next.channels, [party]: channel } : next.channels };
  }
  if (action.type === 'comments') return { ...next, chosen: [], party: null };
  if (action.type === 'channel') return { ...next, channels: { ...next.channels, [action.party]: action.key } };
  return next;
}

// Who the card opens on, best first: the last writer with a reply chat, the most recent one with a chat, then — for
// the chat only — the last writer at all (a caller) and the most recent one. `recent` — the tiles' order.
export function openingParties(views, parties, { reachable, recent = parties, muted = [] }) {
  const reach = parties.filter((party) => reachable(party));
  return [lastSpeaker(views, reach, muted), pickParty(undefined, reach, recent, muted), lastSpeaker(views, parties, muted), pickParty(undefined, parties, recent, muted)];
}

// The state as the card draws it: at opening the chat of the first of `fallback` (a party or a list, best first —
// openingParties), the comments when there is none; a person no longer in the task (`parties`) gives way the same way.
// A stored «по задаче» (`scope: 'task'`) opens as the chat.
export function talkResolve(state, { parties, reachable, fallback = null }) {
  const candidates = [fallback].flat().filter((party) => party && parties.includes(party));
  const first = candidates.find((party) => reachable(party)) ?? candidates[0] ?? null;
  const party = state?.party === null && state?.chosen !== undefined ? null
    : state?.party && parties.includes(state.party) ? state.party : first;
  const off = Boolean(state?.off && party && party === state.party);
  return { swiped: false, order: [], ...state, scope: 'chat', chosen: party && !off ? [party] : [], party, off, channels: state?.channels ?? {}, notice: null };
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
