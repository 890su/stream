import { HttpError } from '../server/errors.ts';
import type { JournalEvent } from './validate.ts';

// E-mail as a channel (CONCEPT.md §8.5, 2026-12-06). The JSON Schema checks the shapes; this checks where they may
// appear: a letter is `source: email` with `data.email`; a reply to a mailbox goes to an address with a subject; the
// marks of addresses (`email_labels`) belong to addresses the person or company has, each a short word.

export const EMAIL_SOURCE = 'email';
export const isEmailConnector = (connector: unknown): boolean => typeof connector === 'string' && /^email_[a-z0-9]{4,16}$/.test(connector);
export const isAddress = (value: unknown): boolean => typeof value === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(value);
const KINDS = ['text', 'photo', 'file'];

function checkLabels(data: Record<string, unknown> | undefined): void {
  const labels = data?.email_labels;
  if (labels === undefined) return;
  if (!labels || typeof labels !== 'object' || Array.isArray(labels)) throw new HttpError(400, 'email_labels — адрес → пометка');
  const emails = Array.isArray(data!.emails) ? new Set((data!.emails as string[]).map((item) => item.toLowerCase())) : null;
  for (const [address, label] of Object.entries(labels as Record<string, unknown>)) {
    if (typeof label !== 'string' || label.length > 40) throw new HttpError(400, 'Пометка адреса — до 40 символов');
    if (emails && !emails.has(address.toLowerCase())) throw new HttpError(400, 'Пометка у адреса, которого нет в списке');
  }
}

export function checkEmail(event: JournalEvent): void {
  const data = event.payload.data ?? {};
  if ('email' in data) {
    if (event.source !== EMAIL_SOURCE) throw new HttpError(400, 'payload.data.email бывает только у source: email');
    if (!KINDS.includes(event.kind)) throw new HttpError(400, 'Письмо — это text, photo или file');
  } else if (event.source === EMAIL_SOURCE && !['correction', 'receipt'].includes(event.kind)) {
    throw new HttpError(400, 'У письма нет payload.data.email');
  }
  const outbound = data.outbound as { connector?: string; chat_id?: string; subject?: string } | undefined;
  if (outbound && isEmailConnector(outbound.connector)) {
    if (!isAddress(outbound.chat_id)) throw new HttpError(400, 'Письмо — только на адрес почты');
    if (!outbound.subject?.trim()) throw new HttpError(400, 'У письма нет темы');
  }
  checkLabels(data.contact as Record<string, unknown> | undefined);
  checkLabels(data.counterparty as Record<string, unknown> | undefined);
}
