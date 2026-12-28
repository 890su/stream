import { randomUUID } from 'node:crypto';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { simpleParser, type AddressObject } from 'mailparser';
import type { Folder, MailAccount, Mailbox, MailboxFactory, OutgoingMail, ParsedMail } from './types.ts';

// The only file that imports the mail libraries (CONCEPT.md §8.5): one mailbox behind the narrow Mailbox interface —
// IMAP (imapflow) keeps INBOX open and idles for new letters, reads «Отправленные» on demand; SMTP (nodemailer) sends,
// and a copy goes to «Отправленные» unless the server keeps one itself (Gmail). Logs carry states, never contents.

const addresses = (value: AddressObject | AddressObject[] | undefined): string[] =>
  [value ?? []].flat().flatMap((group) => group.value ?? []).map((item) => String(item.address ?? '').toLowerCase()).filter(Boolean);
const keepsSent = (host: string) => /(^|\.)gmail\.com$|googlemail\.com$/i.test(host); // SMTP saves the copy itself

export const createMailbox: MailboxFactory = (account: MailAccount): Mailbox => {
  let imap: ImapFlow | null = null;
  let sentPath: string | null = null;
  const onNew: (() => void)[] = [];
  const onClose: ((reason: string) => void)[] = [];
  const onSeen: ((messageId: string) => void)[] = [];
  const checkingFlags = new Set<number>();
  const pathOf = (folder: Folder) => (folder === 'inbox' ? 'INBOX' : sentPath);
  const smtp = nodemailer.createTransport({ host: account.smtp_host, port: account.smtp_port, secure: account.smtp_port === 465, auth: { user: account.user, pass: account.password } });
  const builder = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });

  // Reads letters of one folder, then goes back to INBOX (the folder that idles).
  async function read(folder: Folder, fromUid: number, since: Date): Promise<ParsedMail[]> {
    const path = pathOf(folder);
    if (!imap || !path) return [];
    const lock = await imap.getMailboxLock(path);
    const letters: ParsedMail[] = [];
    try {
      const uids = fromUid > 0 ? `${fromUid}:*` : ((await imap.search({ since }, { uid: true })) || []).join(',');
      if (!uids) return [];
      for await (const message of imap.fetch(uids, { uid: true, source: true, flags: true }, { uid: true })) {
        if (message.uid < fromUid || !message.source) continue; // «n:*» returns the last one even when it is older
        const parsed = await simpleParser(message.source);
        const references = [parsed.references ?? []].flat().map(String);
        letters.push({
          uid: message.uid, folder, messageId: String(parsed.messageId ?? `<${account.key}-${folder}-${message.uid}@stream>`), seen: message.flags?.has('\\Seen'),
          ...(parsed.inReplyTo ? { inReplyTo: String(parsed.inReplyTo) } : {}), references,
          from: { address: addresses(parsed.from)[0] ?? '', name: String(parsed.from?.value?.[0]?.name ?? '') },
          to: addresses(parsed.to), cc: addresses(parsed.cc), subject: String(parsed.subject ?? ''),
          date: (parsed.date ?? new Date()).toISOString(), text: String(parsed.text ?? ''),
          attachments: (parsed.attachments ?? []).map((file) => ({ filename: String(file.filename ?? 'файл'), contentType: String(file.contentType ?? 'application/octet-stream'), content: file.content })),
        });
      }
    } finally {
      lock.release();
      if (folder !== 'inbox') await imap.mailboxOpen('INBOX').catch(() => {});
    }
    return letters;
  }

  return {
    async open() {
      const client = new ImapFlow({ host: account.imap_host, port: account.imap_port, secure: account.imap_port === 993, auth: { user: account.user, pass: account.password }, logger: false });
      client.on('error', (error: Error) => console.error(`E-mail ${account.key}: IMAP ${error.name}`));
      client.on('close', () => { if (imap === client) { imap = null; for (const fn of onClose) fn('соединение закрыто'); } });
      client.on('exists', () => { for (const fn of onNew) fn(); });
      // An unsolicited flags change can identify an older letter outside the periodic reconciliation window.
      client.on('flags', event => {
        const selected = client.mailbox, uid = event.uid;
        if (!selected || selected.path.toUpperCase() !== 'INBOX' || !uid || !event.flags.has('\\Seen') || checkingFlags.has(uid)) return;
        const validity = selected.uidValidity;
        checkingFlags.add(uid);
        void (async () => {
          const lock = await client.getMailboxLock('INBOX');
          try {
            if (imap !== client || !client.mailbox || client.mailbox.uidValidity !== validity) return;
            const message = await client.fetchOne(uid, { envelope: true, flags: true }, { uid: true });
            if (message && message.flags?.has('\\Seen') && message.envelope?.messageId) for (const fn of onSeen) fn(message.envelope.messageId);
          } finally { lock.release(); }
        })().catch(() => {}).finally(() => checkingFlags.delete(uid));
      });
      await client.connect();
      imap = client;
      const folders = await client.list();
      sentPath = folders.find((item) => item.specialUse === '\\Sent')?.path ?? folders.find((item) => /^(sent|sent items|sent mail|отправленные|wysłane)$/i.test(item.name))?.path ?? null;
      await client.mailboxOpen('INBOX');
    },
    async uidNext(folder) {
      const path = pathOf(folder);
      if (!imap || !path) return 1;
      const status = await imap.status(path, { uidNext: true });
      return status ? Number(status.uidNext ?? 1) : 1;
    },
    fetch: read,
    async seenMessages(since) {
      const client = imap;
      if (!client) return [];
      const lock = await client.getMailboxLock('INBOX');
      try {
        const found = await client.search({ seen: true, since }, { uid: true });
        if (!found || !found.length) return [];
        const messages = await client.fetchAll(found, { envelope: true, flags: true }, { uid: true });
        return messages.flatMap(message => message.flags?.has('\\Seen') && message.envelope?.messageId ? [message.envelope.messageId] : []);
      } finally { lock.release(); }
    },
    async markSeen(messageId) {
      const client = imap;
      if (!client) return false;
      const lock = await client.getMailboxLock('INBOX');
      try {
        const found = await client.search({ header: { 'message-id': messageId } }, { uid: true });
        if (!found || !found.length) return false;
        const matches = (await client.fetchAll(found, { uid: true, envelope: true }, { uid: true })).filter(message => message.envelope?.messageId === messageId);
        // Header search is not exact on all servers. Never mark an ambiguous or missing message.
        if (matches.length !== 1) return false;
        return await client.messageFlagsAdd(matches[0]!.uid, ['\\Seen'], { uid: true });
      } finally { lock.release(); }
    },
    onNew(fn) { onNew.push(fn); },
    onClose(fn) { onClose.push(fn); },
    onSeen(fn) { onSeen.push(fn); },
    async send(mail: OutgoingMail) {
      const domain = account.address.split('@')[1] ?? 'stream.local';
      const messageId = `<${randomUUID()}@${domain}>`;
      const built = await builder.sendMail({ from: mail.from, to: mail.to, subject: mail.subject, text: mail.text, messageId,
        ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo, references: [...(mail.references ?? []), mail.inReplyTo].join(' ') } : {}) });
      const raw = built.message as Buffer;
      await smtp.sendMail({ envelope: { from: account.address, to: [mail.to] }, raw });
      // The copy in «Отправленные»: a failure here does not undo the sending.
      if (imap && sentPath && !keepsSent(account.smtp_host)) await imap.append(sentPath, raw, ['\\Seen']).catch(() => console.error(`E-mail ${account.key}: copy to Sent failed`));
      return { messageId };
    },
    close() { const client = imap; imap = null; void client?.logout().catch(() => client?.close()); smtp.close(); },
  };
};
