import type { DatabaseSync } from 'node:sqlite';

// Read-only questions behind e-mail (CONCEPT.md §8.5): whether a letter answers one the journal has — a letter kept
// before, or one I sent from the feed (its action's `external_id` is `<address>:<Message-ID>`).
export class EmailQueries {
  #db: DatabaseSync;
  constructor(db: DatabaseSync) { this.#db = db; }

  threadKnown(ids: string[]): boolean {
    for (const id of ids.slice(0, 50)) {
      const kept = this.#db.prepare(`SELECT 1 FROM events WHERE source = 'email' AND json_extract(payload, '$.data.email.message_id') = ? LIMIT 1`).get(id);
      if (kept) return true;
      const sent = this.#db.prepare(`SELECT external_id FROM actions WHERE substr(connector, 1, 6) = 'email_' AND status = 'done' AND external_id LIKE ?`).all(`%:${id}`) as { external_id: string }[];
      if (sent.some((row) => row.external_id.endsWith(`:${id}`))) return true;
    }
    return false;
  }
}
