// The task moves wired to the app (CONCEPT.md §2.12, stage 3): the «Переместить» sheet over `quick.many`, «Сделать
// проектом», «Готово» for many, and the edit mode of a list (taskedit.js). Registers the entry points the action bar
// uses (taskmoves.js). → the edit mode (`enter`, `leave`, `isOn`).
import { openMoveSheet } from './movesheet.js';
import { makeProject } from './toproject.js';
import { setupTaskEdit } from './taskedit.js';
import { setTaskMoves } from './taskmoves.js';
import { makeProjectChange, makeContextChange, makeGoalChange } from './shared.js';
import { closeChange } from './taskactions.js';
import { reportKeys } from './donecard.js';
import { inWork } from './focus.js';

// deps: { feed, quick (taskquick.js), queue (the composer's), notify, config, host (the list's container) }
// `openProject(id)` — shows a project's tasks, leaving the open card.
export function setupTaskMoves({ feed, quick, queue, notify, config, host, openProject = (id) => feed.setProject(id) }) {
  // A new project, context or goal made in the sheet: its id, so the tasks can go into it at once; null on a failure.
  const create = async (kind, title) => {
    const id = crypto.randomUUID();
    try {
      await queue(kind === 'project' ? makeProjectChange(id, { op: 'create', title, kind: 'stream', status: 'active' })
        : kind === 'context' ? makeContextChange(id, { op: 'create', title }) : makeGoalChange(id, { op: 'create', title, status: 'active' }));
      return id;
    } catch (error) { notify(error.message); return null; }
  };
  const move = (tasks) => openMoveSheet(tasks.filter((task) => !['done', 'cancelled'].includes(task.status)), {
    projects: feed.projects(), contexts: feed.contexts(), goals: feed.goals(), now: new Date(), create,
    apply: (parts, byId, message) => quick.many(parts, byId, message) });
  // One task or several: each becomes its own project (ids come from the task, so a repeat writes the same events).
  const project = async (picked) => {
    const tasks = (Array.isArray(picked) ? picked : [picked]).filter(Boolean);
    const made = [];
    try {
      for (const task of tasks) {
        const plan = await makeProject(task, queue);
        if (plan) made.push({ task, plan });
      }
    } catch (error) { notify(error.message); return; }
    if (!made.length) { notify(tasks.length > 1 ? 'Эти задачи уже закрыты' : 'Эта задача уже закрыта'); return; }
    const size = (plan) => plan.items.length + plan.kids.filter((kid) => kid.change.parent === null).length;
    const open = { label: 'Открыть', run: () => openProject(made[0].plan.projectId) };
    if (made.length === 1) await openProject(made[0].plan.projectId); // the card was the task's: now it is the project
    if (made.length === 1) notify(`Стала проектом: «${made[0].task.title}»${size(made[0].plan) ? ` · задач: ${size(made[0].plan)}` : ''}`, null);
    else notify(`Стали проектами: ${made.length}${made.length < tasks.length ? ` из ${tasks.length}` : ''} · задач в них: ${made.reduce((sum, item) => sum + size(item.plan), 0)}`, open);
  };
  const done = (tasks) => {
    const open = tasks.filter((task) => !['done', 'cancelled'].includes(task.status));
    if (!open.length) return;
    if (open.length === 1) { quick.done(open[0]); return; }
    quick.many(open.map((task) => ({ id: task.id, change: { op: 'update', ...closeChange(reportKeys(task, config.tasks ?? {}), task.report) } })), new Map(open.map((task) => [task.id, task])), `Готово: ${open.length}`);
  };
  const edit = setupTaskEdit({ host, taskOf: (id) => feed.task(id), notify, actions: { work: (task) => quick.start(task, inWork(feed.tasks()).current), move, project, done } });
  setTaskMoves({ move: (tasks) => move(tasks), project, select: (task) => edit.enter(task.id) });
  return edit;
}
