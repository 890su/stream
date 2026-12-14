// Stores Google Contacts checkpoints and the source copy of each imported person.
import type { JournalEvent } from '../contracts/validate.ts';
import { ContactQueue } from './contact-queue.ts';
import type { DatabaseSync } from 'node:sqlite';

export interface ContactFields {
  name?: string; phones?: string[]; emails?: string[]; addresses?: string[]; telegram?: string[]; note?: string;
}
export interface GoogleCopy {
  identity: string; resourceName: string; personId: string | null; fields: ContactFields; deleted: boolean;
  managed?: string[]; etag?: string; given?: string; family?: string; organizations?: { name?: string; title?: string }[]; duplicates?: string[];
}
interface AccountState { cursor: string | null; syncedAt: string | null }

export class GoogleContactStore {
  private db: DatabaseSync;
  readonly queue: ContactQueue;
  track?: (event: JournalEvent) => void;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.queue = new ContactQueue(db);
    db.exec(`CREATE TABLE IF NOT EXISTS google_contact_accounts (
      account TEXT PRIMARY KEY, cursor TEXT, synced_at TEXT
    );
    DROP INDEX IF EXISTS google_contact_accounts_side;
    CREATE TABLE IF NOT EXISTS google_contact_copies (
      account TEXT NOT NULL, identity TEXT NOT NULL, copy TEXT NOT NULL, PRIMARY KEY(account, identity)
    );`);
  }

  account(email: string): AccountState {
    const row = this.db.prepare('SELECT cursor, synced_at FROM google_contact_accounts WHERE account = ?').get(email) as
      { cursor: string | null; synced_at: string | null } | undefined;
    return { cursor: row?.cursor ?? null, syncedAt: row?.synced_at ?? null };
  }

  copies(email?: string): (GoogleCopy & { account: string })[] {
    const rows = (email === undefined
      ? this.db.prepare('SELECT account, copy FROM google_contact_copies').all()
      : this.db.prepare('SELECT account, copy FROM google_contact_copies WHERE account = ?').all(email)) as { account: string; copy: string }[];
    return rows.map(({ account, copy }) => ({ ...JSON.parse(copy) as GoogleCopy, account }));
  }

  save(email: string, cursor: string | null, syncedAt: string, copies: GoogleCopy[]): void {
    const put = this.db.prepare(`INSERT INTO google_contact_copies VALUES (?, ?, ?)
      ON CONFLICT(account, identity) DO UPDATE SET copy = excluded.copy`);
    for (const copy of copies) put.run(email, copy.identity, JSON.stringify(copy));
    if (cursor === null) return;
    this.db.prepare(`INSERT INTO google_contact_accounts (account, cursor, synced_at) VALUES (?, ?, ?)
      ON CONFLICT(account) DO UPDATE SET cursor = excluded.cursor, synced_at = excluded.synced_at`).run(email, cursor, syncedAt);
  }
}
