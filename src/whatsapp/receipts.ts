import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import { writeReceipt } from '../receipts.ts';
import { messageEventId } from './ingest.ts';
import type { WaReceipt } from './types.ts';

// WhatsApp's delivered / read of the owner's messages (CONCEPT.md §8.4) → receipts. A message is found by WhatsApp's
// id: one the owner wrote on the phone (its journal event), else a reply sent from the feed (its action). A message the
// journal does not have (older than the window, a group) gets none. Returns how many receipts were written.
export function applyReceipts(store: JournalStore, live: LiveFeed, account: string, connector: string, receipts: WaReceipt[], at: string): number {
  let written = 0;
  for (const receipt of receipts) {
    const own = messageEventId(account, true, receipt.id);
    const message = store.getEvent(own) ? own : store.receipts.whatsappReply(connector, receipt.id);
    if (message && writeReceipt(store, live, { message, state: receipt.state, source: 'whatsapp', connector, at })) written += 1;
  }
  return written;
}
