// Resolve the original channel of a journal event for the server and the PWA.
import { phoneNumber } from './parties.js';

// The conversation a message belongs to: one Telegram chat across both accounts, one phone number, own notes.
// A Viber chat with a phone is that number's conversation (with its calls and SMS); without one — `viber:<name>`.
// WhatsApp the same; without a phone (an anonymous LID address) — `wa:<address>`.
// Events never change, so the answer is kept per event: a redraw asks it many times for every message.
const KEYS = new WeakMap();
export function conversationOf(event) {
  if (!event || typeof event !== 'object') return null;
  if (KEYS.has(event)) return KEYS.get(event);
  const key = keyOfEvent(event);
  KEYS.set(event, key);
  return key;
}

function keyOfEvent(event) {
  const data = event?.payload?.data ?? {};
  if (event?.kind === 'system' || event?.kind === 'day_review' || event?.kind === 'receipt' || event?.kind === 'correction' || event?.kind === 'triage_result' || event?.kind === 'task_change' || event?.kind === 'project_change'
    || event?.kind === 'contact_change' || event?.kind === 'counterparty_change' || event?.kind === 'context_change' || event?.kind === 'work_type_change' || event?.kind === 'task_kind_change' || event?.kind === 'goal_change' || event?.kind === 'filter_change' || event?.kind === 'view_change') return null;
  // A shared comment (CONCEPT.md §2.16): a person's is their conversation with me in «Чат» (project app stage 3), mine lives in its task
  // (conversations.js shows it in the conversations of the task's people too).
  if (data.comment) return String(event.author ?? '').startsWith('contact:user:') ? `user:${event.author.slice(13)}` : `task:${data.comment.task}`;
  // A letter: the conversation of the other side's address (CONCEPT.md §8.5).
  if (data.email) return `mail:${data.email.address}`;
  if (data.outbound?.connector?.startsWith('email_')) return `mail:${data.outbound.chat_id}`;
  if (data.viber) return data.viber.phone ? `tel:${data.viber.phone}` : `viber:${data.viber.chat}`;
  if (data.outbound?.connector === 'viber') return `tel:${data.outbound.chat_id}`;
  if (data.whatsapp) return data.whatsapp.phone ? `tel:${data.whatsapp.phone}` : `wa:${data.whatsapp.jid}`;
  if (data.outbound?.connector?.startsWith('whatsapp_') || data.outbound?.connector === 'sms') return `tel:${data.outbound.chat_id}`;
  const chat = data.telegram?.chat_id ?? data.outbound?.chat_id;
  if (chat !== undefined && chat !== null) return `tg:${chat}`;
  if (event?.kind === 'call' || event?.kind === 'sms') {
    const number = phoneNumber(event.kind === 'call' ? data.call?.number : data.sms?.number);
    return number ? `tel:${number}` : null;
  }
  // My notes: written in the app, shared, or a call description from the phone's notification (it continues the call).
  if (event?.author === 'me' && (event.source === 'app' || event.source === 'share' || event.source === 'android_phone')) return 'me';
  return null;
}
