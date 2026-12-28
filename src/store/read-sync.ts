// Queries exact, append-only owner marks that have no native confirmation yet.
import type { DatabaseSync } from 'node:sqlite';

const exact = (alias: string) => `${alias}.kind = 'correction' AND json_extract(${alias}.payload, '$.data.op') = 'read_message'`;
const native = `NOT EXISTS (SELECT 1 FROM events n WHERE ${exact('n')} AND n.author = 'system' AND json_extract(n.payload, '$.ref.id') = m.id)`;
const accountFields: Record<string, string> = { telegram: 'telegram.account', whatsapp: 'whatsapp.account', email: 'email.account' };

export class ReadSyncQueries {
  private db: DatabaseSync;
  constructor(db: DatabaseSync) { this.db = db; }

  pending(source: string, account: string, limit: number): string[] {
    const field = accountFields[source];
    if (!field) return [];
    const identifiable = source === 'whatsapp' ? "AND (json_extract(m.payload, '$.data.whatsapp.message_id') IS NOT NULL OR EXISTS (SELECT 1 FROM read_sync_wa_keys k WHERE k.id = m.id))" : '';
    return (this.db.prepare(`SELECT DISTINCT m.id FROM events c JOIN events m ON m.id = json_extract(c.payload, '$.ref.id')
      WHERE ${exact('c')} AND c.author = 'me' AND c.source = 'app' AND m.source = ?
      AND json_extract(m.payload, '$.data.${field}') = ? ${identifiable} AND ${native}
      ORDER BY (SELECT attempted_at FROM read_sync_attempts a WHERE a.id = m.id), c.received_at LIMIT ?`).all(source, account, limit) as { id: string }[]).map(row => row.id);
  }

  attempted(id: string): void {
    this.db.prepare('INSERT INTO read_sync_attempts(id, attempted_at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET attempted_at = excluded.attempted_at').run(id, new Date().toISOString());
  }

  keepWhatsAppKey(id: string, jid: string, messageId: string): void {
    this.db.prepare('INSERT OR IGNORE INTO read_sync_wa_keys(id, jid, message_id) VALUES (?, ?, ?)').run(id, jid, messageId);
  }

  whatsappKey(id: string): { jid: string; message_id: string } | undefined {
    return this.db.prepare('SELECT jid, message_id FROM read_sync_wa_keys WHERE id = ?').get(id) as { jid: string; message_id: string } | undefined;
  }

  telegramInbox(account: string, chat: string, upTo: number): string[] {
    return (this.db.prepare(`SELECT m.id FROM events m WHERE m.source = 'telegram' AND m.author LIKE 'contact:%'
      AND json_extract(m.payload, '$.data.telegram.account') = ? AND json_extract(m.payload, '$.data.telegram.chat_id') = ?
      AND json_extract(m.payload, '$.data.telegram.message_id') <= ? AND ${native}`).all(account, chat, upTo) as { id: string }[]).map(row => row.id);
  }

  telegramChats(account: string, since: string): string[] {
    return (this.db.prepare(`SELECT DISTINCT json_extract(m.payload, '$.data.telegram.chat_id') AS chat FROM events m
      WHERE m.source = 'telegram' AND m.author LIKE 'contact:%' AND m.ts >= ?
      AND json_extract(m.payload, '$.data.telegram.account') = ? AND ${native}`).all(since, account) as { chat: string }[]).map(row => row.chat);
  }
}
