// Where notifications go (CONCEPT.md §2.16): the devices a person allowed, their quiet hours, and what waits to be sent. In
// `access.db` beside the people; nothing here is the journal. `person` is a user id, the owner's too.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../server/errors.ts';

export interface Subscription { id: string; person: string; endpoint: string; p256dh: string; auth: string }
export interface Quiet { on: boolean; from: string; to: string; tz: string }
export interface Waiting { id: number; subscription: string; payload: string; due: number; tries: number }

const SCHEMA = `
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS push_subscriptions (id TEXT PRIMARY KEY, person TEXT NOT NULL, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_quiet (person TEXT PRIMARY KEY, quiet TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_queue (id INTEGER PRIMARY KEY, subscription TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE, payload TEXT NOT NULL, due INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS reminders_rung (person TEXT NOT NULL, task TEXT NOT NULL, reminder TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, task, reminder, at)) WITHOUT ROWID;
PRAGMA foreign_keys = ON;
`;
// The server posts to the address a browser gives, so only the push services of browsers are let in, never an address inside.
const SERVICES = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export function isPushService(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
  try { const url = new URL(endpoint); return url.protocol === 'https:' && !url.port && !url.username && SERVICES.some((host) => host.test(url.hostname)); } catch { return false; }
}
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DEFAULT_QUIET: Quiet = { on: true, from: '22:00', to: '08:00', tz: 'Europe/Warsaw' };
export function checkQuiet(value: unknown): Quiet {
  const quiet = value as Quiet | null;
  const known = (tz: unknown) => { try { new Intl.DateTimeFormat('en', { timeZone: String(tz) }); return typeof tz === 'string' && tz.length < 60; } catch { return false; } };
  if (!quiet || typeof quiet.on !== 'boolean' || !TIME.test(quiet.from) || !TIME.test(quiet.to) || !known(quiet.tz)) throw new HttpError(400, 'Тихие часы заполнены неверно');
  return { on: quiet.on, from: quiet.from, to: quiet.to, tz: quiet.tz };
}

export class PushStore {
  #db: DatabaseSync;
  constructor(file: string) { this.#db = new DatabaseSync(file); this.#db.exec(SCHEMA); }
  close(): void { this.#db.close(); }

  // One browser is one address: another person entering on this device takes it over.
  subscribe(person: string, input: unknown): string {
    const { endpoint, keys } = (input ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    const key = (value: unknown, size: number) => typeof value === 'string' && /^[\w-]+={0,2}$/.test(value) && Buffer.from(value, 'base64url').length === size;
    if (!isPushService(endpoint) || !key(keys?.p256dh, 65) || !key(keys?.auth, 16)) throw new HttpError(400, 'Этот браузер не подходит для уведомлений');
    const id = createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
    this.#db.prepare(`INSERT INTO push_subscriptions (id, person, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET person = excluded.person, p256dh = excluded.p256dh, auth = excluded.auth`).run(id, person, endpoint, String(keys!.p256dh), String(keys!.auth), new Date().toISOString());
    return id;
  }
  unsubscribe(person: string, endpoint: unknown): void { this.#db.prepare('DELETE FROM push_subscriptions WHERE person = ? AND endpoint = ?').run(person, String(endpoint)); }
  drop(id: string): void { this.#db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(id); }
  forget(person: string): void {
    this.#db.prepare('DELETE FROM push_subscriptions WHERE person = ?').run(person);
    this.#db.prepare('DELETE FROM push_quiet WHERE person = ?').run(person);
    this.#db.prepare('DELETE FROM reminders_rung WHERE person = ?').run(person);
  }
  of(person: string): Subscription[] { return this.#db.prepare('SELECT * FROM push_subscriptions WHERE person = ?').all(person) as unknown as Subscription[]; }
  get(id: string): Subscription | null { return (this.#db.prepare('SELECT * FROM push_subscriptions WHERE id = ?').get(id) as unknown as Subscription | undefined) ?? null; }

  quiet(person: string): Quiet {
    const row = this.#db.prepare('SELECT quiet FROM push_quiet WHERE person = ?').get(person) as { quiet: string } | undefined;
    return row ? JSON.parse(row.quiet) as Quiet : DEFAULT_QUIET;
  }
  setQuiet(person: string, value: unknown): Quiet {
    const quiet = checkQuiet(value);
    this.#db.prepare('INSERT INTO push_quiet (person, quiet) VALUES (?, ?) ON CONFLICT(person) DO UPDATE SET quiet = excluded.quiet').run(person, JSON.stringify(quiet));
    return quiet;
  }

  // The person's clock, told by their device; the quiet hours stay as they are. true — it was another one.
  setZone(person: string, tz: unknown): boolean {
    const quiet = this.quiet(person);
    if (quiet.tz === tz) return false;
    this.setQuiet(person, { ...quiet, tz });
    return true;
  }
  // Marks a reminder as rung; false — it already was.
  ring(person: string, task: string, reminder: string, at: number): boolean {
    this.#db.prepare('DELETE FROM reminders_rung WHERE at < ?').run(at - 60 * 86_400_000);
    return this.#db.prepare('INSERT OR IGNORE INTO reminders_rung (person, task, reminder, at) VALUES (?, ?, ?, ?)').run(person, task, reminder, at).changes > 0;
  }

  add(subscription: string, payload: string, due: number): void { this.#db.prepare('INSERT INTO push_queue (subscription, payload, due) VALUES (?, ?, ?)').run(subscription, payload, due); }
  queued(id: number, payload: string): boolean { return Boolean(this.#db.prepare('SELECT 1 FROM push_queue WHERE id = ? AND payload = ?').get(id, payload)); }
  cancelMessage(person: string, message: string): void {
    this.#db.prepare(`DELETE FROM push_queue WHERE subscription IN (SELECT id FROM push_subscriptions WHERE person = ?)
      AND json_extract(payload, '$.message') = ?`).run(person, message);
  }
  due(now: number): Waiting[] { return this.#db.prepare('SELECT * FROM push_queue WHERE due <= ? ORDER BY id LIMIT 50').all(now) as unknown as Waiting[]; }
  later(id: number, due: number): void { this.#db.prepare('UPDATE push_queue SET due = ?, tries = tries + 1 WHERE id = ?').run(due, id); }
  done(id: number): void { this.#db.prepare('DELETE FROM push_queue WHERE id = ?').run(id); }
}
