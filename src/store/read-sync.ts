// Read boundaries per native chat (CONCEPT.md §2.5): my boundary, the channel's, and what was sent outward. Connector state,
// not journal facts: kept current on append and rebuilt from the journal's read marks when the table is empty.
import type { DatabaseSync } from 'node:sqlite';
import type { JournalEvent } from '../contracts/validate.ts';
// @ts-expect-error One rule for the server and the app.
import { readChat, position, later, incomingMessage } from '../../web/readchat.js';

type Place = { t: number; r: string };
type Row = { chat: string; source: string; account: string; mine_id: string | null; mine_t: number | null; mine_r: string | null;
  native_id: string | null; native_t: number | null; native_r: string | null; sent_id: string | null };
export type PendingRead = { chat: string; id: string };

// Only `read_up_to` is written now; the older marks seed the boundaries once, when the table is built.
const LIVE_OPS = new Set(['read_up_to']);
const SEED_OPS = new Set(['read_up_to', 'read_message', 'read']);
const placeOf = (t: number | null, r: string | null): Place | null => (t === null ? null : { t, r: r ?? '' });
const sourceOf = (chat: string) => ({ tg: 'telegram', wa: 'whatsapp', mail: 'email', phone: 'android_phone', viber: 'viber' } as Record<string, string>)[chat.split(':')[0]!] ?? '';
const accountOf = (chat: string) => (['tg', 'wa', 'mail'].includes(chat.split(':')[0]!) ? chat.split(':')[1]! : '');

export class ReadSyncQueries {
  private db: DatabaseSync;
  constructor(db: DatabaseSync) { this.db = db; }

  #row(chat: string): Row | undefined { return this.db.prepare('SELECT * FROM read_marks WHERE chat = ?').get(chat) as Row | undefined; }

  // The chat's boundary: the later of mine and the channel's.
  top(chat: string): Place | null {
    const row = this.#row(chat);
    if (!row) return null;
    const mine = placeOf(row.mine_t, row.mine_r), native = placeOf(row.native_t, row.native_r);
    return mine && later(mine, native) ? mine : native;
  }

  isRead(event: JournalEvent): boolean {
    const chat = readChat(event);
    const top = chat ? this.top(chat) : null;
    return Boolean(top) && !later(position(event), top);
  }

  // A read mark was appended (or replayed on rebuild): move my or the channel's boundary forward.
  observe(mark: JournalEvent, target: JournalEvent | undefined, ops = LIVE_OPS): void {
    if (mark.kind !== 'correction' || !ops.has(String(mark.payload.data?.op)) || !target || !incomingMessage(target)) return;
    const side = mark.author === 'system' ? 'native' : 'mine';
    this.move(target, side);
  }

  move(target: JournalEvent, side: 'mine' | 'native'): void {
    const chat = readChat(target);
    if (!chat) return;
    const here = position(target);
    const row = this.#row(chat);
    const current = row ? placeOf(side === 'mine' ? row.mine_t : row.native_t, side === 'mine' ? row.mine_r : row.native_r) : null;
    if (!later(here, current)) return;
    this.db.prepare(`INSERT INTO read_marks(chat, source, account, ${side}_id, ${side}_t, ${side}_r) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(chat) DO UPDATE SET ${side}_id = excluded.${side}_id, ${side}_t = excluded.${side}_t, ${side}_r = excluded.${side}_r`)
      .run(chat, sourceOf(chat), accountOf(chat), target.id, here.t, here.r);
  }

  // My boundaries the channel has neither been sent nor reached by itself.
  pending(source: string, account: string, limit: number): PendingRead[] {
    return (this.db.prepare(`SELECT chat, mine_id FROM read_marks WHERE source = ? AND account = ? AND mine_id IS NOT NULL
      AND (sent_id IS NULL OR sent_id <> mine_id)
      AND (native_t IS NULL OR mine_t > native_t OR (mine_t = native_t AND mine_r > native_r)) LIMIT ?`).all(source, account, limit) as { chat: string; mine_id: string }[])
      .map(row => ({ chat: row.chat, id: row.mine_id }));
  }

  sent(chat: string, id: string): void { this.db.prepare('UPDATE read_marks SET sent_id = ? WHERE chat = ?').run(id, chat); }

  // What the channel already has as read: its own boundary or the last one sent to it. A send covers only what is after.
  #channelHas(chat: string): Place {
    const row = this.#row(chat);
    const native = row ? placeOf(row.native_t, row.native_r) : null;
    const sentRow = row?.sent_id ? this.db.prepare('SELECT ts, received_at FROM events WHERE id = ?').get(row.sent_id) as { ts: string; received_at: string } | undefined : undefined;
    const sent = sentRow ? position(sentRow) : null;
    return (sent && later(sent, native) ? sent : native) ?? { t: -Infinity, r: '' };
  }

  // From the journal, once: every read mark of any kind seeds the boundaries; nothing older is sent again.
  rebuild(eventOf: (id: string) => JournalEvent | undefined, marks: () => JournalEvent[]): void {
    if (this.db.prepare('SELECT 1 FROM read_marks LIMIT 1').get()) return;
    for (const mark of marks()) this.observe(mark, eventOf(String(mark.payload.ref?.id)), SEED_OPS);
    this.db.exec('UPDATE read_marks SET sent_id = mine_id');
  }

  // The newest stored incoming Telegram message of a chat at or before the channel's read boundary.
  telegramUpTo(account: string, chat: string, upTo: number): string | undefined {
    return (this.db.prepare(`SELECT id FROM events WHERE source = 'telegram' AND author LIKE 'contact:%'
      AND json_extract(payload, '$.data.telegram.account') = ? AND json_extract(payload, '$.data.telegram.chat_id') = ?
      AND json_extract(payload, '$.data.telegram.message_id') <= ? ORDER BY json_extract(payload, '$.data.telegram.message_id') DESC LIMIT 1`)
      .get(account, chat, upTo) as { id: string } | undefined)?.id;
  }

  // Telegram chats with incoming messages since then: their inbox boundaries are asked after a start.
  telegramChats(account: string, since: string): string[] {
    return (this.db.prepare(`SELECT DISTINCT json_extract(payload, '$.data.telegram.chat_id') AS chat FROM events
      WHERE source = 'telegram' AND author LIKE 'contact:%' AND ts >= ? AND json_extract(payload, '$.data.telegram.account') = ?`)
      .all(since, account) as { chat: string }[]).map(row => String(row.chat));
  }

  // The newest incoming WhatsApp messages of a chat up to the boundary, with their native keys (newer events carry them,
  // older ones were kept aside when the history was read back).
  whatsappUpTo(target: JournalEvent, limit: number): { jid: string; message_id: string }[] {
    const data = target.payload.data?.whatsapp as { account: string; jid: string };
    return (this.db.prepare(`SELECT e.id, e.ts, e.received_at, json_extract(e.payload, '$.data.whatsapp.message_id') AS message_id, k.message_id AS kept FROM events e
      LEFT JOIN read_sync_wa_keys k ON k.id = e.id
      WHERE e.source = 'whatsapp' AND e.author LIKE 'contact:%' AND json_extract(e.payload, '$.data.whatsapp.account') = ?
      AND json_extract(e.payload, '$.data.whatsapp.jid') = ? AND (e.ts < ? OR (e.ts = ? AND e.received_at <= ?))
      ORDER BY e.ts DESC, e.received_at DESC LIMIT ?`).all(data.account, data.jid, target.ts, target.ts, target.received_at ?? '', limit) as { ts: string; received_at: string; message_id: string | null; kept: string | null }[])
      .filter(row => later(position(row), this.#channelHas(readChat(target))))
      .map(row => row.message_id ?? row.kept).filter((id): id is string => Boolean(id)).map(message_id => ({ jid: data.jid, message_id }));
  }

  // The newest incoming letters of that address in that box up to the boundary (their Message-IDs).
  mailUpTo(target: JournalEvent, limit: number): string[] {
    const data = target.payload.data?.email as { account: string; address: string };
    return (this.db.prepare(`SELECT ts, received_at, json_extract(payload, '$.data.email.message_id') AS message_id FROM events
      WHERE source = 'email' AND author LIKE 'contact:%' AND json_extract(payload, '$.data.email.account') = ?
      AND lower(json_extract(payload, '$.data.email.address')) = ? AND (ts < ? OR (ts = ? AND received_at <= ?))
      ORDER BY ts DESC, received_at DESC LIMIT ?`).all(data.account, String(data.address).toLowerCase(), target.ts, target.ts, target.received_at ?? '', limit) as { ts: string; received_at: string; message_id: string | null }[])
      .filter(row => later(position(row), this.#channelHas(readChat(target))))
      .map(row => row.message_id).filter((id): id is string => Boolean(id));
  }

  keepWhatsAppKey(id: string, jid: string, messageId: string): void {
    this.db.prepare('INSERT OR IGNORE INTO read_sync_wa_keys(id, jid, message_id) VALUES (?, ?, ?)').run(id, jid, messageId);
  }
}
