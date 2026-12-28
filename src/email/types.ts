
// The narrow shapes the e-mail code works with (CONCEPT.md §8.5). Only src/email/transport.ts imports the mail
// libraries (imapflow, nodemailer, mailparser); everything else — and every test — sees these instead.

// A mailbox as the owner entered it on the System screen. `key` — its connector, `email_<8 hex>`.
export interface MailAccountInput { address: string; imap_host: string; imap_port: number; smtp_host: string; smtp_port: number; user: string; password: string }
export interface MailAccount extends MailAccountInput { key: string }

export type Folder = 'inbox' | 'sent';

// One letter as read: headers that thread it, the plain text, the files.
export interface ParsedMail {
  uid: number; folder: Folder; messageId: string; inReplyTo?: string; references: string[];
  from: { address: string; name: string }; to: string[]; cc: string[]; subject: string; date: string; text: string;
  attachments: { filename: string; contentType: string; content: Buffer }[];
  seen?: boolean;
}

export interface OutgoingMail { from: string; to: string; subject: string; text: string; inReplyTo?: string; references?: string[] }

// One connection to a mailbox: IMAP for reading (INBOX kept open, IDLE), SMTP for sending.
export interface Mailbox {
  open(): Promise<void>;
  uidNext(folder: Folder): Promise<number>;
  // Letters with uid ≥ `fromUid`; `fromUid` 0 — those since `since` (first reading).
  fetch(folder: Folder, fromUid: number, since: Date): Promise<ParsedMail[]>;
  onNew(fn: () => void): void;     // something came into INBOX
  onClose(fn: (reason: string) => void): void;
  seenMessages?(since: Date): Promise<string[]>;
  onSeen?(fn: (messageId: string) => void): void;
  markSeen?(messageId: string): Promise<boolean>;
  send(mail: OutgoingMail): Promise<{ messageId: string }>;
  close(): void;
}

export type MailboxFactory = (account: MailAccount) => Mailbox;
