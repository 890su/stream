// Replies to Telegram from the composer (CONCEPT.md §8.2): what the reply carries and whether the bot may
// still answer. Pure: no DOM, no storage.
import { chatOf } from './projection.js';

const REPLY_WINDOW_MS = 24 * 3600 * 1000; // a business bot answers only within 24 hours of an incoming message

// Viber, WhatsApp and SMS write as the owner (the desktop bridge, a linked device, the phone): no 24-hour window,
// a phone only.
const byPhone = (account) => account === 'viber' || account === 'sms' || String(account).startsWith('whatsapp_');
// A mailbox writes as the owner too, to an address (CONCEPT.md §8.5).
export const isMail = (account) => String(account ?? '').startsWith('email_');

// The subject of a letter: «Re: …» of the letter it answers (once), else the one typed, else a word.
export function mailSubject(chat, typed = '') {
  const own = String(typed ?? '').trim();
  if (own) return own.slice(0, 500);
  const base = String(chat?.subject ?? '').trim();
  if (!base) return 'Без темы';
  return (/^(re|ответ|odp|aw):/i.test(base) ? base : `Re: ${base}`).slice(0, 500);
}

// The newest incoming message of the chat is older than 24 hours (or there is none): the bot cannot answer.
// Viber and WhatsApp have no such window; they answer only by phone (`phoneAnswerable`).
export function replyWindowClosed(chat, views, now = Date.now()) {
  if (byPhone(chat.account) || isMail(chat.account)) return false;
  const last = views.filter((view) => view.event.author !== 'me' && view.event.payload?.data?.telegram && chatOf(view.event)?.key === chat.key).at(-1);
  return !last || now - Date.parse(last.event.ts) > REPLY_WINDOW_MS;
}

// payload.data.outbound for a reply: the chat, and the message it answers when that message is in the chat.
// `subject` — what the owner typed in the subject line of a new letter (mailsubject.js).
export function outboundData(chat, view, config, { subject = '' } = {}) {
  if (isMail(chat.account)) {
    const mail = view?.event.payload?.data?.email;
    const answered = mail?.account && mail.account !== chat.account ? null : mail;
    const thread = answered?.address === chat.chat_id ? answered.message_id : chat.message_id;
    return { connector: chat.account, chat_id: chat.chat_id, chat_title: chat.title, subject: mailSubject(answered?.address === chat.chat_id ? { subject: answered.subject } : chat, subject),
      ...(thread ? { in_reply_to: thread } : {}) };
  }
  if (chat.account === 'sms') return { connector: 'sms', chat_id: chat.chat_id, chat_title: chat.title };
  if (chat.account === 'viber') return { connector: 'viber', chat_id: chat.chat_id, chat_title: chat.title };
  if (chat.account.startsWith('whatsapp_')) return { connector: chat.account, chat_id: chat.chat_id, chat_title: chat.title };
  const answered = view?.event.payload?.data?.telegram;
  return {
    connector: config.telegram?.accounts?.[chat.account]?.connector ?? `telegram_${chat.account}`, chat_id: chat.chat_id, chat_title: chat.title,
    ...(answered && (!answered.account || answered.account === chat.account) && answered.chat_id === chat.chat_id ? { reply_to_message_id: answered.message_id } : {}),
  };
}

// A Viber or WhatsApp chat can be answered from the feed only by its phone: Viber hides the number of people not in
// contacts, a name may be shared by several chats («Неизвестно»), and WhatsApp may give only an anonymous address.
export const phoneAnswerable = (chat) => (isMail(chat.account) ? /^[^\s@]+@[^\s@]+$/.test(chat.chat_id ?? '') : !byPhone(chat.account)) || (chat.account === 'sms' ? /^\+?\d{6,15}$/ : /^\+\d{6,15}$/).test(chat.chat_id ?? '');
