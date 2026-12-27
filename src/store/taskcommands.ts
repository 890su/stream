// Keeps durable task-command requests and their final receipts so retries and restarts cannot repeat a mutation.
import type { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../server/errors.ts';
import { canonical, type Command, type Receipt } from '../taskactions/contracts.ts';

export interface CommandRecord { actor: string; actor_name: string; id: string; task: string; request: Command; identity: number | null; result: Receipt | null; failure: { status: number; error: string } | null }
interface Row { actor: string; actor_name: string; id: string; task: string; request: string; identity: number | null; result: string | null; failure: string | null }
const decode = (row: Row): CommandRecord => ({ ...row, request: JSON.parse(row.request), result: row.result ? JSON.parse(row.result) : null, failure: row.failure ? JSON.parse(row.failure) : null });

export class TaskCommandStore {
  #db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.#db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS task_commands (
      actor TEXT NOT NULL, actor_name TEXT NOT NULL, id TEXT NOT NULL, task TEXT NOT NULL, request TEXT NOT NULL, identity INTEGER,
      result TEXT, failure TEXT, PRIMARY KEY(actor,id));`);
  }
  get(actor: string, id: string): CommandRecord | null {
    const row = this.#db.prepare('SELECT * FROM task_commands WHERE actor=? AND id=?').get(actor, id) as unknown as Row | undefined;
    return row ? decode(row) : null;
  }
  begin(actor: string, task: string, command: Command, identity: number | null, name: string): CommandRecord {
    const before = this.get(actor, command.id);
    if (before) {
      if (before.task !== task || canonical(before.request) !== canonical(command) || before.identity !== identity) throw new HttpError(409, 'Ключ команды уже использован для другого действия');
      return before;
    }
    this.#db.prepare('INSERT INTO task_commands(actor,actor_name,id,task,request,identity) VALUES(?,?,?,?,?,?)').run(actor, name, command.id, task, canonical(command), identity);
    return this.get(actor, command.id)!;
  }
  finish(actor: string, id: string, result: Receipt): void {
    this.#db.prepare('UPDATE task_commands SET result=? WHERE actor=? AND id=? AND result IS NULL AND failure IS NULL').run(JSON.stringify(result), actor, id);
  }
  fail(actor: string, id: string, status: number, error: string): void {
    this.#db.prepare('UPDATE task_commands SET failure=? WHERE actor=? AND id=? AND result IS NULL AND failure IS NULL').run(JSON.stringify({ status, error }), actor, id);
  }
  pending(): CommandRecord[] { return (this.#db.prepare('SELECT * FROM task_commands WHERE result IS NULL AND failure IS NULL').all() as unknown as Row[]).map(decode); }
}
