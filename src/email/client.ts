import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import type { SourceState } from '../store/status.ts';
import type { MediaRef } from '../contracts/validate.ts';
import { captureConfig, emailConfig, readSyncConfig } from '../config.ts';
import { flushReads, nativeRead, nativeReads } from '../read-sync.ts';
import { actionChanged, stateChanged } from '../server/system.ts';
import { foldCounterparties, foldPeople } from '../contacts/fold.ts';
import { keeps, mailEvent, mailEventId, otherSide } from './convert.ts';
import type { Folder, MailAccount, Mailbox, MailboxFactory, ParsedMail } from './types.ts';

// One mailbox as a channel, inside the server like the WhatsApp linked device (CONCEPT.md §8.5): reads INBOX (idling for
// new letters) and «Отправленные» (every `sent_poll_s`), writes the letters the directory knows to the journal, sends the
// owner's replies from the feed one at a time and never twice, shows its state on «Система». The last letter read per
// folder is kept in `<dir>/<key>.json`, so a restart reads only what is new. Nothing here may stop the server; only ids
// and states reach the log.

type Info = Record<string, unknown>;
type Seen = { inbox: number; sent: number };

export class EmailClient {
  readonly account: MailAccount;
  readonly connector: string;
  #store: JournalStore;
  #live: LiveFeed;
  #factory: MailboxFactory;
  #file: string;
  #retryMs: number;
  #delay: number;
  #box: Mailbox | null = null;
  #open = false;
  #running = false;
  #seen: Seen | null;
  #reading = Promise.resolve();
  #readPolling = false;
  #timers = new Set<ReturnType<typeof setTimeout>>();
  #wakers = new Set<() => void>();
  #sent = new Set<string>(); // Message-IDs sent from the feed: their copy in «Отправленные» is not a new letter
  readonly unknown = new Map<string, number>(); // senders the directory does not know, with how many letters

  constructor({ account, store, live, factory, dir, retryMs = 5_000 }: { account: MailAccount; store: JournalStore; live: LiveFeed; factory: MailboxFactory; dir: string; retryMs?: number }) {
    this.account = account;
    this.connector = account.key;
    this.#store = store;
    this.#live = live;
    this.#factory = factory;
    mkdirSync(dir, { recursive: true });
    this.#file = join(dir, `${account.key}.json`);
    let seen: Seen | null = null;
    try { if (existsSync(this.#file)) seen = JSON.parse(readFileSync(this.#file, 'utf8')); } catch { /* read from the window again */ }
    this.#seen = seen;
    this.#retryMs = retryMs;
    this.#delay = retryMs;
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    for (const action of this.#store.actions.failRunning(this.connector, 'Сервер перезапустился во время отправки — проверьте в почте, ушло ли письмо')) actionChanged(this.#store, this.#live, action);
    const beat = setInterval(() => { if (this.#open) this.#health('ok', null, {}); }, emailConfig.pulse_s * 1000);
    beat.unref();
    this.#timers.add(beat);
    const sentPoll = setInterval(() => { if (this.#open) this.#queueRead('sent'); }, emailConfig.sent_poll_s * 1000);
    sentPoll.unref();
    this.#timers.add(sentPoll);
    const readPoll = setInterval(() => { this.#queueReadSync(); }, readSyncConfig.poll_s * 1000).unref();
    this.#timers.add(readPoll);
    void this.#sendLoop();
    void this.#connect();
  }

  stop(): void {
    this.#running = false;
    this.#open = false;
    for (const timer of this.#timers) { clearTimeout(timer); clearInterval(timer); }
    this.#timers.clear();
    for (const wake of [...this.#wakers]) wake();
    this.#box?.close();
    this.#box = null;
  }

  async #connect(): Promise<void> {
    if (!this.#running) return;
    const box = this.#factory(this.account);
    try { await box.open(); }
    catch (error) {
      const auth = /auth|login|credentials|password/i.test(error instanceof Error ? error.message : String(error));
      this.#health(auth ? 'login_required' : 'error', auth ? 'почта не приняла логин или пароль — проверьте в «Настройках»' : 'нет связи с почтовым сервером', {});
      try { box.close(); } catch { /* not open */ }
      this.#later(this.#backoff());
      return;
    }
    if (!this.#running) { box.close(); return; }
    this.#box = box;
    this.#open = true;
    this.#delay = this.#retryMs;
    box.onNew(() => this.#queueRead('inbox'));
    box.onSeen?.(id => { if (this.#box === box && this.#open) nativeRead(this.#store, this.#live, mailEventId(this.connector, id), 'email'); });
    box.onClose(() => {
      if (this.#box !== box) return;
      this.#open = false;
      this.#box = null;
      this.#health('error', 'связь с почтой прервалась, подключаюсь снова', {});
      this.#later(this.#backoff());
    });
    this.#health('ok', null, {});
    console.log(`E-mail ${this.account.key}: connected`);
    this.#queueRead('inbox');
    this.#queueRead('sent');
    this.#queueReadSync();
  }

  #queueReadSync(): void {
    if (!this.#open || this.#readPolling) return;
    this.#readPolling = true;
    this.#reading = this.#reading.then(async () => {
      const box = this.#box;
      if (!box || !this.#open) return;
      const since = new Date(Date.now() - readSyncConfig.history_days * 86_400_000);
      if (box.seenMessages) nativeReads(this.#store, this.#live, (await box.seenMessages(since)).map(id => mailEventId(this.connector, id)), 'email');
      if (box.markSeen) await flushReads(this.#store, 'email', this.connector, async event => {
        if (box !== this.#box || !this.#open) return false;
        // That address's inbox letters up to my boundary; a letter already seen stays seen.
        // A letter no longer in the box (moved, deleted) is skipped; an IMAP error throws and the boundary is tried again.
        for (const id of this.#store.readSync.mailUpTo(event, readSyncConfig.batch_size)) await box.markSeen!(id);
        return true;
      });
    }).catch(() => { /* An interrupted IMAP read/flag operation will retry. */ }).finally(() => { this.#readPolling = false; });
  }

  // Reads both folders now (a test, or «Обновить сейчас» later); resolves when they are read.
  poll(): Promise<void> {
    this.#queueRead('inbox');
    this.#queueRead('sent');
    return this.#reading;
  }

  // Readings go one after another (one IMAP connection).
  #queueRead(folder: Folder): void {
    this.#reading = this.#reading.then(() => this.#read(folder)).catch((error) => console.error(`E-mail ${this.account.key}: reading ${folder} failed — ${error instanceof Error ? error.name : 'error'}`));
  }

  async #read(folder: Folder): Promise<void> {
    const box = this.#box;
    if (!box || !this.#open) return;
    const since = new Date(Date.now() - emailConfig.max_age_h * 3_600_000);
    const from = this.#seen?.[folder] ?? 0;
    const letters = await box.fetch(folder, from, since);
    let last = from ? from - 1 : 0;
    const seen: string[] = []; // read in the box already: one boundary per address after the batch
    for (const letter of letters) {
      last = Math.max(last, letter.uid);
      try { if (this.#write(letter) && letter.seen) seen.push(mailEventId(this.connector, letter.messageId)); }
      catch (error) { console.error(`E-mail ${this.account.key}: letter ${letter.uid} failed — ${error instanceof Error ? `${error.name} ${(error as { status?: number }).status ?? ''}` : 'error'}`.trim()); }
    }
    if (seen.length) nativeReads(this.#store, this.#live, seen, 'email');
    const next = Math.max(last + 1, from || (await box.uidNext(folder)));
    this.#seen = { inbox: this.#seen?.inbox ?? 0, sent: this.#seen?.sent ?? 0, [folder]: next };
    writeFileSync(this.#file, JSON.stringify(this.#seen));
  }

  // True when the letter is in the journal (now or before).
  #write(letter: ParsedMail): boolean {
    if (this.#sent.has(letter.messageId)) return false; // the copy of a reply sent from the feed
    const other = otherSide(letter, this.account);
    if (this.#store.actions.byExternal(this.connector, `${other}:${letter.messageId}`)) return false;
    const known = this.#knownAddresses();
    if (!keeps(letter, this.account, { known: (address) => known.has(address), threadKnown: (ids) => this.#store.email.threadKnown(ids) })) {
      if (other && letter.folder === 'inbox') this.#noteUnknown(other);
      return false;
    }
    const media = this.#files(letter);
    const event = mailEvent(letter, this.account, media);
    if (this.#store.getEvent(event.id)) return true;
    const result = this.#store.appendEvent(event);
    if (result.created) {
      this.#live.publish(result.event);
      this.#store.status.seen(this.connector, result.event.received_at!);
    }
    return true;
  }

  // Addresses of the directory, people and companies; asked once per reading is enough (a few hundred events).
  #knownAddresses(): Set<string> {
    const events = this.#store.triage.contactEvents();
    const people = foldPeople(events).filter((person) => person.status !== 'deleted').flatMap((person) => person.emails);
    const companies = foldCounterparties(events).flatMap((company) => company.emails ?? []);
    return new Set([...people, ...companies].map((address) => address.trim().toLowerCase()));
  }

  #noteUnknown(address: string): void {
    this.unknown.set(address, (this.unknown.get(address) ?? 0) + 1);
    while (this.unknown.size > emailConfig.unknown_kept) this.unknown.delete(this.unknown.keys().next().value!);
  }

  #files(letter: ParsedMail): MediaRef[] {
    const limit = Math.min(emailConfig.media_max_bytes, captureConfig.max_media_bytes);
    const allowed = (mime: string) => captureConfig.mime_types.some((type) => type.endsWith('/*') ? mime.startsWith(type.slice(0, -1)) : mime === type);
    const media: MediaRef[] = [];
    for (const file of letter.attachments) {
      if (file.content.length > limit || !allowed(file.contentType)) continue;
      const sha = createHash('sha256').update(file.content).digest('hex');
      this.#store.putMedia(sha, file.contentType, file.content);
      media.push({ media_id: sha, mime: file.contentType, size_bytes: file.content.length });
    }
    return media;
  }

  // One approved letter. A send is not idempotent on the mail server's side, so a doubtful one is never repeated.
  async #send(): Promise<boolean> {
    if (!this.#open || !this.#box) return false;
    const action = this.#store.actions.take(this.connector);
    if (!action) return false;
    const params = action.params as { chat_id: string; text: string; subject?: string; in_reply_to?: string };
    const finish = (status: 'done' | 'failed', externalId: string | null, error: string | null) => {
      console.log(`E-mail ${this.account.key}: reply ${action.id} ${status === 'done' ? 'sent' : 'failed'}`);
      actionChanged(this.#store, this.#live, this.#store.actions.finish(action.id, this.connector, status, externalId, error).action);
    };
    try {
      const { messageId } = await this.#box.send({ from: this.account.address, to: params.chat_id, subject: params.subject || '(без темы)', text: params.text,
        ...(params.in_reply_to ? { inReplyTo: params.in_reply_to } : {}) });
      this.#sent.add(messageId);
      if (this.#sent.size > 500) this.#sent.delete(this.#sent.values().next().value!);
      finish('done', `${params.chat_id}:${messageId}`, null);
    } catch (error) {
      finish('failed', null, /auth/i.test(error instanceof Error ? error.message : '') ? 'Почта не приняла логин — проверьте ящик в «Настройках»' : 'Письмо не отправлено — проверьте в почте, не ушло ли оно');
    }
    return true;
  }

  async #sendLoop(): Promise<void> {
    while (this.#running) {
      try { if (await this.#send()) continue; }
      catch (error) { console.error(`E-mail ${this.account.key}: send failed — ${error instanceof Error ? error.name : 'error'}`); }
      await new Promise<void>((resolve) => {
        const wake = () => { clearTimeout(timer); this.#wakers.delete(wake); resolve(); };
        const timer = setTimeout(wake, 1_000);
        timer.unref();
        this.#wakers.add(wake);
      });
    }
  }

  #health(state: SourceState, detail: string | null, info: Info): void {
    const previous = this.#store.status.pulse(this.connector, state, detail, { address: this.account.address, ...info }, new Date().toISOString());
    stateChanged(this.#store, this.#live, this.connector, state, previous, detail);
  }

  #backoff(): number {
    const delay = this.#delay;
    this.#delay = Math.min(this.#delay * 2, emailConfig.reconnect_max_s * 1000);
    return delay;
  }

  #later(ms: number): void {
    if (!this.#running) return;
    const timer = setTimeout(() => { this.#timers.delete(timer); void this.#connect(); }, ms);
    timer.unref();
    this.#timers.add(timer);
  }
}
