// Durable, coalescing Google mutations, recorded in the same transaction as the owner's edit.
import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { GoogleCopy } from './google-contacts.ts';
import { googleConfig } from '../config.ts';

export interface ContactJob {
  account: string; person: string; identity: string; revision: string;
  fields: Record<string, string>; issue?: string; marker?: string; sent?: boolean; sentRevision?: string;
}

// Compare each field against its own last observed value, independent of other edits.
export function snapshot(copy: GoogleCopy, field: string): string {
  const local = Object.entries(googleConfig.contact_fields).find(([, v]) => v === field)?.[0];
  const value = copy.fields[local as keyof typeof copy.fields];
  return JSON.stringify(field === 'names' ? [value, copy.given ?? '', copy.family ?? '']
    : field === 'organizations' ? copy.organizations ?? [] : value ?? null);
}

export class ContactQueue {
  private db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS contact_pending (
      account TEXT NOT NULL, person TEXT NOT NULL, job TEXT NOT NULL, PRIMARY KEY (account,person)
    );
    CREATE TABLE IF NOT EXISTS contact_destination (id INTEGER PRIMARY KEY, account TEXT NOT NULL);`);
  }
  destination() {
    return this.db.prepare('SELECT account FROM contact_destination WHERE id=1').get()?.account as string | undefined;
  }
  choose(account: string) {
    this.db.prepare('INSERT OR REPLACE INTO contact_destination VALUES (1,?)').run(account);
  }
  jobs(account: string): ContactJob[] {
    return this.db.prepare('SELECT job FROM contact_pending WHERE account=?').all(account).map((row) => JSON.parse(String(row.job)));
  }
  get(account: string, person: string): ContactJob | undefined {
    const row = this.db.prepare('SELECT job FROM contact_pending WHERE account=? AND person=?').get(account, person);
    return row && JSON.parse(String(row.job));
  }
  put(job: ContactJob) {
    this.db.prepare('INSERT OR REPLACE INTO contact_pending VALUES (?,?,?)').run(job.account, job.person, JSON.stringify(job));
  }
  remove(account: string, person: string) {
    this.db.prepare('DELETE FROM contact_pending WHERE account=? AND person=?').run(account, person);
  }
  create(account: string, person: string) {
    const job = { account, person, identity: '', revision: randomUUID(), marker: randomUUID(), fields: {} };
    this.put(job);
    return job;
  }
  change(account: string, person: string, fields: string[], copy?: GoogleCopy, divergent: string[] = []) {
    const job = this.get(account, person) ?? (copy && { account, person, identity: copy.identity, revision: '', fields: {} } as ContactJob);
    if (!job || !fields.length) return;
    for (const key of fields) job.fields[key] ??= copy && !divergent.includes(key) ? snapshot(copy, key) : '';
    job.revision = randomUUID();
    this.put(job);
  }
  settle(job: ContactJob, fields: string[], saved: GoogleCopy) {
    const latest = this.get(job.account, job.person);
    if (!latest || latest.identity !== job.identity) return;
    if (latest.marker) {
      latest.identity = saved.identity;
      delete latest.marker;
      delete latest.sent;
      delete latest.sentRevision;
    }
    for (const field of fields) {
      if (latest.revision === (job.sentRevision ?? job.revision)) delete latest.fields[field];
      else if (latest.fields[field] !== undefined) latest.fields[field] = snapshot(saved, field);
    }
    if (Object.keys(latest.fields).length) this.put(latest);
    else this.remove(job.account, job.person);
  }
}
