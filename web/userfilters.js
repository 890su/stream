// The owner's own filters (CONCEPT.md §2.12, stage 4, 2026-12-02, after Doit.im's «Custom Filter»): `filter_change` events
// in the journal — a title, a base view (when / whose / box / where of viewstate.js) the conditions narrow, conditions in the
// language of filters.js (`all` / `any`, plus the fields of filterfields.js), a grouping and an order. The fold, the
// description of the editor's fields, a saved view of the old kind turned into a filter, and the words of a condition.
// Pure: no DOM, no storage — tested in node.
import { RANGES } from './filterfields.js';
import { BOXES, PARKED } from './boxes.js';
import { STATUSES, PRIORITIES } from './taskfold.js';
import { SORTS } from './grouping.js';
import { KINDS } from './projects.js';

const order = (a, b) => a.ts.localeCompare(b.ts) || (a.received_at ?? '￿').localeCompare(b.received_at ?? '￿');

export const DEFAULT_BASE = { when: 'all', whose: 'all', box: null, where: {} };

// The filters: by position, then by title; archived ones stay in the fold (the panel hides them). A change to an
// unknown filter that is not a creation is ignored.
export function foldFilters(events) {
  const filters = new Map();
  for (const event of events.filter((item) => item.kind === 'filter_change').sort(order)) {
    const id = event.payload?.ref?.id;
    const change = event.payload?.data?.filter ?? {};
    let filter = filters.get(id);
    if (!filter) {
      if (change.op !== 'create') continue;
      filter = { id, title: change.title, base: { ...DEFAULT_BASE }, all: [], any: [], group: null, order: null, status: 'active', pos: 1000 + filters.size, createdAt: event.ts };
      filters.set(id, filter);
    }
    for (const key of ['title', 'base', 'all', 'any', 'group', 'order', 'pos', 'status']) if (change[key] !== undefined) filter[key] = change[key];
  }
  return [...filters.values()].sort((a, b) => a.pos - b.pos || a.title.localeCompare(b.title, 'ru'));
}

export const filterList = (filters) => filters.filter((filter) => filter.status === 'active');

// The view that opens a filter in the list (viewstate.js applyView follows `filter`).
export const filterView = (filter) => ({ when: 'all', whose: 'all', where: {}, box: null, filter: filter.id });

// A stable UUID from a text, so that moving a device's saved view into the journal twice writes the same id (rule 8).
export function uuidFrom(text) {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b1, 0x85ebca6b];
  const parts = seeds.map((seed) => {
    let hash = seed >>> 0;
    for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
    return hash.toString(16).padStart(8, '0');
  });
  const hex = parts.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// A saved view of the device ({ id, title, view }) as the data of a new filter: its view is the base, no conditions.
export function filterOfSavedView(saved) {
  const view = saved.view ?? {};
  const where = Object.fromEntries(Object.entries(view.where ?? {}).filter(([, value]) => value));
  return { id: uuidFrom(`saved:${saved.id}`), data: { op: 'create', title: String(saved.title ?? 'Мой вид').trim().slice(0, 60) || 'Мой вид', status: 'active',
    base: { when: view.when ?? 'all', whose: view.whose ?? 'all', box: view.box ?? null, where } } };
}

// The ops of the editor, in words.
export const OPS = { in: 'один из', not_in: 'кроме', includes: 'есть', excludes: 'нет', empty: 'не задан', not_empty: 'задан', within: 'в промежутке', not_within: 'вне промежутка', contains: 'содержит', not_contains: 'не содержит' };
export const NO_VALUE = new Set(['empty', 'not_empty']);

// The fields of the editor: id, title, the kind of the value (`enum` — several of a short list, `pick` — one of a long
// one, `range` — a named range, `text`) and its ops. `optionsOf(def, env)` gives the choices as [{ id, title }].
export const FIELD_DEFS = [
  { id: 'status', title: 'Статус', kind: 'enum', ops: ['in', 'not_in'] },
  { id: 'box', title: 'Ящик', kind: 'enum', ops: ['in', 'not_in'] },
  { id: 'priority', title: 'Приоритет', kind: 'enum', ops: ['in', 'not_in'] },
  { id: 'due_day', title: 'Срок', kind: 'range', ops: ['within', 'not_within', 'empty', 'not_empty'] },
  { id: 'start_day', title: 'Начало', kind: 'range', ops: ['within', 'not_within', 'empty', 'not_empty'] },
  { id: 'done_day', title: 'Закрыта', kind: 'range', ops: ['within', 'not_within'] },
  { id: 'created_day', title: 'Создана', kind: 'range', ops: ['within', 'not_within'] },
  { id: 'project', title: 'Проект', kind: 'pick', ops: ['in', 'not_in', 'empty', 'not_empty'] }, // with the projects inside it
  { id: 'project_kind', title: 'Вид проекта', kind: 'enum', ops: ['in', 'not_in'] },
  { id: 'context', title: 'Контекст', kind: 'pick', ops: ['in', 'not_in', 'empty', 'not_empty'] },
  { id: 'goal', title: 'Цель', kind: 'pick', ops: ['in', 'not_in', 'empty', 'not_empty'] },
  { id: 'counterparty', title: 'Контрагент', kind: 'pick', ops: ['in', 'not_in', 'empty', 'not_empty'] },
  { id: 'tag', title: 'Метка', kind: 'pick', ops: ['includes', 'excludes', 'empty', 'not_empty'] },
  { id: 'party', title: 'Человек в задаче', kind: 'pick', ops: ['includes', 'excludes'] },
  { id: 'text', title: 'Текст', kind: 'text', ops: ['contains', 'not_contains'] },
];
export const fieldDef = (id) => FIELD_DEFS.find((def) => def.id === id) ?? null;

const STATUS_CHOICES = ['inbox', 'todo', 'doing', 'waiting', 'review', 'deferred', 'done', 'cancelled'];

// env: { projects, contexts, goals, counterparties, people, tags } as the feed has them.
export function optionsOf(def, env = {}) {
  const titled = (list, key = 'title') => (list ?? []).map((item) => ({ id: item.id, title: item[key] }));
  switch (def.id) {
    case 'status': return STATUS_CHOICES.map((id) => ({ id, title: STATUSES[id] ?? id }));
    case 'box': return [...BOXES, PARKED].map((box) => ({ id: box.id, title: box.title }));
    case 'priority': return PRIORITIES.map((title, id) => ({ id, title }));
    case 'project': return titled((env.projects ?? []).filter((item) => ['active', 'paused'].includes(item.status)));
    case 'project_kind': return Object.entries(KINDS).map(([id, title]) => ({ id, title }));
    case 'context': return titled(env.contexts);
    case 'goal': return titled(env.goals);
    case 'counterparty': return titled((env.counterparties ?? []).filter((item) => item.status !== 'archived'));
    case 'tag': return (env.tags ?? []).map((tag) => ({ id: tag, title: `&${tag}` }));
    case 'party': return (env.people ?? []).filter((item) => item.status !== 'deleted' && item.points?.length).map((item) => ({ id: item.points[0], title: item.name }));
    case 'due_day': case 'start_day': case 'done_day': case 'created_day': return RANGES.map(([id, title]) => ({ id, title }));
    default: return [];
  }
}

// A new condition for a field: its first op and no value.
export const blankCondition = (fieldId) => { const def = fieldDef(fieldId) ?? FIELD_DEFS[0]; return { field: def.id, op: def.ops[0], ...(NO_VALUE.has(def.ops[0]) ? {} : { value: def.kind === 'enum' ? [] : def.kind === 'text' ? '' : null }) }; };

// Whether a condition is finished enough to count: an op that needs a value has one.
export function isComplete(condition) {
  if (condition.all || condition.any) return true;
  if (NO_VALUE.has(condition.op)) return true;
  const value = condition.value;
  return Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== '';
}

// The filter made of the editor's draft: only the finished conditions, nothing else.
export const cleanConditions = (list) => (list ?? []).filter(isComplete);

// «Срок · в промежутке · эта неделя».
export function describeCondition(condition, env = {}) {
  const def = fieldDef(condition.field);
  if (!def) return 'условие';
  const options = new Map(optionsOf(def, env).map((item) => [String(item.id), item.title]));
  const words = (value) => (Array.isArray(value) ? value : [value]).map((item) => options.get(String(item)) ?? String(item)).join(', ');
  return [def.title, OPS[condition.op] ?? condition.op, NO_VALUE.has(condition.op) ? '' : words(condition.value)].filter(Boolean).join(' · ');
}

export { SORTS };
