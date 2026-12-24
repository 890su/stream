// A board's columns and lanes by a field (board design 2026-12-15, stage 2, after Planfix and Linear): by who does it,
// by priority, by due, by counterparty; what dropping a card into such a column or lane writes. The project's sections
// and statuses stay in boardcols.js. Pure (tested in node).
import { partyName } from './parties.js';
import { dueDay, isOpen } from './taskfold.js';
import { localDay } from './boxes.js';

export const COLUMN_BYS = { sections: 'Разделы проекта', status: 'Статусы', stage: 'Этапы', people: 'Исполнители', priority: 'Приоритет', due: 'Срок' };
export const LANE_BYS = { none: 'Без дорожек', people: 'Исполнители', party: 'Контрагенты', priority: 'Приоритет' };
// The marks a card may show (boardcard.js), all by default.
export const CARD_FIELDS = { tags: 'Метки', due: 'Срок', state: 'Состояние', items: 'Пункты', comments: 'Комментарии', party: 'С кем', doer: 'Исполнитель' };
export const DONE_DAYS_CHOICES = [7, 30];

const PRIORITIES = [[3, 'Высокий'], [2, 'Средний'], [1, 'Низкий'], [0, 'Без приоритета']];
const DAY_MS = 86_400_000;
const plusDays = (now, days) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
// The last day of this week (Sunday) and the Monday after it.
const weekEnd = (now) => plusDays(now, (7 - now.getDay()) % 7);
const nextMonday = (now) => plusDays(now, ((7 - now.getDay()) % 7) + 1);

const doerOf = (task) => task.roles?.executors?.[0] ?? task.roles?.responsible ?? 'me';
// A task given to someone in the app, or given to me: who does it is changed in its card, not by a drop.
const shared = (task) => Boolean(task.given) || (task.share?.people ?? []).some((item) => !['revoked', 'declined'].includes(item.state));

// The key of a task by a field: the column or lane it stands in.
export function keyOf(task, by, now = new Date()) {
  if (by === 'people') return doerOf(task);
  if (by === 'priority') return String(Math.max(0, Math.min(3, Number(task.priority) || 0)));
  if (by === 'party') return task.counterparty ?? '';
  if (by === 'due') {
    const day = dueDay(task);
    if (!day) return 'none';
    const today = localDay(now);
    if (day < today) return 'overdue';
    if (day === today) return 'today';
    if (day === plusDays(now, 1)) return 'tomorrow';
    if (day <= weekEnd(now)) return 'week';
    return 'later';
  }
  return '';
}

// The groups of `tasks` by a field, in their natural order: [{ key, title }]. Fixed ones (priority, due) are all shown,
// empty ones too; people — «Я» first, then by count; counterparties by count, «Без контрагента» last.
export function groupsBy(by, tasks, { viewsOf = () => [], titleOf = {} } = {}) {
  if (by === 'priority') return PRIORITIES.map(([level, title]) => ({ key: String(level), title }));
  if (by === 'due') {
    return [['overdue', 'Просрочено'], ['today', 'Сегодня'], ['tomorrow', 'Завтра'], ['week', 'На этой неделе'], ['later', 'Позже'], ['none', 'Без срока']]
      .map(([key, title]) => ({ key, title }));
  }
  const counts = new Map();
  for (const task of tasks) { const key = keyOf(task, by); counts.set(key, (counts.get(key) ?? 0) + 1); }
  if (by === 'people') {
    counts.set('me', counts.get('me') ?? 0);
    return [...counts.entries()].sort(([a, x], [b, y]) => Number(b === 'me') - Number(a === 'me') || y - x || a.localeCompare(b))
      .map(([key]) => {
        const sample = tasks.find((task) => keyOf(task, by) === key);
        return { key, title: key === 'me' ? 'Я' : partyName(key, sample ? viewsOf(sample) : []) };
      });
  }
  if (by === 'party') {
    return [...counts.entries()].sort(([a, x], [b, y]) => Number(!a) - Number(!b) || y - x || a.localeCompare(b))
      .map(([key]) => ({ key, title: key ? titleOf[key] ?? tasks.find((task) => task.counterparty === key)?.counterpartyTitle ?? key : 'Без контрагента' }));
  }
  return [];
}

// What dropping `task` into group `key` of `by` writes: { change } | { error } | null (it is there already).
export function fieldMove(task, by, key, now = new Date()) {
  if (keyOf(task, by, now) === key) return null;
  if (by === 'people') {
    if (shared(task)) return { error: 'Поручение меняется в карточке задачи' };
    return { change: { roles: { executors: [key] } } };
  }
  if (by === 'priority') return { change: { priority: Number(key) } };
  if (by === 'party') return { change: { counterparty: key || null } };
  if (by === 'due') {
    const due = { overdue: null, today: localDay(now), tomorrow: plusDays(now, 1), week: weekEnd(now), later: nextMonday(now), none: null }[key];
    if (key === 'overdue') return { error: 'В «Просрочено» не переносят — выберите день' };
    if (key === 'week' && due <= plusDays(now, 1)) return { error: 'Неделя кончается — выберите «Сегодня» или «Завтра»' };
    return { change: { due: key === 'none' ? null : due } };
  }
  return null;
}

// The columns of a board by a field, then «Готово» (closed within `doneDays`): like boardColumns of boardcols.js.
export function fieldColumns(by, tasks, { now = new Date(), doneDays = 30, viewsOf } = {}) {
  const live = tasks.filter((task) => !task.trashed && task.status !== 'cancelled');
  const open = live.filter(isOpen);
  const since = now.getTime() - doneDays * DAY_MS;
  const done = live.filter((task) => task.status === 'done' && Date.parse(task.doneAt ?? task.updatedAt ?? 0) >= since)
    .sort((a, b) => String(b.doneAt ?? '').localeCompare(String(a.doneAt ?? '')));
  const body = groupsBy(by, open, { viewsOf }).map(({ key, title }) => ({ id: `col:${by}:${key}`, title, kind: by, key, tasks: open.filter((task) => keyOf(task, by, now) === key) }));
  return [...body, { id: 'col:done', title: 'Готово', kind: 'done', key: 'done', tasks: done }];
}

// The lanes of a board: [{ key, title }] for the tasks shown; none — one lane without a title.
export function lanesOf(by, tasks, { viewsOf } = {}) {
  if (!by || by === 'none') return [{ key: '', title: '' }];
  const keys = new Set(tasks.map((task) => keyOf(task, by)));
  return groupsBy(by, tasks, { viewsOf }).filter((lane) => keys.has(lane.key));
}

// A cell of a lane: the drop group `col…|lane:<key>` and back.
export const cellId = (columnId, laneKey, lanes) => (lanes && lanes !== 'none' ? `${columnId}|lane:${laneKey}` : columnId);
export function splitCell(id) {
  const at = String(id).indexOf('|lane:');
  return at < 0 ? { column: id, lane: null } : { column: id.slice(0, at), lane: id.slice(at + 6) };
}
