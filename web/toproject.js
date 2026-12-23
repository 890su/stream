// A task into a project and back (Doit.im; CONCEPT.md §2.12; both ways since 2026-12-24). «Превратить в проект»: the project takes the task's
// id, title, description as «Что сюда относится», start, due, goal and context; its lines and subtasks become the project's tasks with their own
// ids, people, records and reports; the task itself closes — «Стала проектом «…»» — and keeps its records. «Свернуть в задачу»: that task opens
// again (a project made by hand gets one with its id) and the project's tasks become its subtasks, a section — a tag; the project is archived.
// Pure plans (tested in node) and their runs; the event ids come from the state, so a second tap writes the same events again.
import { makeProjectChange, makeTaskChange, nameUuid } from './shared.js';
import { defaultSections } from './projects.js';
import { dueDay } from './taskfold.js';
import { undoOf } from './taskactions.js';

const day = (value) => dueDay({ due: value });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BECAME = 'Стала проектом';
// The task a project grew from: its card keeps the comments, the works and the log. null — the project was made by hand.
export const originOf = (projectId, tasks) => tasks.find((task) => task.project === projectId && task.status === 'cancelled' && task.history?.some(({ change }) => change?.reason?.startsWith(BECAME))) ?? null;

// The roles of the new tasks. Someone who held the task through the tasks app is given nothing new by this: they stay as a participant.
function rolesOf(task) {
  const roles = task.roles ?? {};
  const executors = roles.executors?.length ? roles.executors : ['me'];
  const through = executors.filter((party) => party.startsWith('user:'));
  const left = executors.filter((party) => !party.startsWith('user:'));
  return { ...roles, author: roles.author ?? 'me', responsible: roles.responsible ?? 'me', executors: left.length ? left : ['me'], controller: left.length ? roles.controller ?? null : null,
    ...(through.length ? { members: [...new Set([...(roles.members ?? []), ...through])] } : {}) };
}

// → { projectId, project, items: [{ id, change }], kids: [{ id, change }], close } for `task`; null when it cannot become a project.
export function projectPlan(task) {
  if (!task || task.given || ['done', 'cancelled'].includes(task.status)) return null;
  const projectId = UUID.test(task.id) ? task.id : nameUuid(`toproject|${task.id}`);
  const project = { op: 'create', title: String(task.title).slice(0, 120), kind: 'goal', status: 'active', sections: defaultSections('goal') };
  if (task.note) project.scope = String(task.note).slice(0, 500);
  if (task.start?.date) project.start = task.start.date;
  if (task.someday) project.someday = true;
  if (day(task.due)) project.due = day(task.due);
  if (task.goal) project.goal = task.goal;
  if (task.context) project.context = task.context;
  if (task.project) project.parent = task.project; // a task of a project grows into a project inside it
  // Nothing linked is lost: who takes part and the client go to every task, the notes, comments and messages — to the first open one.
  const people = rolesOf(task);
  const holder = Math.max(0, (task.items ?? []).findIndex((item) => !item.done));
  const items = (task.items ?? []).map((item, index) => ({
    id: UUID.test(item.id) ? item.id : nameUuid(`toproject|${task.id}|${item.id}`),
    change: { op: 'create', title: item.text, status: item.done ? 'done' : 'todo', roles: people, project: projectId, section: index === 0 ? 'next' : 'later',
      ...(task.context ? { context: task.context } : {}), ...(task.counterparty ? { counterparty: task.counterparty } : {}), ...(task.muted?.length ? { muted: task.muted } : {}),
      ...(index === holder && task.messages?.length ? { add: task.messages, ...(task.keep?.length ? { keep: task.keep } : {}) } : {}) },
  }));
  // Its subtasks are tasks already: they only change their place; what is inside them stays inside.
  const kids = (task.kids ?? []).map((kid, index) => ({ id: kid.id, change: { op: 'update', parent: null, project: projectId, section: !items.length && index === 0 ? 'next' : 'later' } }));
  const inner = (task.kids ?? []).flatMap(function below(kid) { return (kid.kids ?? []).flatMap((each) => [{ id: each.id, change: { op: 'update', project: projectId } }, ...below(each)]); });
  return { projectId, project, items, kids: [...kids, ...inner], close: { op: 'update', status: 'cancelled', project: projectId, ...(task.items?.length ? { items_remove: task.items.map((item) => item.id) } : {}), reason: `${BECAME} «${String(task.title).slice(0, 100)}»` } };
}

// The state a plan is made from: the same tap twice — the same ids, a later turn — new ones.
const roundOf = (task) => task?.history?.length ?? 0;

// Writes the plan: the project, its tasks, then closes the task. `queue(entry)` — the composer's queue.
export async function makeProject(task, queue) {
  const plan = projectPlan(task);
  if (!plan) return null;
  const stamp = (key) => ({ id: nameUuid(`toproject|${task.id}|${roundOf(task)}|${key}`) });
  await queue(makeProjectChange(plan.projectId, plan.project, stamp('project')));
  for (const item of plan.items) await queue(makeTaskChange(item.id, item.change, stamp(`create|${item.id}`)));
  for (const kid of plan.kids) await queue(makeTaskChange(kid.id, kid.change, stamp(`kid|${kid.id}`)));
  await queue(makeTaskChange(task.id, plan.close, stamp('close')));
  return plan;
}

// «Свернуть в задачу» → { taskId, parts: [{ id, change }], project (its change) } or { error }. `tasks` — all of them, marked by family.js.
export function taskPlan(project, tasks, projects = []) {
  if (projects.some((item) => item.parent === project.id && item.status !== 'archived')) return { error: 'В проекте есть вложенные проекты: сначала сверните или вынесите их' };
  const before = tasks.find((task) => task.id === project.id) ?? originOf(project.id, tasks);
  const home = project.parent ?? null;
  const taskId = before?.id ?? project.id;
  const all = { title: project.title, ...(project.scope ? { note: project.scope } : {}), ...(project.start ? { start: { date: project.start, time: null } } : {}), ...(project.due ? { due: project.due } : {}),
    ...(project.goal ? { goal: project.goal } : {}), ...(project.context ? { context: project.context } : {}), ...(project.someday ? { someday: true } : {}) };
  // What the project only carried (a day without its hour, a cut description) does not overwrite the task's own; what was changed since does.
  const carried = before ? { title: String(before.title).slice(0, 120), note: String(before.note ?? '').slice(0, 500), start: before.start?.date, due: day(before.due), goal: before.goal, context: before.context, someday: before.someday } : {};
  const fields = Object.fromEntries(Object.entries(all).filter(([key, value]) => (key === 'start' ? value.date : value) !== carried[key]));
  const task = before ? { op: 'update', status: 'todo', ...fields, project: home, section: null, ...(before.trashed ? { trashed: false } : {}), reason: 'Проект свёрнут в задачу' }
    : { op: 'create', status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] }, ...fields, ...(home ? { project: home } : {}), reason: 'Проект свёрнут в задачу' };
  const inside = tasks.filter((item) => item.project === project.id && item.id !== taskId && item.status !== 'cancelled' && !item.filed);
  const ids = new Set(inside.map((item) => item.id));
  const sections = new Map(project.sections.filter((section) => !['ideas', 'next', 'later'].includes(section.id)).map((section) => [section.id, section.title.replace(/\s+/g, ' ').trim().slice(0, 30)]));
  const parts = inside.map((item) => {
    if (item.parent && ids.has(item.parent)) return { id: item.id, change: { op: 'update', project: home, section: null } }; // it stays inside its own task
    const tag = sections.get(item.section);
    return { id: item.id, change: { op: 'update', parent: taskId, project: home, section: null, ...(tag && !(item.tags ?? []).includes(tag) && (item.tags ?? []).length < 5 ? { tags_add: [tag] } : {}) } };
  });
  return { taskId, made: !before, parts: [{ id: taskId, change: task }, ...parts], project: { op: 'update', status: 'archived' }, sections: [...sections.values()] };
}

// Writes it; → { plan, undo() } or { error }.
export async function makeTask(project, tasks, projects, queue) {
  const plan = taskPlan(project, tasks, projects);
  if (plan.error) return plan;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const round = tasks.reduce((sum, task) => sum + (plan.parts.some((part) => part.id === task.id) ? roundOf(task) : 0), 0);
  const stamp = (key) => ({ id: nameUuid(`totask|${project.id}|${round}|${key}`) });
  for (const { id, change } of plan.parts) await queue(makeTaskChange(id, change, stamp(id)));
  await queue(makeProjectChange(project.id, plan.project, stamp('project')));
  return { plan, undo: async () => {
    await queue(makeProjectChange(project.id, { op: 'update', status: project.status }));
    for (const { id, change } of [...plan.parts].reverse()) {
      const { reason: _reason, ...own } = change;
      await queue(makeTaskChange(id, byId.has(id) ? { op: 'update', ...undoOf(byId.get(id), own) } : { op: 'update', status: 'cancelled', trashed: true }));
    }
  } };
}
