// The columns of a project's board (task views design §5, stage 3) and what a move between them writes. Columns are the
// project's sections (the same as the list by sections) or the fixed statuses; «Готово» is always last, with what was
// closed in 30 days. A section column changes only the section, a status column only the status; «В работе» is ⚡, so
// the task in work before goes back. A task given to someone keeps its rules: «В работе» and «Жду» are theirs. Pure.
import { projectSections } from './projects.js';
import { fieldColumns, fieldMove, keyOf } from './boardgroups.js';

export const STATUS_COLUMNS = [
  { id: 'todo', title: 'Сделать' },
  { id: 'doing', title: 'В работе' },
  { id: 'waiting', title: 'Жду' },
  { id: 'review', title: 'На проверке' },
];
// What a board without sections may start with.
export const STARTER_COLUMNS = ['Сделать', 'В работе', 'Проверить'];
export const DONE_DAYS = 30;
const DAY_MS = 86_400_000;

const FIELD_COLUMNS = new Set(['people', 'priority', 'due']);
const isClosed = (task) => ['done', 'cancelled'].includes(task.status);
const statusColumn = (task) => (['doing', 'waiting', 'review'].includes(task.status) ? task.status : 'todo');
// A task I gave to someone who has not refused or been taken back.
const givenAway = (task) => (task.share?.people ?? []).some((item) => !['revoked', 'declined'].includes(item.state));

// The columns: [{ id: 'col:section:<id>' | 'col:status:<id>' | 'col:done', title, kind, key, tasks }].
// `tasks` — the project's tasks; trashed and cancelled ones are not on the board.
// By a field (people, priority, due — board design 2026-12-15, stage 2) the columns come from boardgroups.js.
export function boardColumns(project, tasks, { columns = 'sections', now = new Date(), doneDays = DONE_DAYS, viewsOf } = {}) {
  if (FIELD_COLUMNS.has(columns)) return fieldColumns(columns, tasks, { now, doneDays, viewsOf });
  const live = tasks.filter((task) => !task.trashed && task.status !== 'cancelled');
  const open = live.filter((task) => !isClosed(task));
  const since = now.getTime() - doneDays * DAY_MS;
  const done = live.filter((task) => task.status === 'done' && Date.parse(task.doneAt ?? task.updatedAt ?? 0) >= since)
    .sort((a, b) => String(b.doneAt ?? '').localeCompare(String(a.doneAt ?? '')));
  const body = columns === 'stage' ? stageColumns(project, open) : columns === 'status'
    ? STATUS_COLUMNS.map(({ id, title }) => ({ id: `col:status:${id}`, title, kind: 'status', key: id, tasks: open.filter((task) => statusColumn(task) === id) }))
    : projectSections(project, open).map((section) => ({ id: `col:section:${section.id}`, title: section.title || 'Задачи', kind: 'section', key: section.id, tasks: section.tasks }));
  return [...body, { id: 'col:done', title: 'Готово', kind: 'done', key: 'done', tasks: done }];
}

// By the stages of the project's kind (kinds.js), or of the first kind with stages among its tasks; the rest stand in «Без этапов».
const boardKind = (project, tasks) => (project.kindNow?.stages?.length ? project.kindNow : tasks.map((task) => task.kindNow).find((kind) => kind?.stages?.length) ?? null);
function stageColumns(project, open) {
  const kind = boardKind(project, open);
  const own = (task) => kind && task.kindNow?.id === kind.id;
  const loose = open.filter((task) => !own(task));
  return [...(loose.length || !kind ? [{ id: 'col:stage:loose', title: 'Без этапов', kind: 'stage', key: 'loose', tasks: loose }] : []),
    ...(kind?.stages ?? []).map((stage) => ({ id: `col:stage:${stage.id}`, title: stage.title, kind: 'stage', key: stage.id, tasks: open.filter((task) => own(task) && task.stageNow?.id === stage.id) }))];
}

// The column a task stands in.
export function columnOf(task, project, columns = 'sections', now = new Date()) {
  if (isClosed(task)) return 'col:done';
  if (FIELD_COLUMNS.has(columns)) return `col:${columns}:${keyOf(task, columns, now)}`;
  if (columns === 'stage') return `col:stage:${task.kindNow?.stages?.length ? task.stageNow?.id ?? 'loose' : 'loose'}`;
  if (columns === 'status') return `col:status:${statusColumn(task)}`;
  const known = project.sections.some((section) => section.id === task.section);
  return `col:section:${known ? task.section : 'loose'}`;
}

// What moving `task` into column `id` does: { change } — a plain change; { done: true } — the same as «Готово» (with the
// report); { stage } — a stage of its kind; { start: true } — ⚡ (the one in work before pauses); { error } — not allowed; null — nothing to do.
export function columnMove(task, id, project, columns = 'sections', now = new Date()) {
  const from = columnOf(task, project, columns, now);
  if (from === id) return null;
  if (id === 'col:done') return { done: true };
  const reopen = isClosed(task) ? { status: 'todo' } : {};
  if (columns === 'stage') {
    const stage = task.kindNow?.stages?.find((item) => item.id === id.slice(10));
    if (!stage) return { error: 'Вид задачи меняется в её ⋯' };
    if (givenAway(task) && stage.base === 'doing') return { error: 'Это ставит исполнитель' };
    return { stage };
  }
  if (FIELD_COLUMNS.has(columns)) {
    const step = fieldMove(task, columns, id.slice(columns.length + 5), now);
    if (step?.change) return { change: { ...reopen, ...step.change } };
    return step ?? (isClosed(task) ? { change: reopen } : null);
  }
  if (id.startsWith('col:section:')) {
    const section = id.slice(12);
    return { change: { ...reopen, section: section === 'loose' ? null : section } };
  }
  const status = id.slice(11);
  if (givenAway(task) && ['doing', 'waiting'].includes(status)) return { error: 'Это ставит исполнитель' };
  if (status === 'doing') return isClosed(task) ? { change: { status: 'doing' } } : { start: true };
  if (status === 'review' && task.given) return { done: true }; // the executor's «Готово» is the check
  return { change: { status } };
}

// The sections after a column is added, renamed, moved or removed; a removed one's tasks fall to «Без раздела».
// `color` — { id, color } (a palette id of the notes; 'plain' or null takes it away); `place` — { id, before } puts a
// section before another one (null: last), the drag of a column head.
export function sectionsAfter(sections, { add = null, rename = null, move = null, remove = null, color = null, place = null }, newId = () => Math.random().toString(36).slice(2, 10)) {
  if (add) return [...sections, ...[].concat(add).map((title) => ({ id: newId(), title: String(title).trim().slice(0, 60) }))];
  if (rename) return sections.map((section) => (section.id === rename.id ? { ...section, title: String(rename.title).trim().slice(0, 60) || section.title } : section));
  if (color) {
    return sections.map((section) => {
      if (section.id !== color.id) return section;
      const { color: _old, ...rest } = section;
      return color.color && color.color !== 'plain' ? { ...rest, color: color.color } : rest;
    });
  }
  if (place) {
    const moving = sections.find((section) => section.id === place.id);
    if (!moving || place.id === place.before) return sections;
    const rest = sections.filter((section) => section.id !== place.id);
    const at = place.before ? rest.findIndex((section) => section.id === place.before) : -1;
    return at < 0 ? [...rest, moving] : [...rest.slice(0, at), moving, ...rest.slice(at)];
  }
  if (remove) return sections.filter((section) => section.id !== remove);
  if (move) {
    const at = sections.findIndex((section) => section.id === move.id);
    const to = at + move.step;
    if (at < 0 || to < 0 || to >= sections.length) return sections;
    const next = [...sections];
    [next[at], next[to]] = [next[to], next[at]];
    return next;
  }
  return sections;
}
