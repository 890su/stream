// JournalStore: the append-only events table, media files, and the derived stores (actions, status, Telegram, Viber, tasks, receipts).
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateEvent } from '../contracts/validate.ts';
import { checkCorrectionShape, checkCorrectionTarget, linkTargets, checkLinkTarget } from '../contracts/correction.ts';
import { checkTagging } from '../contracts/tagging.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import { checkPhone } from '../contracts/phone.ts';
import { checkTelegram } from '../contracts/telegram.ts';
import { checkViber } from '../contracts/viber.ts';
import { checkWhatsapp } from '../contracts/whatsapp.ts';
import { checkTask } from '../contracts/task.ts';
import { checkContactLink } from '../contracts/contactlinks.ts';
import { checkReview } from '../contracts/review.ts';
import { checkEmail } from '../contracts/email.ts';
import { checkReceipt, checkReceiptTarget } from '../contracts/receipt.ts';
import { ActionStore } from './actions.ts';
import { TaskCommandStore } from './taskcommands.ts';
import { StatusStore } from './status.ts';
import { TelegramQueries } from './telegram.ts';
import { ViberQueries } from './viber.ts';
import { ConnectionStore } from './connections.ts';
import { RecipientQueries } from './recipients.ts';
import { TriageStore } from './triage.ts';
import { EmailQueries } from './email.ts';
import { ReceiptQueries } from './receipts.ts';
import { ReadSyncQueries } from './read-sync.ts';
import { LookupStore } from './lookups.ts';
import { SearchQueries } from './search.ts';
import { AiLog } from './ailog.ts';
import { GoogleContactStore, type GoogleCopy } from './google-contacts.ts';
import { HttpError } from '../server/errors.ts';
import { captureConfig } from '../config.ts';
import { repeatChange, repeatKids } from '../tasks/repeat.ts';
import { DEFAULT_ZONE } from '../tasks/zones.ts';

export interface MediaRecord { id: string; mime: string; size_bytes: number; path: string; created_at: string }
interface EventRow { id: string; schema_version: 1; source: string; author: string; ts: string; received_at: string; kind: string; payload: string; reply_to: string | null; topic_hint: string | null; body_hash: string }

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function fromRow(row: EventRow): JournalEvent {
  const { body_hash, payload, ...fields } = row;
  return { ...fields, payload: JSON.parse(payload) };
}

export class JournalStore {
  #db: DatabaseSync;
  #mediaDirectory: string;
  readonly actions: ActionStore;
  readonly taskCommands: TaskCommandStore;
  readonly status: StatusStore;
  readonly telegram: TelegramQueries;
  readonly viber: ViberQueries;
  readonly connections: ConnectionStore;
  readonly recipients: RecipientQueries;
  readonly triage: TriageStore;
  readonly ailog: AiLog;
  readonly googleContacts: GoogleContactStore;
  readonly email: EmailQueries;
  readonly receipts: ReceiptQueries;
  readonly readSync: ReadSyncQueries;
  readonly search: SearchQueries;
  readonly lookups: LookupStore;
  // The time zone of the journal's person, for the next task of a repeat; set where the people are known (src/share/setup.ts).
  zone: () => string = () => DEFAULT_ZONE;

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true });
    this.#mediaDirectory = join(directory, 'media');
    mkdirSync(this.#mediaDirectory, { recursive: true });
    this.#db = new DatabaseSync(join(directory, 'stream.db'));
    this.#db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
    this.actions = new ActionStore(this.#db);
    this.taskCommands = new TaskCommandStore(this.#db);
    this.status = new StatusStore(this.#db);
    this.telegram = new TelegramQueries(this.#db);
    this.viber = new ViberQueries(this.#db);
    this.connections = new ConnectionStore(this.#db);
    this.recipients = new RecipientQueries(this.#db, this.connections, this.telegram);
    this.triage = new TriageStore(this.#db);
    this.ailog = new AiLog(this.#db);
    this.googleContacts = new GoogleContactStore(this.#db);
    this.email = new EmailQueries(this.#db);
    this.receipts = new ReceiptQueries(this.#db);
    this.readSync = new ReadSyncQueries(this.#db);
    this.search = new SearchQueries(this.#db);
    this.readSync.rebuild((id) => this.getEvent(id), () => this.#readMarks());
    this.lookups = new LookupStore(this.#db);
  }

  close(): void { this.#db.close(); }

  backupTo(destination: string): void {
    mkdirSync(destination);
    try {
      this.#db.prepare('VACUUM INTO ?').run(join(destination, 'stream.db'));
      const snapshot = new DatabaseSync(join(destination, 'stream.db'), { readOnly: true });
      try {
        mkdirSync(join(destination, 'media'));
        const media = snapshot.prepare('SELECT path FROM media').all() as { path: string }[];
        for (const item of media) copyFileSync(join(this.#mediaDirectory, item.path), join(destination, 'media', item.path));
      } finally { snapshot.close(); }
    } catch (error) { rmSync(destination, { recursive: true, force: true }); throw error; }
  }

  appendEvent(input: JournalEvent, fromGoogle = false): { created: boolean; event: JournalEvent; related?: JournalEvent; kids?: JournalEvent[] } {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = this.#insertEvent(input);
      if (result.created && !fromGoogle && input.kind === 'contact_change' && input.source === 'app' && input.author === 'me') {
        this.googleContacts.track?.(result.event);
      }
      const next = result.created ? repeatChange(result.event, (id) => this.triage.taskEvents(id), { zone: this.zone(), eventOf: (id) => this.getEvent(id) }) : null;
      const related = next ? this.#insertEvent(next).event : undefined;
      const kids = related ? repeatKids(result.event.payload.ref!.id, related, { eventsOf: (id) => this.triage.taskEvents(id), kidsOf: (id) => this.triage.partsOf(id) }).map((item) => this.#insertEvent(item).event) : [];
      if (result.created) this.ailog.observe(result.event); // the owner's answers settle the AI's proposals
      if (result.created && result.event.kind === 'correction') this.readSync.observe(result.event, this.getEvent(String(result.event.payload.ref?.id)));
      this.#db.exec('COMMIT');
      return related ? { ...result, related, kids } : result;
    } catch (error) { this.#db.exec('ROLLBACK'); throw error; }
  }

  importGoogleContacts(account: string, cursor: string | null, syncedAt: string, copies: GoogleCopy[], changes: JournalEvent[]): JournalEvent[] {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const created = changes.map((event) => this.#insertEvent(event)).filter((result) => result.created).map((result) => result.event);
      this.googleContacts.save(account, cursor, syncedAt, copies);
      this.#db.exec('COMMIT');
      return created;
    } catch (error) { this.#db.exec('ROLLBACK'); throw error; }
  }

  #insertEvent(input: JournalEvent): { created: boolean; event: JournalEvent } {
    validateEvent(input);
    checkCorrectionShape(input);
    checkTagging(input);
    checkPhone(input);
    checkTelegram(input);
    checkViber(input);
    checkWhatsapp(input);
    checkTask(input);
    checkReview(input);
    checkEmail(input);
    checkReceipt(input);
    // Server time is excluded, and omitted nullable fields have one canonical form.
    const { received_at, ...body } = input;
    const normalized = { ...body, reply_to: input.reply_to ?? null, topic_hint: input.topic_hint ?? null };
    const hash = createHash('sha256').update(canonical(normalized)).digest('hex');
    const existing = this.#db.prepare('SELECT * FROM events WHERE id = ?').get(input.id) as unknown as EventRow | undefined;
    if (existing) {
      if (existing.body_hash !== hash) throw new HttpError(409, 'Этот id уже принят с другим содержимым');
      return { created: false, event: fromRow(existing) };
    }
    checkContactLink(input, () => this.triage.contactEvents(), (id) => this.getEvent(id));
    if (input.kind === 'correction') checkCorrectionTarget(input, this.getEvent(input.payload.ref!.id));
    if (input.kind === 'receipt') checkReceiptTarget(this.getEvent(input.payload.ref!.id));
    for (const target of linkTargets(input)) checkLinkTarget(this.getEvent(target));
    for (const reference of input.payload.media ?? []) {
      const media = this.getMedia(reference.media_id);
      if (!media) throw new HttpError(422, 'Сначала загрузите все медиа');
      if (reference.mime !== media.mime || (reference.size_bytes !== undefined && reference.size_bytes !== media.size_bytes)) {
        throw new HttpError(422, 'Метаданные медиа не совпадают с загруженным файлом');
      }
    }
    const latest = this.#db.prepare('SELECT received_at FROM events ORDER BY received_at DESC LIMIT 1').get() as { received_at: string } | undefined;
    const timestamp = new Date(Math.max(Date.now(), latest ? Date.parse(latest.received_at) + 1 : 0)).toISOString();
    this.#db.prepare(`INSERT INTO events
      (id, schema_version, source, author, ts, received_at, kind, payload, reply_to, topic_hint, body_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(input.id, input.schema_version, input.source, input.author,
      input.ts, timestamp, input.kind, JSON.stringify(input.payload), normalized.reply_to, normalized.topic_hint, hash);
    this.actions.fromEvent(input, timestamp);
    return { created: true, event: { ...normalized, received_at: timestamp } };
  }

  listEvents({ before, limit }: { before?: string; limit: number }): { events: JournalEvent[]; next_before: string | null } {
    const rows = (before
      ? this.#db.prepare('SELECT * FROM events WHERE received_at < ? ORDER BY received_at DESC LIMIT ?').all(before, limit + 1)
      : this.#db.prepare('SELECT * FROM events ORDER BY received_at DESC LIMIT ?').all(limit + 1)) as unknown as EventRow[];
    const events = rows.slice(0, limit).map(fromRow);
    return { events, next_before: rows.length > limit ? events.at(-1)!.received_at! : null };
  }

  // Forward recovery after a disconnect. Only the server's monotonic receipt time orders this walk.
  eventsAfter(after: string, limit: number): { events: JournalEvent[]; next_after: string | null } {
    const rows = this.#db.prepare('SELECT * FROM events WHERE received_at > ? ORDER BY received_at LIMIT ?')
      .all(after, limit + 1) as unknown as EventRow[];
    const events = rows.slice(0, limit).map(fromRow);
    return { events, next_after: rows.length > limit ? events.at(-1)!.received_at! : null };
  }

  getEvent(id: string): JournalEvent | undefined {
    const row = this.#db.prepare('SELECT * FROM events WHERE id = ?').get(id) as unknown as EventRow | undefined;
    return row && fromRow(row);
  }

  // Every read mark of any kind, in the order received: seeds the read boundaries once (src/store/read-sync.ts).
  #readMarks(): JournalEvent[] {
    return (this.#db.prepare(`SELECT * FROM events WHERE kind = 'correction'
      AND json_extract(payload, '$.data.op') IN ('read_up_to', 'read_message', 'read') ORDER BY received_at`).all() as unknown as EventRow[]).map(fromRow);
  }

  getMedia(id: string): MediaRecord | undefined {
    return this.#db.prepare('SELECT * FROM media WHERE id = ?').get(id) as unknown as MediaRecord | undefined;
  }

  putMedia(id: string, mime: string, bytes: Buffer): { created: boolean; media: MediaRecord } {
    if (!/^[a-f0-9]{64}$/.test(id) || createHash('sha256').update(bytes).digest('hex') !== id) throw new HttpError(400, 'Хеш медиа не совпадает');
    if (bytes.length > captureConfig.max_media_bytes) throw new HttpError(413, 'Файл слишком большой');
    const baseMime = mime.split(';')[0]!.trim().toLowerCase();
    const allowed = captureConfig.mime_types.some((type) => type.endsWith('/*') ? baseMime.startsWith(type.slice(0, -1)) : baseMime === type);
    if (!allowed) throw new HttpError(415, 'Формат файла не поддерживается');
    const existing = this.getMedia(id);
    if (existing && existsSync(join(this.#mediaDirectory, existing.path))) return { created: false, media: existing };
    const temporary = join(this.#mediaDirectory, `${id}.${randomUUID()}.tmp`);
    // Publish the complete file before its metadata. A retry repairs an interrupted upload.
    try {
      writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600, flush: true });
      renameSync(temporary, join(this.#mediaDirectory, id));
      this.#db.prepare('INSERT OR IGNORE INTO media (id, mime, size_bytes, path, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, mime, bytes.length, id, new Date().toISOString());
    } finally { rmSync(temporary, { force: true }); }
    return { created: !existing, media: this.getMedia(id)! };
  }

  mediaBytes(): number { return (this.#db.prepare('SELECT coalesce(sum(size_bytes), 0) AS n FROM media').get() as { n: number }).n; }
  mediaList(): MediaRecord[] { return this.#db.prepare('SELECT * FROM media ORDER BY created_at').all() as unknown as MediaRecord[]; }

  readMedia(id: string): { media: MediaRecord; bytes: Buffer } | undefined {
    const media = this.getMedia(id);
    return media ? { media, bytes: readFileSync(join(this.#mediaDirectory, media.path)) } : undefined;
  }
}
