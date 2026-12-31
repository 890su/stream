import { nameId } from './ids.ts';
import type { JournalEvent } from './contracts/validate.ts';
import type { JournalStore } from './store/store.ts';
import type { LiveFeed } from './server/live.ts';

// Delivered / read receipts of the owner's messages (CONCEPT.md §8.4): one `receipt` event per message and state,
// written by the channel that told it (the Telegram session, the WhatsApp linked device, the Viber bridge). A repeat writes nothing,
// and «delivered» after «read» is not written: the line under the bubble only goes forward.

export type ReceiptState = 'delivered' | 'read';

export interface Receipt {
  message: string;              // the owner's message event
  state: ReceiptState;
  source: 'telegram' | 'whatsapp' | 'viber';
  connector: string;            // telegram_<account> / whatsapp_<account> / viber
  at: string;                   // when the channel told it
  upTo?: number;                // Telegram: the chat was read up to this message number
}

export const receiptId = (message: string, state: ReceiptState): string => nameId(`receipt|${message}|${state}`);

export function receiptEvent(receipt: Receipt): JournalEvent {
  return {
    id: receiptId(receipt.message, receipt.state), schema_version: 1, source: receipt.source, author: 'system', ts: receipt.at, kind: 'receipt',
    payload: { ref: { type: 'event', id: receipt.message }, data: { receipt: { state: receipt.state, connector: receipt.connector, ...(receipt.upTo ? { up_to: receipt.upTo } : {}) } } },
  };
}

// Writes the receipt unless it is known already, its message is not the owner's, or the message is read already.
// True if a new event was written (and sent to the open apps).
export function writeReceipt(store: JournalStore, live: LiveFeed, receipt: Receipt): boolean {
  if (store.getEvent(receiptId(receipt.message, receipt.state))) return false;
  if (receipt.state === 'delivered' && store.getEvent(receiptId(receipt.message, 'read'))) return false;
  const target = store.getEvent(receipt.message);
  if (!target || target.author !== 'me') return false;
  const result = store.appendEvent(receiptEvent(receipt));
  if (result.created) live.publish(result.event);
  return result.created;
}
