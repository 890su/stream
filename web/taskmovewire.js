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
export function setupTaskMoves({ feed, quick, queue, notify, config, host }) {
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
  const project = async (task) => {
    try {
      const plan = await makeProject(task, queue);
      if (!plan) { notify('Эта задача уже закрыта'); return; }
      notify(`Стала проектом: «${task.title}»${plan.items.length ? ` · задач: ${plan.items.length}` : ''}`, { label: 'Открыть', run: () => feed.setProject(plan.projectId) });
    } catch (error) { notify(error.message); }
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
