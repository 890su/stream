// The journal's lookups by kind, reference, chat, letter and Viber chat use an index instead of reading and parsing
// every event (src/store/schema.sql, 2026-12-07). The real queries are recorded as they are prepared, then explained.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { TelegramQueries } from '../src/store/telegram.ts';
import { ViberQueries } from '../src/store/viber.ts';
import { EmailQueries } from '../src/store/email.ts';
import { ReceiptQueries } from '../src/store/receipts.ts';
import { TriageStore } from '../src/store/triage.ts';

function recording() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../src/store/schema.sql', import.meta.url), 'utf8'));
  const seen: string[] = [];
  const proxy = new Proxy(db, {
    get(target, name) {
      if (name === 'prepare') return (sql: string) => { seen.push(sql); return target.prepare(sql); };
      const value = Reflect.get(target, name);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as DatabaseSync;
  // The plan of the last prepared statement that reads events: its lines.
  const plan = () => {
    const sql = seen.filter((text) => /FROM events/.test(text)).at(-1)!;
    const params = (sql.match(/\?/g) ?? []).map(() => null);
    return (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]).map((row) => row.detail).join('\n');
  };
  return { db: proxy, plan, seen };
}

const indexed = (plan: string, index: string) => {
  assert.match(plan, new RegExp(`USING (COVERING )?INDEX ${index}`), plan);
  assert.doesNotMatch(plan, /SCAN events\b(?! USING)/, plan);
};

test('Telegram: an album, the last message of a chat, a forward\'s origin', () => {
  const { db, plan } = recording();
  const telegram = new TelegramQueries(db);
  telegram.albumFirst('pl', '100', 'album');
  indexed(plan(), 'events_telegram_chat');
  telegram.lastIncomingAt('pl', '100');
  indexed(plan(), 'events_telegram_chat');
  telegram.forwardOrigin('7', '2026-12-07T08:00:00Z', '100');
  indexed(plan(), 'events_telegram_from');
});

test('a letter\'s thread, a Viber message seen again, a read receipt', () => {
  const { db, plan, seen } = recording();
  new EmailQueries(db).threadKnown(['<a@b>']);
  const letter = seen.find((sql) => sql.includes('message_id'))!;
  assert.ok(letter);
  indexed(plan(), 'events_email_message');
  new ViberQueries(db).mineSeen({ phone: '+48600100200', name: 'Анна' }, 'Привет', '2026-12-07T08:00:00Z', 60_000);
  indexed(plan(), 'events_viber_chat');
  new ViberQueries(db).mineSeen({ name: 'Анна' }, 'Привет', '2026-12-07T08:00:00Z', 60_000);
  indexed(plan(), 'events_viber_chat');
  new ReceiptQueries(db).telegramOwn('pl', 'tg_user_pl', '100', 50, '2026-11-01T00:00:00Z');
  assert.match(plan(), /USING INDEX events_(telegram_chat|received)/);
});

test('the triage: corrections and changes of one record, the folds by kind', () => {
  const { db, plan } = recording();
  const triage = new TriageStore(db);
  triage.corrections('0b1c2d3e-0000-4000-8000-000000000000');
  indexed(plan(), 'events_ref');
  triage.taskEvents('0b1c2d3e-0000-4000-8000-000000000000');
  indexed(plan(), 'events_ref');
  triage.partsOf('0b1c2d3e-0000-4000-8000-000000000000');
  indexed(plan(), 'events_parent');
  triage.projectEvents();
  indexed(plan(), 'events_kind');
});
