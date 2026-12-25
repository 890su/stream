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

// Only the tasks given to the person, each in «Поручено мне», whatever project or section the person once gave it.
export const projectAppTasks = (tasks) => tasks.filter((task) => task.given).map((task) => ({ ...task, project: GIVEN_PROJECT.id, section: null }));

// «Мои»: the person's tasks in every project, by their days (taskview.js groups the list by due).
export const MINE_VIEW = Object.freeze({ when: 'all', whose: 'mine', where: Object.freeze({}), box: null, filter: null });
export const isMineView = (view) => Boolean(view) && view.whose === 'mine' && view.when === 'all' && !view.box && !view.filter && !Object.values(view.where ?? {}).some(Boolean);
