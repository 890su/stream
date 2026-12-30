// The server's part of the one search (CONCEPT.md §5 «Search»): messages and notes of the whole journal by their words —
// the device holds only the feed's pages. An index in memory: each message's chat and current text (an edit replaces it,
// a delete hides it until restored). The journal only grows, so each search first reads just the records added since.
import type { DatabaseSync } from 'node:sqlite';
// @ts-expect-error The same buildless modules run on both sides.
import { conversationOf } from '../../web/conversationkey.js';
// @ts-expect-error The same buildless modules run on both sides.
import { fold, queryOf, hasQuery } from '../../web/searchtext.js';

type Entry = { id: string; key: string; ts: string; received_at: string; author: string; text: string; plain: string; deleted: boolean };
type Row = { id: string; kind: string; author: string; source: string; ts: string; received_at: string; payload: string };
export type SearchHit = { id: string; key: string; ts: string; received_at: string; author: string; text: string };

const NOT_MESSAGES = new Set(['system', 'receipt', 'triage_result', 'task_change', 'project_change', 'contact_change', 'counterparty_change', 'context_change',
  'work_type_change', 'task_kind_change', 'goal_change', 'filter_change', 'view_change', 'day_review']);

export class SearchQueries {
  #db: DatabaseSync;
  #entries = new Map<string, Entry>();
  #seen = '';
  constructor(db: DatabaseSync) { this.#db = db; }

  #catchUp(): void {
    const rows = this.#db.prepare(`SELECT id, kind, author, source, ts, received_at, payload FROM events WHERE received_at > ? ORDER BY received_at`)
      .all(this.#seen) as unknown as Row[];
    for (const row of rows) {
      this.#seen = row.received_at;
      if (NOT_MESSAGES.has(row.kind)) continue;
      const payload = JSON.parse(row.payload);
      if (row.kind === 'correction') {
        const entry = this.#entries.get(payload?.ref?.id);
        const op = payload?.data?.op;
        if (!entry) continue;
        if (op === 'edit') { entry.text = String(payload.text ?? ''); entry.plain = fold(entry.text); }
        else if (op === 'delete') entry.deleted = true;
        else if (op === 'restore') entry.deleted = false;
        continue;
      }
      const text = String(payload?.text ?? payload?.data?.email?.subject ?? '');
      if (!text.trim()) continue;
      const key = conversationOf({ ...row, payload });
      if (!key) continue;
      this.#entries.set(row.id, { id: row.id, key, ts: row.ts, received_at: row.received_at, author: row.author, text, plain: fold(text), deleted: false });
    }
  }

  // The newest `limit` messages and notes with every word of `text`, and how many there are in all.
  search(text: string, limit = 60): { hits: SearchHit[]; total: number } {
    const query = queryOf(text);
    if (!hasQuery(query)) return { hits: [], total: 0 };
    this.#catchUp();
    const found: Entry[] = [];
    for (const entry of this.#entries.values()) if (!entry.deleted && query.words.every((word: string) => entry.plain.includes(word))) found.push(entry);
    found.sort((a, b) => b.ts.localeCompare(a.ts));
    return { hits: found.slice(0, limit).map(({ id, key, ts, received_at, author, text: body }) => ({ id, key, ts, received_at, author, text: body })), total: found.length };
  }
}
