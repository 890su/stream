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

  // A message the old notification bridge already wrote, met again when the database reader catches up on recent
  // days (deploy/DESKTOP.md, 2026-12-10): the same author in the same chat with the same text, or the same file,
  // within `windowMs` of `at`. Its id, or undefined.
  backfillSeen(author: string, chat: { phone?: string; name: string }, text: string, mediaIds: string[], at: string, windowMs: number): string | undefined {
    const where = chat.phone ? `json_extract(payload, '$.data.viber.phone') = ?` : `json_extract(payload, '$.data.viber.phone') IS NULL AND json_extract(payload, '$.data.viber.chat') = ?`;
    const ms = Date.parse(at);
    const range = [new Date(ms - windowMs).toISOString(), new Date(ms + windowMs).toISOString()];
    const base = `SELECT id FROM events WHERE source = 'viber' AND author = ? AND ${where} AND ts BETWEEN ? AND ?`;
    if (text.trim()) {
      const row = this.#db.prepare(`${base} AND json_extract(payload, '$.text') = ? LIMIT 1`)
        .get(author, chat.phone ?? chat.name, ...range, text) as { id: string } | undefined;
      if (row) return row.id;
      // My reply written in Stream and sent by the bridge: in Viber's base it is my message in that chat.
      if (author === 'me' && chat.phone) {
        const reply = this.#db.prepare(`SELECT id FROM events WHERE author = 'me' AND json_extract(payload, '$.data.outbound.connector') = 'viber'
            AND json_extract(payload, '$.data.outbound.chat_id') = ? AND json_extract(payload, '$.text') = ? AND ts BETWEEN ? AND ? LIMIT 1`)
          .get(chat.phone, text, ...range) as { id: string } | undefined;
        if (reply) return reply.id;
      }
    }
    for (const media of mediaIds) {
      const row = this.#db.prepare(`${base} AND EXISTS (SELECT 1 FROM json_each(payload, '$.media') m WHERE json_extract(m.value, '$.media_id') = ?) LIMIT 1`)
        .get(author, chat.phone ?? chat.name, ...range, media) as { id: string } | undefined;
      if (row) return row.id;
    }
    return undefined;
  }
}
