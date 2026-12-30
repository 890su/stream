// Tasks as the fold of task_change events (CONCEPT.md §2.8); the server folds the same way (src/tasks/fold.ts).
// Pure: no DOM, no storage — tested in node.
import { defaultController, partyOf, ROLE_KEYS, LIST_ROLES } from './parties.js';

const OPEN = new Set(['inbox', 'todo', 'doing', 'waiting', 'review', 'deferred']);
export const isOpen = (task) => OPEN.has(task.status);

export const ASSIGNEES = { me: 'Я', ai: 'ИИ', system: 'Система', person: 'Человек' };
export const STATUSES = { inbox: 'разобрать', todo: 'сделать', doing: 'в работе', waiting: 'ждёт', review: 'на проверке', deferred: 'отложено', done: 'готово', cancelled: 'отменено' };
// A closed task's state in words: «не получилось» when its outcome was a failure (chat «Готово», 2026-12-30).
export const statusWord = (task) => (task.status === 'done' && task.outcome === 'failure' ? 'не получилось' : STATUSES[task.status] ?? task.status);

const order = (a, b) => a.ts.localeCompare(b.ts) || (a.received_at ?? '￿').localeCompare(b.received_at ?? '￿');

const emptyRoles = () => ({ author: null, responsible: null, executors: [], controller: null, watchers: [], counterparty: null, members: [] });

// A task whose changes never carried roles: who does it comes from the old `assignee` / `person` fields. I am
// responsible; work handed to someone else (a person, AI, the system) is under my control («На контроле»).
function legacyRoles(task) {
  const executors = task.assignee === 'person' ? (task.person ? [`name:${task.person}`] : []) : [task.assignee];
  const roles = { ...emptyRoles(), author: partyOf(task.createdBy), responsible: 'me', executors };
  return { ...roles, members: [], controller: defaultController(roles) };
}

// The old display field, derived: the kind of the first executor.
// Legacy topic keys (topics were dropped 2026-11-24): a change of only these does not confirm an AI task.
const onlyLegacyKeys = (change) => Object.keys(change).every((key) => ['op', 'id', 'kind', 'offer', 'proposal', 'draft'].includes(key));
const kindOf = (party) => (party === 'me' || party === 'ai' || party === 'system' ? party : 'person');

// I am in any role of the task.
export const involvesMe = (task) => ROLE_KEYS.some((key) => [task.roles[key]].flat().includes('me'));

// Checklist changes, in place (CONCEPT.md §2.8): add (once per id), set (done, text), remove.
export function foldItems(items, change) {
  for (const item of change.items_add ?? []) if (!items.some((known) => known.id === item.id)) items.push({ id: item.id, text: item.text, done: false });
  for (const update of change.items_set ?? []) {
    const item = items.find((known) => known.id === update.id);
    if (item && update.done !== undefined) item.done = update.done;
    if (item && update.text !== undefined) item.text = update.text;
  }
  if (change.items_remove) items.splice(0, items.length, ...items.filter((item) => !change.items_remove.includes(item.id)));
  // The manual order (owner, 2026-12-06, Doit.im «Manual Sort» of subtasks): the named ones first in that order, the rest
  // after them as they were; unknown ids are ignored.
  if (Array.isArray(change.items_order)) {
    const rank = new Map(change.items_order.map((id, index) => [id, index]));
    const named = items.filter((item) => rank.has(item.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id));
    items.splice(0, items.length, ...named, ...items.filter((item) => !rank.has(item.id)));
  }
}

// Work lines (CONCEPT.md §2.14): a known id is replaced whole in its place, a new one added; removed by id. In place.
export function foldWorks(task, change) {
  if (!change.works_set && !change.works_remove) return;
  const set = new Map((change.works_set ?? []).map((line) => [line.id, line]));
  const kept = (task.works ?? []).filter((line) => !change.works_remove?.includes(line.id));
  const known = new Set(kept.map((line) => line.id));
  task.works = [...kept.map((line) => set.get(line.id) ?? line), ...[...set.values()].filter((line) => !known.has(line.id))];
}

// Who the task is given to in the tasks app (CONCEPT.md §2.16): { mode, client, people: [{ user, state, reason, at, since }] }; `since` — when
// it was offered. In place.
export function foldShare(task, change, ts) {
  if (change.share) task.share = { people: [], client: null, ...task.share, mode: change.share.mode, ...(change.share.client !== undefined ? { client: change.share.client } : {}) };
  for (const { user, state, reason } of change.share_set ?? []) {
    task.share ??= { mode: 'one', client: null, people: [] };
    const known = task.share.people.find((item) => item.user === user);
    const next = { user, state, reason: reason ?? '', at: ts, since: state === 'offered' || !known ? ts : known.since };
    task.share.people = known ? task.share.people.map((item) => (item === known ? next : item)) : [...task.share.people, next];
  }
}
export const sharedWith = (task) => (task?.share?.people ?? []).filter((item) => item.state === 'offered' || item.state === 'accepted');

// The task's own tags (CONCEPT.md §2.12): add (once each, at most five), remove. In place.
export function foldTags(task, change) {
  if (!change.tags_add?.length && !change.tags_remove?.length) return;
  const tags = (task.tags ?? []).filter((tag) => !(change.tags_remove ?? []).includes(tag));
  for (const tag of change.tags_add ?? []) if (!tags.includes(tag) && tags.length < 5) tags.push(tag);
  task.tags = tags;
}

// Priority as Doit shows it: none, low, medium, high.
export const PRIORITIES = ['Без приоритета', 'Низкий', 'Средний', 'Высокий'];
// What a level means in the matrix of «Следующие» (task views §3): shown beside it where the level is chosen.
export const PRIORITY_MEANINGS = ['', 'срочно, не важно', 'важно, не срочно', 'срочно и важно'];

// Checklist progress for rows and plaques: «2/5», or '' without items.
// Its lines and its subtasks (family.js `kids`) together.
export function itemsProgress(task) {
  const items = task.items ?? [];
  const kids = task.kids ?? [];
  const all = items.length + kids.length;
  return all ? `${items.filter((item) => item.done).length + kids.filter((kid) => !isOpen(kid)).length}/${all}` : '';
}

// `filedTemplates` — names of templates marked `filed` in the config: such tasks are filed away, not worked on.
// `given` — tasks other people gave me, as the server shows them (given.js): my own changes — a day, a context — lie over them.
// When to take a given task on is the task's (design 2026-12-25-tasks-app-manager): the keeper's view says it; a plan of mine lies over it only
// while it waits to be sent (`pending` — ids of queued events), an older one from when it was mine alone only while the task's own value was
// never set (its history has no change of it): a plan made before the rule is not lost (review 2026-12-25).
const touched = (task, key) => (task.history ?? []).some((item) => item.change?.[key] !== undefined);
const KEEPERS_WHEN = new Set(['start', 'someday', 'someday_year', 'priority']);
export function foldTasks(events, { filedTemplates = [], given = [], pending = new Set() } = {}) {
  const tasks = new Map(given.map((task) => [task.id, structuredClone(task)]));
  const givenIds = new Set(tasks.keys());
  const hasRoles = new Set(tasks.keys());
  const filedGiven = new Set();
  for (const event of events.filter((item) => item.kind === 'task_change').sort(order)) {
    const id = event.payload?.ref?.id;
    const change = event.payload?.data?.task ?? {};
    let task = tasks.get(id);
    if (!task) {
      if (change.op !== 'create') continue;
      task = { id, title: change.title, status: 'todo', assignee: 'me', roles: emptyRoles(), filed: false, messages: [], items: [], ownerTitled: false, history: [], createdBy: event.author, createdAt: event.ts, updatedAt: event.ts };
      tasks.set(id, task);
    }
    for (const key of ['title', 'status', 'assignee', 'person', 'template', 'due', 'confidence', 'processor', 'note', 'proposed', 'report', 'plan', 'promise', 'project', 'section', 'parent', 'after', 'kind_id', 'stage', 'project_options', 'counterparty', 'counterparty_options', 'counterparty_hint', 'muted', 'repeat', 'repeat_of', 'reminders', 'draft', 'start', 'someday', 'order', 'estimate_min', 'priority', 'context', 'goal', 'trashed', 'execution', 'remote', 'someday_year', 'outcome']) {
      if (change[key] === undefined || (KEEPERS_WHEN.has(key) && givenIds.has(id) && !pending.has(event.id) && (task[key] != null || touched(task, key)))) continue;
      task[key] = change[key];
    }
    if (change.waiting_for !== undefined) task.waitingFor = change.waiting_for;
    if (change.remind_at !== undefined) task.remindAt = change.remind_at;
    if (change.resume_note !== undefined) task.resumeNote = change.resume_note;
    if (change.filed !== undefined) { task.filed = change.filed; filedGiven.add(id); }
    if (change.roles) {
      // The first roles change of an old task merges into its old roles, not into empty ones.
      if (!hasRoles.has(id) && change.op !== 'create') task.roles = legacyRoles(task);
      hasRoles.add(id);
      for (const key of ROLE_KEYS) {
        if (change.roles[key] !== undefined) task.roles[key] = change.roles[key] ?? (LIST_ROLES.has(key) ? [] : null);
      }
    }
    // When the task was finished (details, history).
    if (change.status !== undefined) task.doneAt = OPEN.has(change.status) ? undefined : event.ts;
    for (const message of change.add ?? []) if (!task.messages.includes(message)) task.messages.push(message);
    if (change.remove) task.messages = task.messages.filter((message) => !change.remove.includes(message));
    if (change.keep || change.remove) task.keep = [...new Set([...(task.keep ?? []), ...(change.keep ?? [])])].filter((id) => !change.remove?.includes(id)); // linked notes a repeat takes along
    foldTags(task, change);
    foldItems(task.items, change);
    if (change.items_order) task.itemsOrder = change.items_order; // lines and subtasks in one order (family.js stepsOf)
    foldWorks(task, change);
    foldShare(task, change, event.ts);
    if (change.op === 'update' && change.title !== undefined && event.author === 'me' && !change.proposal) task.ownerTitled = true; // an accepted AI rename stays the AI's
    // Unconfirmed (design 2026-11-21): set by the AI's create; any owner change except legacy kind/offer/proposal confirms.
    if (change.unconfirmed !== undefined) task.unconfirmed = change.unconfirmed;
    else if (event.author === 'me' && task.unconfirmed && !onlyLegacyKeys(change)) task.unconfirmed = false;
    task.history.push({ ts: event.ts, author: event.author, change });
    task.updatedAt = event.ts;
  }
  for (const task of tasks.values()) {
    if (!hasRoles.has(task.id)) task.roles = legacyRoles(task);
    else if (!task.roles.author) task.roles.author = partyOf(task.createdBy);
    if (task.roles.executors.length) task.assignee = kindOf(task.roles.executors[0]);
    if (!filedGiven.has(task.id)) task.filed = !!task.template && filedTemplates.includes(task.template);
  }
  return [...tasks.values()];
}

const dayOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// The local day of a task's due: a due with a time is a moment, and near midnight its day in UTC is another one. null — no due.
export function dueDay(task) {
  const text = task.due ? String(task.due) : '';
  if (!text.includes('T')) return text.slice(0, 10) || null;
  const at = new Date(text);
  return Number.isFinite(+at) ? dayOf(at) : text.slice(0, 10);
}

// A task's due date against today: 'today' | 'overdue' | 'none' | 'later'.
export function dueState(task, now = new Date()) {
  if (!task.due) return 'none';
  const day = dueDay(task);
  const today = dayOf(now);
  return day === today ? 'today' : day < today ? 'overdue' : 'later';
}

// One line of a task's history: what this change did, in words.
export function describeChange(change) {
  if (change.op === 'create') return `создана${change.status && change.status !== 'todo' ? ` · ${STATUSES[change.status]}` : ''}`;
  const parts = [];
  if (change.title) parts.push(`название: ${change.title}`);
  if (change.status) parts.push(change.status === 'doing' ? '⚡ в работе' : change.status === 'todo' && change.resume_note ? '⏸ пауза' : STATUSES[change.status] ?? change.status);
  if (change.assignee) parts.push(`исполнитель: ${ASSIGNEES[change.assignee] ?? change.assignee}`);
  if (change.due !== undefined) parts.push(change.due ? `срок: ${change.due}` : 'без срока');
  if (change.plan !== undefined) parts.push(change.plan ? 'время запланировано' : 'план снят');
  if (change.start !== undefined) parts.push(change.start ? `начало: ${change.start.date}${change.start.time ? ` ${change.start.time}` : ''}` : 'без начала');
  if (change.estimate_min !== undefined) parts.push(change.estimate_min ? `оценка: ${change.estimate_min} мин` : 'без оценки');
  if (change.priority !== undefined) parts.push(change.priority ? `приоритет: ${PRIORITIES[change.priority].toLowerCase()}` : 'без приоритета');
  if (change.context !== undefined) parts.push(change.context ? 'контекст задан' : 'без контекста');
  if (change.goal !== undefined) parts.push(change.goal ? 'цель задана' : 'без цели');
  if (change.tags_add?.length || change.tags_remove?.length) parts.push('метки изменены');
  if (change.someday !== undefined) parts.push(change.someday ? 'когда-нибудь' : 'не «когда-нибудь»');
  if (change.reminders !== undefined) parts.push(change.reminders?.length ? `напоминания: ${change.reminders.length}` : 'без напоминаний');
  if (change.repeat !== undefined) parts.push(change.repeat ? 'повтор настроен' : 'повтор отключён');
  if (change.after !== undefined) parts.push(change.after ? 'ждёт другую задачу' : 'больше не ждёт задачу');
  if (change.kind_id !== undefined) parts.push('вид изменён');
  if (change.stage) parts.push('этап изменён');
  if (change.parent !== undefined) parts.push(change.parent ? 'стала подзадачей' : 'стала отдельной задачей');
  if (change.project !== undefined) parts.push(change.project ? 'проект изменён' : 'без проекта');
  if (change.note !== undefined) parts.push('описание изменено');
  if (change.add?.length) parts.push(`+${change.add.length} сообщ.`);
  if (change.remove?.length) parts.push(`−${change.remove.length} сообщ.`);
  if (change.items_add?.length) parts.push(`+${change.items_add.length} в чеклист`);
  if (change.items_set?.length) parts.push(`чеклист: ${change.items_set.map((item) => (item.done === true ? '✓' : item.done === false ? '○' : '✎')).join('')}`);
  if (change.items_remove?.length) parts.push(`−${change.items_remove.length} из чеклиста`);
  if (change.remote) parts.push(`заявка ${change.remote.number}: ${{ open: 'свободна', accepted: 'в работе', paused: 'приостановлена', done: 'выполнена', cancelled: 'отменена', deleted: 'удалена' }[change.remote.status] ?? change.remote.status}`);
  if (change.works_set?.length) { const [first] = change.works_set; parts.push(`работы: ${first.text.slice(0, 60) || 'запись'}${change.works_set.length > 1 ? ` и ещё ${change.works_set.length - 1}` : ''}`); }
  else if (change.works_remove?.length) parts.push(`−${change.works_remove.length} из журнала работ`);
  for (const { state, reason } of change.share_set ?? []) parts.push({ offered: 'поручена', accepted: 'принята', declined: `отказ${reason ? `: ${reason}` : ''}`, revoked: 'забрана обратно' }[state]);
  if (change.proposed === 'done') parts.push('похоже, готово');
  if (change.proposed === null) parts.push('вопрос снят');
  if (change.report) parts.push('отчёт');
  if (change.outcome === 'failure') parts.push('не получилось');
  if (change.roles?.executors) parts.push('исполнитель изменён');
  if (change.draft) parts.push('черновик поручения');
  return parts.join(' · ') || 'изменена';
}

// Open questions «О каком деле?» (CONCEPT.md §2.8): message id -> { task, alternatives } from the latest handler
// change that added the message with alternatives; gone once the owner adds or removes that message anywhere.
export function questionsByMessage(events) {
  const questions = new Map();
  for (const event of events.filter((item) => item.kind === 'task_change').sort(order)) {
    const change = event.payload?.data?.task ?? {};
    const touched = [...(change.add ?? []), ...(change.remove ?? [])];
    if (event.author === 'me') { for (const id of touched) questions.delete(id); continue; }
    if (change.alternatives?.length) for (const id of change.add ?? []) questions.set(id, { task: event.payload.ref.id, alternatives: change.alternatives });
  }
  return questions;
}

// message id -> ids of the tasks it belongs to (for the mark under a message).
export function tasksByMessage(tasks) {
  const map = new Map();
  for (const task of tasks) for (const message of task.messages) map.set(message, [...(map.get(message) ?? []), task.id]);
  return map;
}

const tsOf = (view) => Date.parse(view.event.ts);
// A message the triage has not reached yet follows the message it continues or answers.
const parentOf = (view) => view.continues ?? view.event.reply_to ?? null;

// Messages of one task, oldest first: its own, and untriaged ones that continue or answer them (task details).
export function taskMembers(task, views) {
  const members = new Set(task.messages);
  const result = [];
  for (const view of [...views].sort((a, b) => tsOf(a) - tsOf(b))) {
    if (view.deleted) continue;
    if (members.has(view.id) || (!view.taskIds?.length && members.has(parentOf(view)))) { members.add(view.id); result.push(view); }
  }
  return result;
}

// The task a message leads to (details): its first open task, else the one changed last.
export function taskOfMessage(view, tasksById) {
  const tasks = (view.taskIds ?? []).map((id) => tasksById.get(id)).filter(Boolean);
  return tasks.find(isOpen) ?? tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}
