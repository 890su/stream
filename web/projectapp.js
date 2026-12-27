// The tasks app as an app of shared projects (design docs/plans/2026-12-25-project-app-design.md, owner 2026-12-25: «не менеджером задач а
// конкретно приложением под проект»). Without the feature `own` (features.js) a person has no personal layer: of all the tasks only the ones
// given to them are shown, and the ones given without a project stand in the project «Поручено мне», so the top bar, the board and the list
// of a project work for them unchanged. What the person wrote before stays in their journal and in their download. Pure: tested in node.

// A project of nobody's journal: not renamed, closed, divided or nested (projecthead.js, taskview.js read `virtual`).
export const GIVEN_PROJECT = Object.freeze({ id: 'given', title: 'Поручено мне', status: 'active', virtual: true, sections: [], parent: null });

// The view the app opens on and «Проект» goes back to.
export const PROJECT_ROOT_VIEW = Object.freeze({ when: 'all', whose: 'all', where: Object.freeze({ project: GIVEN_PROJECT.id }), box: null, filter: null });

// The model is built from the config, not from features.js: it is pure and runs in node too. `limits.app` comes only to the tasks app.
export const isProjectApp = (limits) => Boolean(limits?.app) && !(limits.app.features ?? []).includes('own');

// The projects the person is a member of (stage 2, `/api/shared` → projects): nobody's to change here, the keeper's; their tasks stand in
// them — a new one not sent yet too —, the rest given to the person in «Поручено мне», shown when it has tasks or there is nothing else.
// `ownTasks` — the person's own tasks outside projects come back (design 2026-12-25-tasks-app-manager): without their old personal projects.
export function projectAppModel(tasks, shared, { ownTasks = false } = {}) {
  const projects = (shared?.projects ?? []).map((item) => ({ id: item.id, title: item.title, parent: item.parent ?? null, kind: 'stream', status: item.status ?? 'active',
    sections: item.sections ?? [], sources: [], scope: '', goal: null, start: null, due: null, someday: false, context: null, handler: null, task_kind: item.task_kind ?? null,
    members: [], memberSince: {}, shared: true, keeper: item.keeper, lead: item.lead, people: item.people, sees: item.sees, money: Boolean(item.money), clients: Boolean(item.clients), can_add: Boolean(item.can_add),
    executor_mode: Boolean(item.executor_mode), order_queue: Boolean(item.order_queue) }));
  const ids = new Set(projects.map((item) => item.id));
  const isShared = (task) => task.given || ids.has(task.project);
  const shown = tasks.filter((task) => isShared(task) || ownTasks).map((task) => (ids.has(task.project) ? task : task.given ? { ...task, project: GIVEN_PROJECT.id, section: null } : { ...task, project: null, section: null }));
  const loose = shown.some((task) => task.project === GIVEN_PROJECT.id);
  return { tasks: shown, projects: [...projects, ...(loose || !projects.length ? [{ ...GIVEN_PROJECT, sections: [] }] : [])] }; // a copy: the marks go on it
}

// The keeper's kinds of the projects' tasks over one's own (the stages of a project's board are the keeper's).
export const withKinds = (kinds, shared) => { const byId = new Map(kinds.map((kind) => [kind.id, kind])); for (const kind of shared?.kinds ?? []) byId.set(kind.id, kind); return [...byId.values()]; };

// «Мои»: the person's tasks in every project, by their days (taskview.js groups the list by due).
export const MINE_VIEW = Object.freeze({ when: 'all', whose: 'mine', where: Object.freeze({}), box: null, filter: null });
export const isMineView = (view) => Boolean(view) && view.whose === 'mine' && view.when === 'all' && !view.box && !view.filter && !Object.values(view.where ?? {}).some(Boolean);


// The executor workspace remains discoverable for own-task members without queue access.
export function executorHome(projects, currentId = null) {
  const available = projects.filter((project) => project.status === 'active' && (project.executor_mode || project.handler || project.order_queue));
  return available.find((project) => project.id === currentId) ?? available[0] ?? null;
}
