// A fake mailbox for tests (src/email/types.ts): the test puts letters into INBOX and «Отправленные», sees what was
// sent, and makes the connection fail. No IMAP, no SMTP, no network. Addresses and texts are made up.
import type { Folder, Mailbox, MailboxFactory, OutgoingMail, ParsedMail } from '../src/email/types.ts';

export class FakeMailbox implements Mailbox {
  folders: Record<Folder, ParsedMail[]> = { inbox: [], sent: [] };
  sent: OutgoingMail[] = [];
  marked: string[] = [];
  failOpen = false;
  closed = false;
  #new: (() => void)[] = [];
  #close: ((reason: string) => void)[] = [];
  #counter = 0;

  async open() { if (this.failOpen) throw new Error('Invalid credentials (Failure)'); }
  async uidNext(folder: Folder) { return (this.folders[folder].at(-1)?.uid ?? 0) + 1; }
  async fetch(folder: Folder, fromUid: number, since: Date) {
    return this.folders[folder].filter((mail) => (fromUid > 0 ? mail.uid >= fromUid : Date.parse(mail.date) >= since.getTime()));
  }
  onNew(fn: () => void) { this.#new.push(fn); }
  onClose(fn: (reason: string) => void) { this.#close.push(fn); }
  async seenMessages(since: Date) { return this.folders.inbox.filter(mail => mail.seen && Date.parse(mail.date) >= since.getTime()).map(mail => mail.messageId); }
  async markSeen(messageId: string) {
    const mail = this.folders.inbox.find(mail => mail.messageId === messageId);
    if (!mail) return false;
    this.marked.push(messageId); mail.seen = true; return true;
  }
  async send(mail: OutgoingMail) {
    this.sent.push(mail);
    const messageId = `<sent${++this.#counter}@box.example>`;
    this.put('sent', { messageId, from: { address: mail.from, name: '' }, to: [mail.to], subject: mail.subject, text: mail.text, ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}) });
    return { messageId };
  }
  close() { this.closed = true; }

  // A letter arrives (INBOX also tells the client).
  put(folder: Folder, letter: Partial<ParsedMail> & { messageId: string }): ParsedMail {
    const mail: ParsedMail = { uid: (this.folders[folder].at(-1)?.uid ?? 0) + 1, folder, references: [], from: { address: 'anna@client.example', name: 'Анна' },
      to: ['me@box.example'], cc: [], subject: 'Заявка', date: new Date().toISOString(), text: 'Добрый день', attachments: [], ...letter };
    this.folders[folder].push(mail);
    if (folder === 'inbox') for (const fn of this.#new) fn();
    return mail;
  }
  drop() { for (const fn of this.#close) fn('closed'); }
}

export function fakeMail() {
  const boxes: FakeMailbox[] = [];
  let failOpen = false;
  const factory: MailboxFactory = () => { const box = new FakeMailbox(); box.failOpen = failOpen; boxes.push(box); return box; };
  return { factory, boxes, last: () => boxes.at(-1)!, failNext: (value: boolean) => { failOpen = value; } };
}
