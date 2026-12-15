// The groups of the views that are not a plain list (task views design §3, §4, 2026-12-14): the matrix of «Следующие»
// by the four levels of priority, «Когда-нибудь» by years and by goals. Each group is a place to drop a task too:
// `dropChange` says what moving there writes. Every group is shown even empty, so it can take a task. Pure.

export const QUADRANTS = [
  { level: 3, title: 'Срочно и важно', sign: '!!!' },
  { level: 2, title: 'Важно, не срочно', sign: '!!' },
  { level: 1, title: 'Срочно, не важно', sign: '!' },
  { level: 0, title: 'Без приоритета', sign: '' },
];

// The matrix: four groups by priority, the urgent and important first.
export const matrixGroups = (tasks) => QUADRANTS.map(({ level, title }) => ({ id: `prio:${level}`, title, tasks: tasks.filter((task) => (task.priority ?? 0) === level) }));

// The year group of a someday task: past years and this one are «Этот год», the next two by name, then «Позже».
export function yearKey(task, thisYear) {
  const year = Number(task.someday_year) || null;
  if (!year) return 'none';
  if (year <= thisYear) return 'this';
  return year <= thisYear + 2 ? String(year) : 'later';
}

export function yearGroups(tasks, now = new Date()) {
  const thisYear = now.getFullYear();
  const keys = [['this', 'Этот год'], [String(thisYear + 1), String(thisYear + 1)], [String(thisYear + 2), String(thisYear + 2)], ['later', 'Позже'], ['none', 'Без года']];
  return keys.map(([key, title]) => ({ id: `year:${key}`, title, tasks: tasks.filter((task) => yearKey(task, thisYear) === key) }));
}

// The year a group gives: «Этот год» — this one, «Позже» — three years on, «Без года» — none.
export function yearOfGroup(id, now = new Date()) {
  const key = id.slice(5);
  const thisYear = now.getFullYear();
  if (key === 'none') return null;
  if (key === 'this') return thisYear;
  if (key === 'later') return thisYear + 3;
  return Number(key);
}

// By goals: a group for each active goal in its order, «Без цели» last. A task's goal is its own or its project's.
export function goalGroups(tasks, goals) {
  const active = goals.filter((goal) => (goal.status ?? 'active') === 'active');
  const ids = new Set(active.map((goal) => goal.id));
  const goalOf = (task) => task.goalId ?? task.goal ?? null;
  return [
    ...active.map((goal) => ({ id: `goal:${goal.id}`, title: goal.title, tasks: tasks.filter((task) => goalOf(task) === goal.id) })),
    { id: 'goal:none', title: 'Без цели', tasks: tasks.filter((task) => !ids.has(goalOf(task))) },
  ];
}

// What dropping `task` into group `id` writes, or { error } when it cannot be done; null — the same group.
export function dropChange(task, id, now = new Date()) {
  if (id.startsWith('prio:')) { const level = Number(id.slice(5)); return (task.priority ?? 0) === level ? null : { priority: level }; }
  if (id.startsWith('year:')) { const year = yearOfGroup(id, now); return (task.someday_year ?? null) === year ? null : { someday_year: year }; }
  if (id.startsWith('goal:')) {
    const goal = id === 'goal:none' ? null : id.slice(5);
    if ((task.goalId ?? task.goal ?? null) === goal) return null;
    if (!task.goal && task.goalId && task.goalId !== goal) return { error: 'Цель задана проектом' };
    return { goal };
  }
  return undefined; // not a group of these views
}

// The groups of a list's view, or null for the list's usual grouping.
export function viewGroups(view, tasks, { now = new Date(), goals = [] } = {}) {
  if (view === 'matrix') return matrixGroups(tasks);
  if (view === 'years') return yearGroups(tasks, now);
  if (view === 'goals') return goalGroups(tasks, goals);
  return null;
}
