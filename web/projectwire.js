// What an open project and an open goal of «Задачи» do (CONCEPT.md §2.11, §2.12), handed to feed.js: their changes, a task added
// to a section, «+ Подпроект», «Свернуть в задачу» (toproject.js), the members' people. `feed`, `queue`, `details` and `drawer`
// are read when used: the feed is made with these actions, the rest after it.
import { makeProjectChange, makeTaskChange, makeGoalChange } from './shared.js';
import { makeTask } from './toproject.js';
import { activeKinds } from './kinds.js';
import { goalList } from './goals.js';
import { contextList } from './contexts.js';
import { giving } from './given.js';

export function projectActions({ feed, queue, details, drawer, notify, config }) {
  const leave = () => { feed().setProject(null); drawer()?.render(); };
  return {
    saveProject: (change) => { const project = feed().project(); if (project) queue(makeProjectChange(project.id, { op: 'update', ...change })).catch((error) => notify(error.message)); },
    // «Свернуть в задачу»: the project's tasks become its subtasks.
    toTask: async () => {
      const project = feed().project();
      if (!project) return;
      try {
        const made = await makeTask(project, feed().tasks(), feed().projects(), (entry) => queue(entry));
        if (made.error) { notify(made.error); return; }
        feed().setProject(null); drawer()?.render();
        await feed().render();
        details().openTask(made.plan.taskId);
        notify(`Проект свёрнут в задачу «${project.title}»${made.plan.sections.length ? ', разделы стали метками' : ''}`, { label: 'Вернуть', run: () => made.undo().catch((error) => notify(error.message)) });
      } catch (error) { notify(error.message); }
    },
    projects: () => feed().projects(),
    // «Участники» (projectmembers.js): the people of the tasks app, and the tasks to count what each will see.
    appPeople: () => giving.people(), tasks: () => feed().tasks(),
    // «+ Подпроект»: a project inside the open one, of its kind; it opens.
    addSubproject: async (title) => {
      const parent = feed().project();
      if (!parent) return;
      const id = crypto.randomUUID();
      try {
        await queue(makeProjectChange(id, { op: 'create', title: title.slice(0, 120), parent: parent.id, kind: parent.kind ?? 'stream', status: 'active' }));
        await feed().render();
        feed().setProject(id); drawer()?.render();
        notify(`Подпроект «${title}» в «${parent.title}»`, { label: 'Назад к «' + parent.title.slice(0, 30) + '»', run: () => { feed().setProject(parent.id); drawer()?.render(); } });
      } catch (error) { notify(error.message); }
    },
    bots: () => config.order_bots ?? [], kinds: () => activeKinds(feed().kinds()).filter((kind) => kind.stages.length), goals: () => goalList(feed().goals()), contexts: () => contextList(feed().contexts()),
    addTask: (title, section, extra = {}) => { const project = feed().project(); if (project) queue(makeTaskChange(crypto.randomUUID(), { op: 'create', title, roles: { author: 'me', responsible: 'me', executors: ['me'] }, status: 'todo', project: project.id, section, ...(project.context ? { context: project.context } : {}), ...extra })).catch((error) => notify(error.message)); },
    leave,
  };
}

// A goal's page in Задачи (goalview.js): its changes, a project of it, back to the lists.
export function goalActions({ feed, queue, drawer, notify }) {
  return {
    saveGoal: (change) => { const goal = feed().goal(); if (goal) queue(makeGoalChange(goal.id, { op: 'update', ...change })).catch((error) => notify(error.message)); },
    openProject: (id) => feed().setProject(id),
    leave: () => { feed().setProject(null); drawer()?.render(); },
  };
}
