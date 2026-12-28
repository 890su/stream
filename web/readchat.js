// The native chat a message belongs to and its place in that chat (CONCEPT.md §2.5): read state is one boundary per
// native chat — a chat in the channel itself, not the joined conversation of «Чат» (`tel:` joins WhatsApp, SMS and Viber
// of one number). One rule for the server (read sync, notices) and the app (queue, read marks). Pure — tested in node.
import { phoneNumber } from './parties.js';
import { conversationOf } from './conversationkey.js';

const MESSAGE_KINDS = ['text', 'voice', 'photo', 'file', 'link'];

// An incoming message a read boundary can stand on: a contact's message, an incoming SMS, a call that was not mine.
export function incomingMessage(event) {
  if (!event) return false;
  if (event.kind === 'sms') return event.payload?.data?.sms?.direction === 'in';
  if (event.kind === 'call') return event.payload?.data?.call?.direction !== 'out';
  return MESSAGE_KINDS.includes(event.kind) && String(event.author ?? '').startsWith('contact:');
}

// `tg:<account>:<chat>`, `wa:<account>:<jid>`, `mail:<box>:<address>`, `phone:<number>` (its SMS and calls),
// `viber:<phone or chat>`; a message of no channel (a person's comment from the tasks app) — its conversation, `conv:<key>`.
export function readChat(event) {
  const data = event?.payload?.data ?? {};
  if (data.telegram?.chat_id !== undefined && data.telegram?.chat_id !== null) return `tg:${data.telegram.account ?? ''}:${data.telegram.chat_id}`;
  if (data.whatsapp?.jid) return `wa:${data.whatsapp.account ?? ''}:${data.whatsapp.jid}`;
  if (data.email?.address) return `mail:${data.email.account ?? ''}:${String(data.email.address).toLowerCase()}`;
  if (data.viber) return `viber:${data.viber.phone || data.viber.chat}`;
  if (event?.kind === 'sms' || event?.kind === 'call') {
    const number = phoneNumber(event.kind === 'sms' ? data.sms?.number : data.call?.number);
    return number ? `phone:${number}` : null;
  }
  const key = conversationOf(event);
  return key ? `conv:${key}` : null;
}

// The place of a message in its chat: its time, then the order the journal received it (two in one second).
export const position = (event) => ({ t: Date.parse(event.ts), r: event.received_at ?? '' });
export const later = (a, b) => !b || a.t > b.t || (a.t === b.t && a.r > b.r);

// The boundary of every native chat in these message views: the latest message carrying a read mark of any kind
// (`read_up_to`; older exact `read_message`; a conversation's `read` names a message of one chat too).
export function boundaries(views) {
  const marks = new Map();
  for (const view of views) {
    if (!view.readUpTo && !view.exactRead && !view.read) continue;
    const chat = readChat(view.event);
    if (!chat) continue;
    const here = position(view.event);
    if (later(here, marks.get(chat))) marks.set(chat, here);
  }
  return marks;
}

// Read by its chat's boundary: at or before it.
export function readByBoundary(view, marks) {
  const chat = readChat(view.event);
  const mark = chat ? marks.get(chat) : null;
  return Boolean(mark) && !later(position(view.event), mark);
}
