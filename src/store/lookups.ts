// The background number checks' answers (table phone_lookups, CONCEPT.md 2026-12-15): one row per number, channel and
// asking account, replaced on every check.
import type { DatabaseSync } from 'node:sqlite';

export interface Lookup { phone: string; channel: string; account: string; checked_at: string; found: boolean; user_id: string | null; name: string | null }

export class LookupStore {
  #db: DatabaseSync;
  constructor(db: DatabaseSync) { this.#db = db; }

  save(row: Lookup): void {
    this.#db.prepare(`INSERT INTO phone_lookups (phone, channel, account, checked_at, found, user_id, name) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (phone, channel, account) DO UPDATE SET checked_at = excluded.checked_at, found = excluded.found, user_id = excluded.user_id, name = excluded.name`)
      .run(row.phone, row.channel, row.account, row.checked_at, row.found ? 1 : 0, row.user_id, row.name);
  }

  all(): Lookup[] {
    return (this.#db.prepare('SELECT phone, channel, account, checked_at, found, user_id, name FROM phone_lookups').all() as Record<string, unknown>[])
      .map((row) => ({ ...row, found: row.found === 1 }) as Lookup);
  }

  // How many a channel's account asked since a time: the day's budget.
  countSince(channel: string, account: string, since: string): number {
    return Number((this.#db.prepare('SELECT COUNT(*) AS n FROM phone_lookups WHERE channel = ? AND account = ? AND checked_at >= ?').get(channel, account, since) as { n: number }).n);
  }

  lastAt(channel: string, account: string): string | null {
    return ((this.#db.prepare('SELECT MAX(checked_at) AS at FROM phone_lookups WHERE channel = ? AND account = ?').get(channel, account) as { at: string | null }).at) ?? null;
  }
}
