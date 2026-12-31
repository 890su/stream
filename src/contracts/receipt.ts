import { HttpError } from '../server/errors.ts';
import type { JournalEvent } from './validate.ts';

// Delivered / read receipts of the owner's messages (CONCEPT.md §8.4). The JSON Schema checks the shape of
// payload.data.receipt; this checks where it may appear and what it points at. A receipt is written by a channel
// (the Telegram session, the WhatsApp linked device, the Viber bridge), never typed: author `system`, no text, a reference to a message.

export const RECEIPT_SOURCES = ['telegram', 'whatsapp', 'viber'];

export function checkReceipt(event: JournalEvent): void {
  const receipt = event.payload.data?.receipt;
  if (event.kind !== 'receipt') {
    if (receipt) throw new HttpError(400, 'payload.data.receipt бывает только у receipt');
    return;
  }
  if (!receipt) throw new HttpError(400, 'У отметки нет payload.data.receipt');
  if (event.author !== 'system' || !RECEIPT_SOURCES.includes(event.source)) throw new HttpError(400, 'Отметку о доставке пишет только канал Telegram, WhatsApp или Viber');
  if (event.payload.ref?.type !== 'event') throw new HttpError(400, 'Отметка должна ссылаться на сообщение');
  if (event.payload.text || event.payload.media?.length || event.reply_to) throw new HttpError(400, 'Отметка — не сообщение: без текста, файлов и ответа');
}

// The message a receipt is about: one of the owner's own messages that went out.
export function checkReceiptTarget(target: JournalEvent | undefined): void {
  if (!target) throw new HttpError(422, 'Отметка ссылается на неизвестное сообщение');
  if (target.author !== 'me' || !['text', 'voice', 'photo', 'file'].includes(target.kind)) throw new HttpError(422, 'Отметка бывает только у моего сообщения');
}
