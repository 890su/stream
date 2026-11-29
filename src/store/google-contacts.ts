// Stores Google Contacts checkpoints and the source copy of each imported person.
import type { DatabaseSync } from 'node:sqlite';

export type GoogleSide = 'pl' | 'by' | null;
export interface ContactFields {
  name?: string; phones?: string[]; emails?: string[]; addresses?: string[]; telegram?: string[]; note?: string;
}
export interface GoogleCopy {
  identity: string; resourceName: string; personId: string | null; fields: ContactFields; deleted: boolean;
  etag?: string; organizations?: { name?: string; title?: string }[]; duplicates?: string[];
}
interface AccountState { side: GoogleSide; cursor: string | null; syncedAt: string | null }

export class GoogleContactStore {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS google_contact_accounts (
      account TEXT PRIMARY KEY, side TEXT, cursor TEXT, synced_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS google_contact_accounts_side ON google_contact_accounts(side) WHERE side IS NOT NULL;
    CREATE TABLE IF NOT EXISTS google_contact_copies (
      account TEXT NOT NULL, identity TEXT NOT NULL, copy TEXT NOT NULL, PRIMARY KEY(account, identity)
    );`);
  }

  account(email: string): AccountState {
    const row = this.db.prepare('SELECT side, cursor, synced_at FROM google_contact_accounts WHERE account = ?').get(email) as
      { side: GoogleSide; cursor: string | null; synced_at: string | null } | undefined;
    return { side: row?.side ?? null, cursor: row?.cursor ?? null, syncedAt: row?.synced_at ?? null };
  }

  setSide(email: string, side: GoogleSide): boolean {
    if (side && this.db.prepare('SELECT 1 FROM google_contact_accounts WHERE side = ? AND account <> ?').get(side, email)) return false;
    this.db.prepare(`INSERT INTO google_contact_accounts (account, side) VALUES (?, ?)
      ON CONFLICT(account) DO UPDATE SET side = excluded.side`).run(email, side);
    return true;
  }

  copies(email?: string): (GoogleCopy & { account: string })[] {
    const rows = (email === undefined
      ? this.db.prepare('SELECT account, copy FROM google_contact_copies').all()
      : this.db.prepare('SELECT account, copy FROM google_contact_copies WHERE account = ?').all(email)) as { account: string; copy: string }[];
    return rows.map(({ account, copy }) => ({ ...JSON.parse(copy) as GoogleCopy, account }));
  }

  save(email: string, cursor: string, syncedAt: string, copies: GoogleCopy[]): void {
    const put = this.db.prepare(`INSERT INTO google_contact_copies VALUES (?, ?, ?)
      ON CONFLICT(account, identity) DO UPDATE SET copy = excluded.copy`);
    for (const copy of copies) put.run(email, copy.identity, JSON.stringify(copy));
    this.db.prepare(`INSERT INTO google_contact_accounts (account, cursor, synced_at) VALUES (?, ?, ?)
      ON CONFLICT(account) DO UPDATE SET cursor = excluded.cursor, synced_at = excluded.synced_at`).run(email, cursor, syncedAt);
  }
}
