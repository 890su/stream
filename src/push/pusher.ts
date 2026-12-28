// Sends notifications to phones and browsers (Web Push, CONCEPT.md §2.16): the text is encrypted for the device, the service in between
// cannot read it. In the person's quiet hours a notice waits for their end. The server's key pair is made once and kept in
// `<DATA_DIR>/push.json`; changing it would break every subscription.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import webpush from 'web-push';
import type { Notice } from '../share/notices.ts';
import type { PushStore, Quiet, Subscription } from './store.ts';

export interface Keys { publicKey: string; privateKey: string }
export function pushKeys(file: string): Keys {
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Keys;
  const keys = webpush.generateVAPIDKeys();
  writeFileSync(file, JSON.stringify(keys), { mode: 0o600, flag: 'wx' });
  return keys;
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
// Milliseconds until the quiet hours end; 0 — not quiet now. The clock is the person's own.
export function quietLeft(quiet: Quiet, now: number): number {
  if (!quiet.on || quiet.from === quiet.to) return 0;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: quiet.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now));
  const [at, from, to] = [minutes(parts), minutes(quiet.from), minutes(quiet.to)];
  const inside = from < to ? at >= from && at < to : at >= from || at < to;
  return inside ? ((to - at + 1440) % 1440) * 60_000 - (now % 60_000) : 0;
}

type Send = (subscription: Subscription, payload: string) => Promise<void>;
const RETRY_MS = [60_000, 5 * 60_000, 30 * 60_000];
const TICK_MS = 30_000;

export class Pusher {
  readonly publicKey: string;
  #store: PushStore;
  #send: Send;
  #now: () => number;
  #timer: NodeJS.Timeout | undefined;
  #busy: Promise<void> | null = null;

  // `subject` — who sends, as the push services ask: the app's address. `send` replaces the network in tests.
  constructor({ store, keys, subject, send, now = Date.now }: { store: PushStore; keys: Keys; subject: string; send?: Send; now?: () => number }) {
    this.publicKey = keys.publicKey;
    this.#store = store;
    this.#now = now;
    this.#send = send ?? (async ({ endpoint, p256dh, auth }, payload) => {
      await webpush.sendNotification({ endpoint, keys: { p256dh, auth } }, payload, { vapidDetails: { subject, ...keys }, TTL: 86_400, urgency: 'high', timeout: 15_000 });
    });
  }
  get store(): PushStore { return this.#store; }
  start(): void { this.#timer ??= setInterval(() => void this.flush(), TICK_MS).unref(); void this.flush(); }
  stop(): void { clearInterval(this.#timer); this.#timer = undefined; }

  tell({ to, title, body, task, chat, message, badge, tag = task, urgent = false }: Notice): void {
    const now = this.#now();
    const due = now + (urgent ? 0 : quietLeft(this.#store.quiet(to), now));
    // One task — one notification on the screen: the newer takes the place of the older.
    for (const { id } of this.#store.of(to)) this.#store.add(id, JSON.stringify({ title, body, tag, task, chat, message, badge }), due);
    if (due <= now) void this.flush();
  }

  flush(): Promise<void> {
    this.#busy ??= this.#round().catch((error) => console.error('Push', error instanceof Error ? error.message : error)).finally(() => { this.#busy = null; });
    return this.#busy;
  }
  async #round(): Promise<void> {
    for (let batch = this.#store.due(this.#now()); batch.length; batch = this.#store.due(this.#now())) {
      for (const waiting of batch) {
        if (!this.#store.queued(waiting.id, waiting.payload)) continue; // read while a previous delivery was in flight
        const subscription = this.#store.get(waiting.subscription);
        if (!subscription) { this.#store.done(waiting.id); continue; }
        try { await this.#send(subscription, waiting.payload); if (this.#store.queued(waiting.id, waiting.payload)) this.#store.done(waiting.id); } catch (error) {
          if (!this.#store.queued(waiting.id, waiting.payload)) continue;
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) { this.#store.drop(subscription.id); continue; } // the browser took the permission back
          const wait = RETRY_MS[waiting.tries];
          if (wait === undefined || status === 400 || status === 413) this.#store.done(waiting.id); else this.#store.later(waiting.id, this.#now() + wait);
          console.error('Push not sent', status ?? (error instanceof Error ? error.message : 'unknown'));
        }
      }
    }
  }
}
