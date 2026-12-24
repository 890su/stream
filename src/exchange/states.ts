// One table between the states of another system and ours (CONCEPT.md §2.15, owner 2026-12-24: «неудобно для синхронизации с внешними
// модулями»): the registry of a connector says for each of its states which common status it is, whether it is an end, which stage of which
// kind it moves a task to and what the report says. A new system is a new table, not new code. Pure.
export interface ExternalState { status: 'todo' | 'doing' | 'waiting' | 'review' | 'done' | 'cancelled'; stage?: Record<string, string>; result?: string }
export type StateTable = Record<string, ExternalState>;

// A state the table does not name yet is work not finished: nothing is closed by a word nobody explained.
export const stateOf = (table: StateTable, state: string): ExternalState => table[state] ?? { status: 'todo' };
export const isClosed = (table: StateTable, state: string): boolean => ['done', 'cancelled'].includes(stateOf(table, state).status);

export interface StagedKind { key?: string; stages: { id: string; base: string }[] }
// The stage a task goes to when the state there becomes `state`: forward only — a stage the owner has passed here is not taken back. Null — the
// kind has no stages, the table names none for it, or the task is there or further.
export function stageTo(table: StateTable, state: string, kind: StagedKind | null, current: string | null | undefined): { id: string; base: string } | null {
  const id = kind?.key ? stateOf(table, state).stage?.[kind.key] : undefined;
  const at = id ? kind!.stages.findIndex((stage) => stage.id === id) : -1;
  if (at < 0) return null;
  return at > Math.max(0, kind!.stages.findIndex((stage) => stage.id === current)) || !current ? kind!.stages[at]! : null;
}
