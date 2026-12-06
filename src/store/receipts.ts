import type { DatabaseSync } from 'node:sqlite';

// Read-only questions behind delivered / read receipts (CONCEPT.md §8.4): which of the owner's own messages a
// channel's report is about. An own message is either one written on the phone (an event of the channel, author me)
// or a reply sent from the feed (its action, done, with the channel's message number in `external_id`).

const OWN_KINDS = "('text', 'voice', 'photo', 'file')";

export class ReceiptQueries {
  #db: DatabaseSync;
  constructor(db: DatabaseSync) { this.#db = db; }

  // Telegram: the owner's messages of a chat numbered at or below `upTo`, received since `since` (ISO time).
  telegramOwn(account: string, connector: string, chatId: string, upTo: number, since: string): string[] {
    const written = this.#db.prepare(`SELECT id FROM events WHERE received_at >= ? AND source = 'telegram' AND author = 'me' AND kind IN ${OWN_KINDS}
        AND json_extract(payload, '$.data.telegram.account') = ? AND json_extract(payload, '$.data.telegram.chat_id') = ?
        AND json_extract(payload, '$.data.telegram.message_id') <= ? ORDER BY received_at`)
      .all(since, account, chatId, upTo) as { id: string }[];
    const sent = this.#db.prepare(`SELECT source_event, external_id FROM actions WHERE connector = ? AND status = 'done'
        AND external_id LIKE ? AND updated_at >= ? AND source_event IS NOT NULL ORDER BY updated_at`)
      .all(connector, `${chatId}:%`, since) as { source_event: string; external_id: string }[];
    const replies = sent.filter((row) => {
      const number = Number(row.external_id.slice(chatId.length + 1));
      return Number.isInteger(number) && number >= 1 && number <= upTo;
    }).map((row) => row.source_event);
    return [...new Set([...written.map((row) => row.id), ...replies])];
  }

  // WhatsApp: the reply sent from the feed as this WhatsApp message (`external_id` is `<phone>:<message id>`).
  whatsappReply(connector: string, messageId: string): string | undefined {
    if (!/^[A-Za-z0-9]{1,64}$/.test(messageId)) return undefined;
    // LIKE ignores case: the exact id is compared here.
    const rows = this.#db.prepare(`SELECT source_event, external_id FROM actions WHERE connector = ? AND status = 'done' AND external_id LIKE ?
        AND source_event IS NOT NULL ORDER BY updated_at DESC`).all(connector, `%:${messageId}`) as { source_event: string; external_id: string }[];
    return rows.find((row) => row.external_id.endsWith(`:${messageId}`))?.source_event;
  }
}
