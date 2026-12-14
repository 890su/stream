// «Сделать проектом» (Doit.im; CONCEPT.md §2.12, stage 3): a task grows into a project. The project takes the task's
// title, its description as «Что сюда относится», its start, due, goal and context; the checklist items become the
// project's tasks (the first in «Следующее», the rest in «Позже»); the task itself closes — «Стала проектом «…»».
// One action is one batch of events with ids from the task's id, so a second tap writes the same events again, not
// a second project. Pure plan (`projectPlan`, tested in node) and its run.
import { makeProjectChange, makeTaskChange, nameUuid } from './shared.js';
import { defaultSections } from './projects.js';
import { dueDay } from './taskfold.js';

const day = (value) => dueDay({ due: value });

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

// → { projectId, project, items: [{ id, change }], close } for `task`; null when it cannot become a project.
export function projectPlan(task) {
  if (!task || task.given || ['done', 'cancelled'].includes(task.status)) return null;
  const projectId = nameUuid(`toproject|${task.id}`);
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
    id: nameUuid(`toproject|${task.id}|${item.id}`),
    change: { op: 'create', title: item.text, status: item.done ? 'done' : 'todo', roles: people, project: projectId, section: index === 0 ? 'next' : 'later',
      ...(task.context ? { context: task.context } : {}), ...(task.counterparty ? { counterparty: task.counterparty } : {}), ...(task.muted?.length ? { muted: task.muted } : {}),
      ...(index === holder && task.messages?.length ? { add: task.messages, ...(task.keep?.length ? { keep: task.keep } : {}) } : {}) },
  }));
  return { projectId, project, items, close: { op: 'update', status: 'cancelled', project: projectId, reason: `${BECAME} «${String(task.title).slice(0, 100)}»` } };
}

// Writes the plan: the project, its tasks, then closes the task. `queue(entry)` — the composer's queue.
export async function makeProject(task, queue) {
  const plan = projectPlan(task);
  if (!plan) return null;
  const stamp = (key) => ({ id: nameUuid(`toproject|${task.id}|${key}`) });
  await queue(makeProjectChange(plan.projectId, plan.project, stamp('project')));
  for (const item of plan.items) await queue(makeTaskChange(item.id, item.change, stamp(`create|${item.id}`)));
  await queue(makeTaskChange(task.id, plan.close, stamp('close')));
  return plan;
}
