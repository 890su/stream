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
export async function sendToChats(chats, { text, files, tags, tagging, continuation, replyView, config, recipients, notify, queue }) {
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
    const entries = await broadcastEntries(allowed, { text, tags, tagging, continuation, replyView, config });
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
