// Who may enter the tasks app (CONCEPT.md §2.16): people invited by the owner, their one-time links and device codes, a token
// per device. Not the journal: `<DATA_DIR>/access.db`, where links, codes and tokens are only sha256 hashes — the file alone
// opens nothing. A link or a code works once; wrong ones are counted per address. Closing a person's access keeps their space.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../server/errors.ts';
import { peopleConfig, ordersConfig } from '../config.ts';

export interface Person { id: string; name: string; contact: string | null; state: 'invited' | 'active' | 'closed'; created_at: string }
export interface Device { id: string; title: string; created_at: string; seen_at: string }

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL, contact TEXT UNIQUE, state TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS codes (hash TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE, kind TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE, hash TEXT NOT NULL UNIQUE, title TEXT NOT NULL, created_at TEXT NOT NULL, seen_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_identities (connector TEXT NOT NULL, user TEXT NOT NULL, telegram_id INTEGER NOT NULL, PRIMARY KEY(connector,user), UNIQUE(connector,telegram_id));
`;
// No 0/O, 1/I/L: the code is read from one screen and typed on another.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const SEEN_EVERY_MS = 60_000;
const hashOf = (value: string) => createHash('sha256').update(value).digest('hex');
const codeOf = (value: string) => value.trim().toUpperCase().replace(/[\s-]/g, '');
const cleanName = (value: unknown): string => {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 80) throw new HttpError(400, 'Имя — от 1 до 80 символов');
  return name;
};

// «Android · Chrome» — enough to tell one's devices apart.
export function deviceTitle(agent = ''): string {
  const system = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS X/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : 'Устройство';
  const browser = /Edg\//.test(agent) ? 'Edge' : /YaBrowser/.test(agent) ? 'Яндекс' : /SamsungBrowser/.test(agent) ? 'Samsung' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\/|CriOS/.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : '';
  return [system, browser].filter(Boolean).join(' · ');
}

export class AccessStore {
  #db: DatabaseSync;
  #now: () => number;
  #wrong = new Map<string, number[]>(); // address → times of wrong codes; a restart forgets them
  constructor(file: string, now: () => number = Date.now) {
    this.#db = new DatabaseSync(file);
    this.#db.exec(SCHEMA);
    this.#now = now;
  }
  close(): void { this.#db.close(); }
  backupTo(file: string): void { this.#db.prepare('VACUUM INTO ?').run(file); }

  // The owner is a user too, for the tasks they give and are given: an id made once and the name people see.
  #meta(key: string, make: () => string): string {
    const row = this.#db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
    if (row) return row.value;
    const value = make();
    this.#db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(key, value);
    return value;
  }
  ownerId(): string { return this.#meta('owner_id', randomUUID); }
  // What the owner gave a person of the app (design 2026-12-25-tasks-app-manager): null — the app's set (registry/people.json).
  featuresOf(id: string): string[] | null {
    this.#person(id);
    const row = this.#db.prepare('SELECT value FROM meta WHERE key = ?').get(`features:${id}`) as { value: string } | undefined;
    return row ? JSON.parse(row.value) as string[] : null;
  }
  setFeatures(id: string, list: unknown): string[] | null {
    this.#person(id);
    if (list === null) { this.#db.prepare('DELETE FROM meta WHERE key = ?').run(`features:${id}`); return null; }
    if (!Array.isArray(list) || list.some((name) => !peopleConfig.person_features.includes(name))) throw new HttpError(422, 'Нет такой возможности');
    const value = [...new Set(list as string[])];
    this.#db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(`features:${id}`, JSON.stringify(value));
    return value;
  }
  ownerName(): string { return (this.#db.prepare("SELECT value FROM meta WHERE key = 'owner_name'").get() as { value: string } | undefined)?.value ?? ''; }
  orderIdentity(user: string, connector: string): number | null {
    return (this.#db.prepare('SELECT telegram_id FROM order_identities WHERE user=? AND connector=?').get(user, connector) as { telegram_id: number } | undefined)?.telegram_id ?? null;
  }
  orderUser(telegramId: number, connector: string): string | null {
    const row = this.#db.prepare('SELECT user FROM order_identities WHERE connector=? AND telegram_id=?').get(connector, telegramId) as { user: string } | undefined;
    return row && (row.user === this.ownerId() || this.get(row.user)?.state === 'active') ? row.user : null;
  }
  linkOrderIdentity(user: string, connector: string, telegramId: unknown): number | null {
    if (!ordersConfig.connectors[connector]) throw new HttpError(400, 'Неизвестный обработчик заявок');
    if (user !== this.ownerId() && this.#person(user).state !== 'active') throw new HttpError(409, 'Человек ещё не вошёл или доступ закрыт');
    if (telegramId === null) { this.#db.prepare('DELETE FROM order_identities WHERE user=? AND connector=?').run(user, connector); return null; }
    if (!Number.isSafeInteger(telegramId) || Number(telegramId) < 1 || Number(telegramId) > 2 ** 52 - 1) throw new HttpError(400, 'Укажите числовой Telegram ID');
    const other = this.#db.prepare('SELECT user FROM order_identities WHERE connector=? AND telegram_id=? AND user<>?').get(connector, telegramId as number, user);
    if (other) throw new HttpError(409, 'Этот Telegram ID уже связан с другим человеком');
    this.#db.prepare('INSERT INTO order_identities VALUES(?,?,?) ON CONFLICT(connector,user) DO UPDATE SET telegram_id=excluded.telegram_id').run(connector, user, telegramId as number);
    return telegramId as number;
  }
  setOwnerName(name: unknown): string {
    this.#db.prepare("INSERT INTO meta (key, value) VALUES ('owner_name', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(cleanName(name));
    return this.ownerName();
  }

  get(id: string): Person | null {
    return (this.#db.prepare('SELECT * FROM people WHERE id = ?').get(id) as unknown as Person | undefined) ?? null;
  }
  list(): (Person & { devices: Device[] })[] {
    return (this.#db.prepare('SELECT * FROM people ORDER BY name COLLATE NOCASE').all() as unknown as Person[]).map((person) => ({ ...person, devices: this.devices(person.id) }));
  }
  devices(person: string): Device[] {
    return this.#db.prepare('SELECT id, title, created_at, seen_at FROM devices WHERE person = ? ORDER BY created_at').all(person) as unknown as Device[];
  }
  #person(id: string): Person {
    const person = this.get(id);
    if (!person) throw new HttpError(404, 'Человек не найден');
    return person;
  }

  // A person by the owner's contact is one, however many times they are invited.
  invite(input: { name: unknown; contact?: unknown }): { person: Person; code: string; expires_at: string } {
    const name = cleanName(input.name);
    const contact = typeof input.contact === 'string' && /^[0-9a-f-]{36}$/i.test(input.contact) ? input.contact : null;
    const known = contact ? this.#db.prepare('SELECT id FROM people WHERE contact = ?').get(contact) as { id: string } | undefined : undefined;
    if (known) return this.link(known.id);
    if ((this.#db.prepare('SELECT count(*) AS n FROM people').get() as { n: number }).n >= peopleConfig.max_people) throw new HttpError(409, `Приглашено уже ${peopleConfig.max_people} человек — это предел`);
    const id = randomUUID();
    this.#db.prepare('INSERT INTO people (id, name, contact, state, created_at) VALUES (?, ?, ?, ?, ?)').run(id, name, contact, 'invited', new Date(this.#now()).toISOString());
    return this.link(id);
  }
  // A new link puts out the previous unused one.
  link(id: string): { person: Person; code: string; expires_at: string } {
    const person = this.#person(id);
    if (person.state === 'closed') throw new HttpError(409, 'Доступ закрыт. Сначала откройте его');
    return { person, ...this.#code(id, 'invite', randomBytes(24).toString('base64url'), peopleConfig.invite_days * 86_400_000) };
  }
  deviceCode(id: string): { code: string; expires_at: string } {
    const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    return this.#code(id, 'device', code, peopleConfig.device_code_minutes * 60_000);
  }
  #code(person: string, kind: string, code: string, lasts: number): { code: string; expires_at: string } {
    this.#db.prepare('DELETE FROM codes WHERE (person = ? AND kind = ? AND used_at IS NULL) OR expires_at < ?').run(person, kind, this.#now() - 30 * 86_400_000);
    this.#db.prepare('INSERT INTO codes (hash, person, kind, expires_at) VALUES (?, ?, ?, ?)').run(hashOf(code), person, kind, this.#now() + lasts);
    return { code, expires_at: new Date(this.#now() + lasts).toISOString() };
  }

  #blocked(address: string): boolean {
    const { max, minutes, max_everywhere } = peopleConfig.wrong_codes;
    const since = this.#now() - minutes * 60_000;
    let everywhere = 0;
    for (const [key, times] of this.#wrong) {
      const fresh = times.filter((time) => time > since);
      if (fresh.length) this.#wrong.set(key, fresh); else this.#wrong.delete(key);
      everywhere += fresh.length;
    }
    return (this.#wrong.get(address)?.length ?? 0) >= max || everywhere >= max_everywhere;
  }

  // A link's or a device's code → a token for this device. Wrong, used and late codes say different things only when the
  // code was real: a stranger learns nothing from them.
  join(raw: unknown, { address, agent }: { address: string; agent?: string }): { person: Person; token: string } {
    if (this.#blocked(address)) throw new HttpError(429, `Слишком много неверных кодов. Повторите через ${peopleConfig.wrong_codes.minutes} минут`);
    const text = typeof raw === 'string' ? raw.slice(0, 200) : '';
    const find = (value: string, kind: string) => this.#db.prepare('SELECT * FROM codes WHERE hash = ? AND kind = ?').get(hashOf(value), kind) as { hash: string; person: string; kind: string; expires_at: number; used_at: number | null } | undefined;
    const code = find(text.trim(), 'invite') ?? find(codeOf(text), 'device');
    if (!code) {
      this.#wrong.set(address, [...(this.#wrong.get(address) ?? []), this.#now()]);
      throw new HttpError(403, 'Код не подходит. Проверьте его или попросите новую ссылку');
    }
    if (code.used_at) throw new HttpError(410, code.kind === 'invite' ? 'Эта ссылка уже использована. Если вы вошли на другом устройстве, возьмите там код: Настройки → «Подключить устройство»' : 'Этот код уже использован. Возьмите новый');
    if (code.expires_at < this.#now()) throw new HttpError(410, code.kind === 'invite' ? 'Срок ссылки вышел. Попросите новую' : 'Срок кода вышел. Возьмите новый');
    const person = this.#person(code.person);
    if (person.state === 'closed') throw new HttpError(403, 'Доступ закрыт');
    if (this.devices(person.id).length >= peopleConfig.max_devices) throw new HttpError(409, `Подключено уже ${peopleConfig.max_devices} устройств. Отключите лишнее в настройках`);
    const token = randomBytes(32).toString('base64url');
    const at = new Date(this.#now()).toISOString();
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      this.#db.prepare('UPDATE codes SET used_at = ? WHERE hash = ?').run(this.#now(), code.hash);
      this.#db.prepare('INSERT INTO devices (id, person, hash, title, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), person.id, hashOf(token), deviceTitle(agent), at, at);
      this.#db.prepare("UPDATE people SET state = 'active' WHERE id = ?").run(person.id);
      this.#db.exec('COMMIT');
    } catch (error) { this.#db.exec('ROLLBACK'); throw error; }
    return { person: this.#person(person.id), token };
  }

  // The person and the device behind `Authorization: Bearer …`, or null. The closed ones come back too: the caller decides.
  auth(header: string | undefined): { person: Person; device: string } | null {
    const token = /^Bearer (\S{20,200})$/.exec(header ?? '')?.[1];
    if (!token) return null;
    const row = this.#db.prepare('SELECT id, person, seen_at FROM devices WHERE hash = ?').get(hashOf(token)) as { id: string; person: string; seen_at: string } | undefined;
    if (!row) return null;
    if (this.#now() - Date.parse(row.seen_at) > SEEN_EVERY_MS) this.#db.prepare('UPDATE devices SET seen_at = ? WHERE id = ?').run(new Date(this.#now()).toISOString(), row.id);
    return { person: this.#person(row.person), device: row.id };
  }

  rename(id: string, name: unknown): Person { this.#person(id); this.#db.prepare('UPDATE people SET name = ? WHERE id = ?').run(cleanName(name), id); return this.#person(id); }
  setState(id: string, state: unknown): Person {
    if (state !== 'active' && state !== 'closed') throw new HttpError(400, 'Нужно state: active или closed');
    const person = this.#person(id);
    // Opened again before the first entry, the person is still only invited.
    const next = state === 'active' && !this.devices(id).length ? 'invited' : state;
    this.#db.prepare('UPDATE people SET state = ? WHERE id = ?').run(next, id);
    if (state === 'closed') this.#db.prepare('DELETE FROM codes WHERE person = ? AND used_at IS NULL').run(id);
    return { ...person, state: next };
  }
  dropDevice(person: string, device: string): void {
    if (!this.#db.prepare('DELETE FROM devices WHERE id = ? AND person = ?').run(device, person).changes) throw new HttpError(404, 'Устройство не найдено');
  }
  remove(id: string): void { this.#person(id); this.#db.prepare('DELETE FROM people WHERE id = ?').run(id); this.#db.prepare('DELETE FROM meta WHERE key = ?').run(`features:${id}`); this.#db.prepare('DELETE FROM order_identities WHERE user=?').run(id); }
}
