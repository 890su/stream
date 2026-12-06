import type { JournalStore } from '../../store/store.ts';
import type { LiveFeed } from '../../server/live.ts';
import { telegramConfig } from '../../config.ts';
import { writeReceipt } from '../../receipts.ts';
import { serverId } from './types.ts';

// Telegram's «read up to N» of a chat (`updateChatReadOutbox`, CONCEPT.md §8.4) → a `read` receipt for each of the
// owner's messages of that chat numbered at or below N within the last `user.receipt_days`: written on the phone or
// sent from the feed. Telegram tells only read, never delivered. Returns how many receipts were written.
export function readOutbox(store: JournalStore, live: LiveFeed, account: string, chatId: string, lastReadTdId: number, at: string): number {
  const upTo = serverId(lastReadTdId);
  if (!Number.isInteger(upTo) || upTo < 1) return 0;
  const connector = telegramConfig.accounts[account]!.connector;
  const since = new Date(Date.parse(at) - telegramConfig.user.receipt_days * 86_400_000).toISOString();
  let written = 0;
  for (const message of store.receipts.telegramOwn(account, connector, chatId, upTo, since)) {
    if (writeReceipt(store, live, { message, state: 'read', source: 'telegram', connector, at, upTo })) written += 1;
  }
  return written;
}
