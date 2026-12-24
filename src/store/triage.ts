import type { DatabaseSync } from 'node:sqlite';
import type { JournalEvent } from '../contracts/validate.ts';

// What the task triage reads and remembers (CONCEPT.md §2.8): messages not looked at yet, task events,
// corrections of a message, AI spending.

const MESSAGE_KINDS = ['text', 'voice', 'photo', 'file', 'link', 'call', 'sms'];
interface Row { id: string; schema_version: 1; source: string; author: string; ts: string; received_at: string; kind: string; payload: string; reply_to: string | null; topic_hint: string | null }
const fromRow = (row: Row & { body_hash?: string }): JournalEvent => {
  const { body_hash, payload, ...fields } = row;
  return { ...fields, payload: JSON.parse(payload) };
};

export class TriageStore {
  #db: DatabaseSync;
  constructor(db: DatabaseSync) { this.#db = db; }

  // Messages received since `since` that the triage has not looked at, oldest first.
  pending(since: string): JournalEvent[] {
    const rows = this.#db.prepare(`SELECT * FROM events e WHERE e.received_at >= ? AND e.kind IN (${MESSAGE_KINDS.map(() => '?').join(',')})
        AND e.author != 'system' AND json_extract(e.payload, '$.data.comment') IS NULL AND NOT EXISTS (SELECT 1 FROM triaged t WHERE t.event_id = e.id) ORDER BY e.received_at`)
      .all(since, ...MESSAGE_KINDS) as unknown as Row[];
    return rows.map(fromRow);
  }

  // Messages the triage has already looked at, received since `since`, oldest first (context for a batch).
  triaged(since: string): JournalEvent[] {
    const rows = this.#db.prepare(`SELECT * FROM events e WHERE e.received_at >= ? AND e.kind IN (${MESSAGE_KINDS.map(() => '?').join(',')})
        AND e.author != 'system' AND json_extract(e.payload, '$.data.comment') IS NULL AND EXISTS (SELECT 1 FROM triaged t WHERE t.event_id = e.id) ORDER BY e.received_at`)
      .all(since, ...MESSAGE_KINDS) as unknown as Row[];
    return rows.map(fromRow);
  }

  // Every message received since `since`, looked at or not, oldest first: a conversation's sessions (triage-ai-v19).
  messages(since: string): JournalEvent[] {
    const rows = this.#db.prepare(`SELECT * FROM events e WHERE e.received_at >= ? AND e.kind IN (${MESSAGE_KINDS.map(() => '?').join(',')})
        AND e.author != 'system' AND json_extract(e.payload, '$.data.comment') IS NULL ORDER BY e.received_at`)
      .all(since, ...MESSAGE_KINDS) as unknown as Row[];
    return rows.map(fromRow);
  }

  corrections(id: string): JournalEvent[] {
    return (this.#db.prepare(`SELECT * FROM events WHERE +kind = 'correction' AND json_extract(payload, '$.ref.id') = ? ORDER BY ts, received_at`)
      .all(id) as unknown as Row[]).map(fromRow);
  }

  // People and counterparties (contacts design §3), for the triage.
  contactEvents(): JournalEvent[] {
    return (this.#db.prepare(`SELECT * FROM events WHERE kind IN ('contact_change', 'counterparty_change') ORDER BY ts, received_at`).all() as unknown as Row[]).map(fromRow);
  }

  // The owner's own dictionaries — contexts, goals, filters, types of work lines: few, and needed whole on a new device.
  dictionaryEvents(): JournalEvent[] {
    return (this.#db.prepare(`SELECT * FROM events WHERE kind IN ('context_change', 'goal_change', 'filter_change', 'work_type_change', 'view_change') ORDER BY ts, received_at`).all() as unknown as Row[]).map(fromRow);
  }

  projectEvents(): JournalEvent[] {
    return (this.#db.prepare(`SELECT * FROM events WHERE kind = 'project_change' ORDER BY ts, received_at`).all() as unknown as Row[]).map(fromRow);
  }

  // The changes of the kinds of tasks (CONCEPT.md §2.17).
  kindEvents(): JournalEvent[] {
    return (this.#db.prepare(`SELECT * FROM events WHERE kind = 'task_kind_change' ORDER BY ts, received_at`).all() as unknown as Row[]).map(fromRow);
  }

  taskEvents(id?: string): JournalEvent[] {
    const where = id ? " AND json_extract(payload, '$.ref.id') = ?" : '';
    // One task's changes: by its reference (events_ref); `+kind` keeps the planner off the wider kind index.
    const statement = this.#db.prepare(`SELECT * FROM events WHERE ${id ? '+kind' : 'kind'} = 'task_change'${where} ORDER BY ts, received_at`);
    return ((id ? statement.all(id) : statement.all()) as unknown as Row[]).map(fromRow);
  }

  // The changes of every task that ever was a part of `parent` (2026-12-24), by task: by its own index (events_parent).
  partsOf(parent: string): JournalEvent[][] {
    const rows = this.#db.prepare("SELECT DISTINCT json_extract(payload, '$.ref.id') AS id FROM events WHERE +kind = 'task_change' AND json_extract(payload, '$.data.task.parent') = ?").all(parent) as { id: string }[];
    return rows.map(({ id }) => this.taskEvents(id));
  }

  // Tasks ever given to someone in the tasks app (CONCEPT.md §2.16), and the shared comments of one.
  sharedTaskIds(): string[] {
    return (this.#db.prepare(`SELECT DISTINCT json_extract(payload, '$.ref.id') AS id FROM events WHERE kind = 'task_change' AND json_extract(payload, '$.data.task.share_set') IS NOT NULL`).all() as { id: string }[]).map((row) => row.id);
  }
  // Tasks that ever had a reminder (src/push/reminders.ts).
  remindedTaskIds(): string[] {
    return (this.#db.prepare(`SELECT DISTINCT json_extract(payload, '$.ref.id') AS id FROM events WHERE kind = 'task_change' AND json_extract(payload, '$.data.task.reminders') IS NOT NULL`).all() as { id: string }[]).map((row) => row.id);
  }
  comments(taskId: string): JournalEvent[] {
    return (this.#db.prepare(`SELECT * FROM events WHERE json_extract(payload, '$.data.comment.task') = ? ORDER BY ts, received_at`).all(taskId) as unknown as Row[]).map(fromRow);
  }

  results(): JournalEvent[] {
    return (this.#db.prepare("SELECT * FROM events WHERE kind = 'triage_result' ORDER BY received_at").all() as unknown as Row[]).map(fromRow);
  }

  // Whether the triage has looked at this message (a directive tag added later runs its session again).
  wasTriaged(id: string): boolean {
    return Boolean(this.#db.prepare('SELECT 1 FROM triaged WHERE event_id = ?').get(id));
  }

  mark(ids: string[], tasks: number, at: string): void {
    const insert = this.#db.prepare('INSERT OR IGNORE INTO triaged (event_id, run_at, tasks) VALUES (?, ?, ?)');
    for (const id of ids) insert.run(id, at, tasks);
  }

  spent(month: string): number {
    const row = this.#db.prepare('SELECT cost_usd FROM ai_usage WHERE month = ?').get(month) as { cost_usd: number } | undefined;
    return row?.cost_usd ?? 0;
  }

  addUsage(month: string, input: number, output: number, cost: number): void {
    this.#db.prepare(`INSERT INTO ai_usage (month, input_tokens, output_tokens, cost_usd) VALUES (?, ?, ?, ?)
      ON CONFLICT(month) DO UPDATE SET input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens,
        cost_usd = cost_usd + excluded.cost_usd`).run(month, input, output, cost);
  }
}
