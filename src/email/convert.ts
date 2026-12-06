import { nameId } from '../ids.ts';
import type { JournalEvent, MediaRef } from '../contracts/validate.ts';
import type { MailAccount, ParsedMail } from './types.ts';

// A letter read from a mailbox → a journal event (CONCEPT.md §8.5), or null when it is not kept. Pure.
// Kept: letters from or to an address the directory knows (a person or a company), and letters in a thread I wrote in.
// The text is the new part: the quoted history under «… wrote:» / «> …» is cut off (the letter itself stays in the box).

// Lines where the quoted history begins: the reply header in the languages the owner writes in, an «Original Message»
// divider, a quoted line.
const QUOTE_START = [
  /^>/,
  /^On .{2,200} wrote:\s*$/i,
  /^.{2,200}(пишет|написал|написала|написал\(а\)):\s*$/i,
  /^W dniu .{4,200} pisze:\s*$/i,
  /^Am .{4,200} schrieb .{0,200}:\s*$/i,
  /^-{2,}\s*(Original Message|Исходное сообщение|Wiadomość oryginalna|Ursprüngliche Nachricht)\s*-{2,}/i,
  /^_{10,}\s*$/,
  /^From: .+$/,
];

export function stripQuoted(text: string): { text: string; quoted: boolean } {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const at = lines.findIndex((line, index) => index > 0 && QUOTE_START.some((pattern) => pattern.test(line.trim())));
  if (at < 0) return { text: lines.join('\n').trim(), quoted: false };
  const kept = lines.slice(0, at).join('\n').trim();
  return kept ? { text: kept, quoted: true } : { text: lines.join('\n').trim(), quoted: false };
}

export const mailEventId = (account: string, messageId: string) => nameId(`email|${account}|${messageId}`);

// Mine: read from «Отправленные», or sent from the box's own address.
export const isMine = (mail: ParsedMail, account: MailAccount) => mail.folder === 'sent' || mail.from.address === account.address.toLowerCase();

// The other side of a letter: the sender of a letter to me, the first recipient of mine.
export const otherSide = (mail: ParsedMail, account: MailAccount) => (isMine(mail, account) ? mail.to[0] ?? '' : mail.from.address);

// Whether to keep it: `known(address)` — the directory has it; `threadKnown(ids)` — one of the letters it answers is in the
// journal (mine or kept).
export function keeps(mail: ParsedMail, account: MailAccount, { known, threadKnown }: { known: (address: string) => boolean; threadKnown: (ids: string[]) => boolean }): boolean {
  const other = otherSide(mail, account);
  if (!other) return false;
  if (known(other)) return true;
  return threadKnown([mail.inReplyTo, ...mail.references].filter((id): id is string => Boolean(id)));
}

export function mailEvent(mail: ParsedMail, account: MailAccount, media: MediaRef[] = []): JournalEvent {
  const mine = isMine(mail, account);
  const other = otherSide(mail, account);
  const { text, quoted } = stripQuoted(mail.text);
  const body = text || (media.length ? '' : mail.subject || '(пустое письмо)');
  const email = {
    account: account.key, address: other, from: mail.from.address, ...(mail.from.name ? { from_name: mail.from.name.slice(0, 200) } : {}),
    to: mail.to.slice(0, 50), cc: mail.cc.slice(0, 50), subject: mail.subject.slice(0, 500), message_id: mail.messageId.slice(0, 500),
    ...(mail.inReplyTo ? { in_reply_to: mail.inReplyTo.slice(0, 500) } : {}), ...(quoted ? { quoted: true } : {}), received_at: new Date(mail.date).toISOString(),
  };
  const kind = !media.length ? 'text' : media.every((item) => item.mime.startsWith('image/')) ? 'photo' : 'file';
  return {
    id: mailEventId(account.key, mail.messageId), schema_version: 1, source: 'email', author: mine ? 'me' : `contact:email:${other}`,
    ts: email.received_at, kind, payload: { ...(body ? { text: body } : {}), ...(media.length ? { media } : {}), data: { email } },
  };
}
