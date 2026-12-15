// Background number checks (owner, 2026-12-15; CONCEPT.md, the right panel): every directory number is asked once —
// Telegram, from each own session, «who has this number» (nobody is added to the account's contacts); WhatsApp, whether
// the number has an account — and again after `AGAIN_DAYS`. Slowly: a channel's account asks at most `PER_DAY` numbers a
// day, evenly spread; the first «too many requests» pauses that account for a day. Off until the owner switches
// `phone_lookup` on. The answers are an observation (store/lookups.ts), never the journal; the client joins a found
// Telegram account to its person as it does a visible Telegram phone. Pure: `directoryPhones`, `nextPhone`, `due`,
// `floodSeconds`, `lookupFacts`.
import type { JournalStore } from '../store/store.ts';
import type { Lookup } from '../store/lookups.ts';
import type { LiveFeed } from '../server/live.ts';
import { foldPeople } from './fold.ts';
import { stateChanged } from '../server/system.ts';

export const SOURCE = 'phone_lookup';
export const AGAIN_DAYS = 90;
export const PER_DAY: Record<string, number> = { telegram: 20, whatsapp: 50 };
const DAY = 86_400_000;
const PHONE = /^\+[1-9]\d{6,14}$/;

// The directory's numbers once each, those of recent chats first, then the rest as the directory has them.
export function directoryPhones(people: { status: string; phones: string[] }[], recent: string[] = []): string[] {
  const all = new Set(people.filter((person) => person.status !== 'deleted').flatMap((person) => person.phones).filter((phone) => PHONE.test(phone)));
  return [...new Set([...recent.filter((phone) => all.has(phone)), ...all])];
}

// The next number an account has not asked within AGAIN_DAYS, or null.
export function nextPhone(phones: string[], asked: Map<string, string>, now: number): string | null {
  return phones.find((phone) => { const at = asked.get(phone); return !at || now - Date.parse(at) >= AGAIN_DAYS * DAY; }) ?? null;
}

// Whether an account may ask again: under the day's budget and the spacing since its last question.
export function due(lastAt: string | null, askedToday: number, perDay: number, now: number): boolean {
  return askedToday < perDay && (!lastAt || now - Date.parse(lastAt) >= DAY / perDay);
}

// Seconds to wait when a channel says «too many requests» (at least a day), or 0 for another error.
export function floodSeconds(error: unknown): number {
  const text = error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error);
  if (!/FLOOD|Too Many Requests|rate.?overlimit|429/i.test(text) && (error as { code?: unknown })?.code !== 429) return 0;
  return Math.max(Number(/(?:retry after |FLOOD_WAIT_)(\d+)/i.exec(text)?.[1] ?? 0), DAY / 1000);
}

// The System card's numbers: how many numbers, how many asked, found in Telegram, without WhatsApp.
export function lookupFacts(phones: string[], rows: Lookup[], now: number) {
  const fresh = rows.filter((row) => now - Date.parse(row.checked_at) < AGAIN_DAYS * DAY && phones.includes(row.phone));
  return {
    total: phones.length,
    checked: new Set(fresh.map((row) => row.phone)).size,
    telegram: new Set(fresh.filter((row) => row.channel === 'telegram' && row.found).map((row) => row.phone)).size,
    without_whatsapp: new Set(fresh.filter((row) => row.channel === 'whatsapp' && !row.found).map((row) => row.phone)).size,
  };
}

interface Asker { account: string; ask(phone: string): Promise<{ found: boolean; user_id?: string; name?: string } | undefined> }

export class PhoneLookup {
  #store: JournalStore;
  #live: LiveFeed;
  #isOn: () => boolean;
  #askers: () => { channel: string; asker: Asker }[];
  #paused = new Map<string, number>(); // channel|account → until
  #timer: NodeJS.Timeout | null = null;
  #busy = false;

  constructor({ store, live, isOn, askers }: { store: JournalStore; live: LiveFeed; isOn: () => boolean; askers: () => { channel: string; asker: Asker }[] }) {
    this.#store = store; this.#live = live; this.#isOn = isOn; this.#askers = askers;
  }

  start(everyMs = 60_000): void {
    if (this.#timer) return;
    this.#timer = setInterval(() => { void this.tick(); }, everyMs);
    this.#timer.unref();
  }

  stop(): void { if (this.#timer) clearInterval(this.#timer); this.#timer = null; }

  #phones(): string[] {
    const people = foldPeople(this.#store.triage.contactEvents());
    const recent = this.#store.recipients.list().map((chat) => String(chat.chat_id ?? '')).filter((id) => id.startsWith('+'));
    return directoryPhones(people, recent);
  }

  // One question per channel's account that is due. Returns how many were asked (for tests).
  async tick(now = Date.now()): Promise<number> {
    if (!this.#isOn() || this.#busy) return 0;
    this.#busy = true;
    let asked = 0;
    try {
      const phones = this.#phones();
      const rows = this.#store.lookups.all();
      for (const { channel, asker } of this.#askers()) {
        const key = `${channel}|${asker.account}`;
        if ((this.#paused.get(key) ?? 0) > now) continue;
        const since = new Date(now - DAY).toISOString();
        if (!due(this.#store.lookups.lastAt(channel, asker.account), this.#store.lookups.countSince(channel, asker.account, since), PER_DAY[channel] ?? 20, now)) continue;
        const mine = new Map(rows.filter((row) => row.channel === channel && row.account === asker.account).map((row) => [row.phone, row.checked_at]));
        const phone = nextPhone(phones, mine, now);
        if (!phone) continue;
        try {
          const answer = await asker.ask(phone);
          if (!answer) continue; // not connected now
          this.#store.lookups.save({ phone, channel, account: asker.account, checked_at: new Date(now).toISOString(), found: answer.found, user_id: answer.user_id ?? null, name: answer.name ?? null });
          asked++;
        } catch (error) {
          const wait = floodSeconds(error);
          if (wait) { this.#paused.set(key, now + wait * 1000); console.log(`Number checks: ${key} paused for ${Math.round(wait / 3600)} h`); continue; }
          // Another error: the number is put aside like an answer, so one bad number never stops the rest.
          console.error(`Number checks: ${key} failed — ${error instanceof Error ? error.message : 'error'}`);
          this.#store.lookups.save({ phone, channel, account: asker.account, checked_at: new Date(now).toISOString(), found: false, user_id: null, name: null });
        }
      }
      const paused = [...this.#paused.entries()].filter(([, until]) => until > now).map(([key, until]) => ({ key, until: new Date(until).toISOString() }));
      const info = { ...lookupFacts(phones, this.#store.lookups.all(), now), paused };
      const detail = paused.length ? 'пауза: канал попросил подождать' : null;
      const previous = this.#store.status.pulse(SOURCE, 'ok', detail, info, new Date(now).toISOString());
      stateChanged(this.#store, this.#live, SOURCE, 'ok', previous, detail);
    } catch (error) {
      console.error('Number checks failed', error instanceof Error ? error.message : error);
    } finally { this.#busy = false; }
    return asked;
  }
}

// Telegram found by number, as reply chats the client knows (`/api/recipients`): the first account that found it.
export function foundChats(rows: Lookup[]): { key: string; account: string; chat_id: string; title: string; phone: string; group: false; found: true }[] {
  const seen = new Set<string>();
  const chats = [];
  for (const row of rows) {
    if (row.channel !== 'telegram' || !row.found || !row.user_id || seen.has(row.phone)) continue;
    seen.add(row.phone);
    chats.push({ key: `${row.account}|${row.user_id}`, account: row.account, chat_id: row.user_id, title: row.name || row.phone, phone: row.phone, group: false as const, found: true as const });
  }
  return chats;
}

// Numbers WhatsApp said have no account (the client draws their icon pale).
export const withoutWhatsapp = (rows: Lookup[]): string[] => [...new Set(rows.filter((row) => row.channel === 'whatsapp' && !row.found).map((row) => row.phone))];
