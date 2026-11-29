// Sending the composer's text to one or several chats (CONCEPT.md §8.2, task talk): the per-chat checks, one entry per
// chat, and a shared `outbound.broadcast` id when there are several. No DOM; the composer passes what it holds.
import { makeEntry } from './shared.js';
import { outboundData, phoneAnswerable } from './outbound.js';

const whereOf = (chat) => (chat.account === 'viber' ? 'Viber' : chat.account === 'sms' ? 'SMS' : chat.account.startsWith('whatsapp_') ? 'WhatsApp' : 'Telegram');

// One entry per chat; with two or more chats they share one new `broadcast` id. A quoted message's Telegram id goes
// only to the chat it belongs to (outboundData). `replyView` is the quoted message, if any.
export async function broadcastEntries(chats, { text, tags, tagging, continuation, replyView, config }) {
  const broadcast = chats.length > 1 ? crypto.randomUUID() : undefined;
  const entries = [];
  for (const chat of chats) {
    const outbound = outboundData(chat, replyView, config);
    entries.push(await makeEntry({ kind: 'text', text, tags, tagging, continuation,
      outbound: broadcast ? { ...outbound, broadcast } : outbound, replyTo: replyView?.id }));
  }
  return entries;
}

// Why a chat cannot get the message now (a notice with an optional action), or null. Text only, a phone for Viber and
// WhatsApp, the 24-hour window of the Telegram bot.
function problem(chat, recipients) {
  const where = whereOf(chat);
  if (!phoneAnswerable(chat)) {
    return [chat.account.startsWith('whatsapp_') ? `«${chat.title}»: WhatsApp не показал номер — ответьте в WhatsApp на телефоне`
      : `«${chat.title}»: Viber не показывает номер — ответьте в Viber на телефоне или добавьте контакт в Viber`];
  }
  if (!recipients.isOpen(chat)) {
    return [`«${chat.title}»: окно 24 часа закрыто — ответьте в ${where}`, { label: 'Открыть', run: () => { location.href = `tg://user?id=${chat.chat_id}`; } }];
  }
  return null;
}

// Queues the message to every chat that passes its checks (the others are skipped with a notice naming the person; a
// failed queueing names the person and leaves the rest queued). Returns { entries, continued } — empty `entries` when
// nothing was sent, so the caller keeps the draft.
export async function sendToChats(chats, { text, files, tags, tagging, continuation, replyView, config, recipients, notify, queue }) {
  const first = chats[0];
  if (files) { notify(`В ${whereOf(first)} уходит только текст: уберите вложения или адресата`); return []; }
  if (!text) { notify(`Напишите текст: в ${whereOf(first)} уходит только текст`); return []; }
  const allowed = [];
  for (const chat of chats) {
    const blocked = problem(chat, recipients);
    if (blocked) notify(...blocked); else allowed.push(chat);
  }
  if (!allowed.length) return [];
  const entries = await broadcastEntries(allowed, { text, tags, tagging, continuation, replyView, config });
  const queued = [];
  for (const [index, entry] of entries.entries()) {
    try { await queue(entry); queued.push(entry); } catch (error) { notify(`«${allowed[index].title}»: сообщение не сохранено. ${error.message}`); }
  }
  return queued;
}
