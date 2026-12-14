// Sending the composer's text to one or several chats (CONCEPT.md §8.2, task talk): the per-chat checks, one entry per
// chat, and a shared `outbound.broadcast` id when there are several. No DOM; the composer passes what it holds.
import { makeEntry } from './shared.js';
import { isMail, outboundData, phoneAnswerable } from './outbound.js';
import { chatOf } from './projection.js';

const whereOf = (chat) => (isMail(chat.account) ? 'почту' : chat.account === 'viber' ? 'Viber' : chat.account === 'sms' ? 'SMS' : chat.account.startsWith('whatsapp_') ? 'WhatsApp' : 'Telegram');

// One entry per chat; with two or more chats they share one new `broadcast` id. A quoted message's Telegram id goes
// only to the chat it belongs to (outboundData). `replyView` is the quoted message, if any. In a broadcast the quote and
// the continuation (`continuedChat` — the chat key of the continued message) go only to the entry in that message's own
// chat: the others continue nothing of someone else's conversation.
export async function broadcastEntries(chats, { text, tags, tagging, continuation, continuedChat = null, replyView, config, sendAt, richText, subject = '' }) {
  const broadcast = chats.length > 1 ? crypto.randomUUID() : undefined;
  const quoted = replyView ? chatOf(replyView.event)?.key : null;
  const entries = [];
  for (const chat of chats) {
    const outbound = { ...outboundData(chat, replyView, config, { subject }), ...(sendAt ? { send_at: sendAt } : {}) };
    const own = (key) => !broadcast || chat.key === key;
    entries.push(await makeEntry({ kind: 'text', text, tags, tagging, richText, continuation: own(continuedChat) ? continuation : undefined,
      outbound: broadcast ? { ...outbound, broadcast } : outbound, replyTo: replyView && chat.key === quoted ? replyView.id : undefined }));
  }
  return entries;
}

// Where «Отправить» sends: a recipient the owner chose (in «связь», a reply) wins; else two or more chats chosen on a
// task card as one broadcast; else nothing (a note). On a card with several chosen the composer's own recipient is
// empty (cardpick.js), so a chosen one there is the owner's pick.
export const outgoingChats = (selected, many = []) => (selected ? [selected] : many.length > 1 ? [...many] : []);

// The ids an open task card adds to its task after a sending: a broadcast — all of them (each continues at most its own
// chat's message); one entry — only when it continues nothing of the task (the first comment).
export const idsForTask = (ids, continued) => (!continued || ids.length > 1 ? ids : []);

// Why a chat cannot get the message now: { full (the notice for a single recipient), short, action }, or null. Text
// only, a phone for Viber and WhatsApp, the 24-hour window of the Telegram bot.
function problem(chat, recipients) {
  if (!phoneAnswerable(chat)) {
    const whatsapp = chat.account.startsWith('whatsapp_');
    return { short: 'нет номера', full: whatsapp ? `«${chat.title}»: WhatsApp не показал номер — ответьте в WhatsApp на телефоне`
      : `«${chat.title}»: Viber не показывает номер — ответьте в Viber на телефоне или добавьте контакт в Viber` };
  }
  if (!recipients.isOpen(chat)) {
    return { short: 'окно 24 часа закрыто', full: `«${chat.title}»: окно 24 часа закрыто — ответьте в ${whereOf(chat)}`,
      action: { label: 'Открыть', run: () => { location.href = `tg://user?id=${chat.chat_id}`; } } };
  }
  return null;
}

// One notice for everything that was not sent: [text, action?]. A single recipient — its own full text; several — a
// list with the number sent, and the «Открыть» action only when exactly one chat was skipped. Pure.
// `skipped` — [{ title, short, full, action }].
export function skipNotice(skipped, sentCount, total) {
  if (!skipped.length) return null;
  if (total === 1) return [skipped[0].full, ...(skipped[0].action ? [skipped[0].action] : [])];
  const list = skipped.map((item) => `${item.title} (${item.short})`).join(', ');
  const text = `Не отправлено: ${list}${sentCount ? `; отправлено ${sentCount}` : ''}`;
  return skipped.length === 1 && skipped[0].action ? [text, skipped[0].action] : [text];
}

// Queues the message to every chat that passes its checks. Everything not sent (a failed check, a failed queueing) is
// reported in one notice naming the people; the rest stay queued. Returns the queued entries — empty when nothing was
// sent, so the caller keeps the draft.
export async function sendToChats(chats, { text, files, tags, tagging, continuation, continuedChat, replyView, config, recipients, notify, queue, sendAt, richText, subject = '' }) {
  const first = chats[0];
  if (files) { notify(`В ${whereOf(first)} уходит только текст: уберите вложения или адресата`); return []; }
  if (!text) { notify(`Напишите текст: в ${whereOf(first)} уходит только текст`); return []; }
  const allowed = [];
  const skipped = [];
  for (const chat of chats) {
    const blocked = problem(chat, recipients);
    if (blocked) skipped.push({ title: chat.title, ...blocked }); else allowed.push(chat);
  }
  const queued = [];
  if (allowed.length) {
    const entries = await broadcastEntries(allowed, { text, tags, tagging, continuation, continuedChat, replyView, config, sendAt, richText, subject });
    for (const [index, entry] of entries.entries()) {
      try { await queue(entry); queued.push(entry); } catch (error) {
        const title = allowed[index].title;
        skipped.push({ title, short: 'не сохранено', full: `«${title}»: сообщение не сохранено. ${error.message}` });
      }
    }
  }
  const notice = skipNotice(skipped, queued.length, chats.length);
  if (notice) notify(...notice);
  return queued;
}
