// Kinds of tasks and their stages (CONCEPT.md §2.17, owner 2026-12-24: «у задач должен быть свой бизнес-процесс, разделять по виду задачи
// или по проекту»). The process belongs to the kind; a project says which kind its tasks are by default. A stage stands on one of the common
// statuses (`base`), so every list, board, repeat and outside system works with any kind. Kinds are data: registry/kinds.json and
// `task_kind_change`. Pure: no DOM — tested in node.
import { isOpen } from './taskfold.js';
import { roleOf } from './works.js';

export const BASES = { todo: 'к работе', doing: 'в работе', waiting: 'жду', review: 'на проверке' };
export const NEEDS = { start: 'день и час', rows: 'строки отчёта' };
const order = (a, b) => a.ts.localeCompare(b.ts) || (a.received_at ?? '\uFFFF').localeCompare(b.received_at ?? '\uFFFF');

export function foldKinds(events, defaults = []) {
  const kinds = new Map(defaults.map((item) => [item.id, { ...item, stages: item.stages ?? [], own: false }]));
  for (const event of events.filter((item) => item.kind === 'task_kind_change').sort(order)) {
    const id = event.payload?.ref?.id;
    const change = event.payload?.data?.task_kind ?? {};
    if (!kinds.has(id)) {
      if (change.op !== 'create') continue;
      kinds.set(id, { id, title: change.title, stages: [], status: 'active', pos: 1000 + kinds.size, own: true });
    }
    const kind = kinds.get(id);
    for (const key of ['title', 'stages', 'status', 'pos']) if (change[key] !== undefined) kind[key] = change[key];
  }
  return [...kinds.values()].sort((a, b) => a.pos - b.pos || a.title.localeCompare(b.title, 'ru'));
}
export const activeKinds = (kinds) => kinds.filter((kind) => kind.status !== 'archived');

// The kind of a task: its own, else its project's (a subtask is a plain matter unless it says otherwise), else none.
export function kindOf(task, kinds, projects = []) {
  const id = task.kind_id ?? (task.parent || task.given ? null : projects.find((project) => project.id === task.project)?.task_kind) ?? null;
  return (id && kinds.find((kind) => kind.id === id)) || null;
}
// The stage it is on: the one written, while its kind has it, else the first; null — the kind has no stages.
export const stageOf = (task, kind) => (kind?.stages.length ? kind.stages.find((stage) => stage.id === task.stage) ?? kind.stages[0] : null);
export const stageAfter = (task, kind) => { const now = stageOf(task, kind); return now ? kind.stages[kind.stages.indexOf(now) + 1] ?? null : null; };

// Marks tasks with `kind` and `stageNow`, in place, for the rows, the boards and the page.
export function markKinds(tasks, kinds, projects) {
  const byProject = new Map(projects.map((project) => [project.id, project]));
  for (const project of projects) project.kindNow = kinds.find((kind) => kind.id === project.task_kind) ?? null;
  for (const task of tasks) {
    task.kindNow = kindOf(task, kinds, task.project && byProject.has(task.project) ? [byProject.get(task.project)] : []);
    task.stageNow = isOpen(task) ? stageOf(task, task.kindNow) : null;
  }
  return tasks;
}

// What a stage makes no sense without and the task does not have: 'start' — a day with an hour, 'rows' — something billed or done; null — nothing.
export function missingFor(task, stage, { works = task.works ?? [], types = [] } = {}) {
  if (stage?.need === 'start') return task.start?.date && task.start.time ? null : 'start';
  if (stage?.need === 'rows') return works.some((line) => roleOf(line, types) !== 'payment') ? null : 'rows';
  return null;
}

// The task's change on entering a stage: the stage, its status, the subtasks it brings (not those there already) and its reminder. A stage
// passed twice adds nothing twice.
export function stageChange(task, stage, { newId = () => crypto.randomUUID() } = {}) {
  const change = { stage: stage.id };
  if (task.status !== stage.base) change.status = stage.base;
  if (task.status === 'waiting' && stage.base !== 'waiting' && task.waitingFor) change.waiting_for = null;
  const have = new Set([...(task.items ?? []).map((item) => item.text), ...(task.kids ?? []).map((kid) => kid.title)].map((text) => text.trim().toLowerCase()));
  const steps = (stage.steps ?? []).filter((text) => !have.has(text.trim().toLowerCase()));
  if (steps.length) change.items_add = steps.map((text) => ({ id: newId(), text }));
  const reminders = task.reminders ?? [];
  if (stage.remind_min !== undefined && stage.remind_min !== null && reminders.length < 5 && !reminders.some((item) => (item.of ?? 'start') === 'start' && item.before_min === stage.remind_min)) {
    change.reminders = [...reminders, { id: newId().slice(0, 8), before_min: stage.remind_min, of: 'start' }];
  }
  return change;
}
// Another kind: its first stage; the plain one takes the stage away. `kind` null — as the project says.
export const kindChange = (task, kind) => ({ kind_id: kind?.id ?? null, stage: null });

const sorted = (stage) => JSON.stringify(Object.entries(stage).sort(([a], [b]) => a.localeCompare(b)));
const sameStages = (a, b) => a.length === b.length && a.every((stage, index) => sorted(stage) === sorted(b[index]));
const oneLine = (text, max) => String(text ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
export function stageId(taken) { for (let n = 1; ; n += 1) if (!taken.includes(`s${n}`)) return `s${n}`; }
// A kind from its window: { change } — the event data (null — nothing to save) or { error }. Stages without a name are dropped.
export function kindDraftChange(kind, draft) {
  const title = oneLine(draft.title, 40);
  if (!title) return { error: 'Назовите вид' };
  const stages = draft.stages.map((stage) => ({ id: stage.id, title: oneLine(stage.title, 40), base: stage.base, ...(oneLine(stage.next, 40) ? { next: oneLine(stage.next, 40) } : {}), ...(stage.need ? { need: stage.need } : {}),
    ...(stage.remind_min !== undefined && stage.remind_min !== null && stage.remind_min !== '' ? { remind_min: Number(stage.remind_min) } : {}), ...((stage.steps ?? []).some((text) => text.trim()) ? { steps: stage.steps.map((text) => oneLine(text, 200)).filter(Boolean).slice(0, 20) } : {}) })).filter((stage) => stage.title);
  if (new Set(stages.map((stage) => stage.title.toLowerCase())).size !== stages.length) return { error: 'Этапы называются одинаково' };
  if (!kind) return { change: { op: 'create', title, stages, status: 'active' } };
  const change = { ...(title !== kind.title ? { title } : {}), ...(sameStages(stages, kind.stages) ? {} : { stages }) };
  return { change: Object.keys(change).length ? { op: 'update', ...change } : null };
}
