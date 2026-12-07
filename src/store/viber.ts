import type { DatabaseSync } from 'node:sqlite';

// Read-only questions about Viber messages in the journal (deploy/DESKTOP.md).

export class ViberQueries {
  #db: DatabaseSync;
  constructor(db: DatabaseSync) { this.#db = db; }

  // My own message read back from the chat window may come again with another key: the bubble's time is read by OCR,
  // and a re-read can read it where the first read did not. The same text of mine in the same chat (phone, else name)
  // written within `windowMs` of `at` is that message: its id, or undefined.
  mineSeen(chat: { phone?: string; name: string }, text: string, at: string, windowMs: number): string | undefined {
    const where = chat.phone ? `json_extract(payload, '$.data.viber.phone') = ?` : `json_extract(payload, '$.data.viber.phone') IS NULL AND json_extract(payload, '$.data.viber.chat') = ?`;
    const ms = Date.parse(at);
    const row = this.#db.prepare(`SELECT id FROM events WHERE source = 'viber' AND author = 'me' AND +kind = 'text' AND ${where}
        AND json_extract(payload, '$.text') = ? AND ts BETWEEN ? AND ? LIMIT 1`)
      .get(chat.phone ?? chat.name, text, new Date(ms - windowMs).toISOString(), new Date(ms + windowMs).toISOString()) as { id: string } | undefined;
    return row?.id;
  }
}
