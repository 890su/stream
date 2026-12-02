// Goals (CONCEPT.md §2.12, owner 2026-12-02, after Doit.im): a goal stands above projects and tasks — a result to reach
// («Запустить сайт клиента»). The fold of `goal_change` events; a project's `goal` and a task's `goal` point at it.
// Progress is closed tasks of the goal over all of them (tasks of its projects and tasks put into the goal directly).
// Pure: no DOM — tested in node.
import { projectScope } from './projects.js';
import { isOpen } from './taskfold.js';

const order = (a, b) => a.ts.localeCompare(b.ts) || (a.received_at ?? '￿').localeCompare(b.received_at ?? '￿');

export const GOAL_STATUSES = { active: 'идёт', done: 'достигнута', archived: 'в архиве' };

// The goals: by position, then by title. A change to an unknown goal that is not a creation is ignored.
export function foldGoals(events) {
  const goals = new Map();
  for (const event of events.filter((item) => item.kind === 'goal_change').sort(order)) {
    const id = event.payload?.ref?.id;
    const change = event.payload?.data?.goal ?? {};
    let goal = goals.get(id);
    if (!goal) {
      if (change.op !== 'create') continue;
      goal = { id, title: change.title, description: '', due: null, status: 'active', pos: 1000 + goals.size, createdAt: event.ts };
      goals.set(id, goal);
    }
    for (const key of ['title', 'description', 'due', 'status', 'pos']) if (change[key] !== undefined) goal[key] = change[key];
  }
  return [...goals.values()].sort((a, b) => a.pos - b.pos || a.title.localeCompare(b.title, 'ru'));
}

// The goal of each project by id: its own, else the nearest parent's («Дизайн» in a goal holds «Тексты» inside it).
export function projectGoals(projects) {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const result = new Map();
  for (const project of projects) {
    const seen = new Set();
    let at = project;
    while (at && !at.goal && at.parent && !seen.has(at.id)) { seen.add(at.id); at = byId.get(at.parent); }
    result.set(project.id, at?.goal ?? null);
  }
  return result;
}

export const goalList = (goals) => goals.filter((goal) => goal.status === 'active');

// Puts the goal's name on each task (`goalTitle`) for rows and groups: the task's own goal, else its project's.
// In place; returns tasks.
export function markGoals(tasks, goals, projects) {
  const byId = new Map(goals.map((goal) => [goal.id, goal.title]));
  const projectGoal = projectGoals(projects);
  for (const task of tasks) {
    const id = task.goal ?? (task.project ? projectGoal.get(task.project) : null);
    task.goalTitle = (id && byId.get(id)) || null;
    task.goalId = id ?? null; // for the own filters (filterfields.js)
  }
  return tasks;
}

const counted = (task) => !task.filed && !task.unconfirmed && task.status !== 'cancelled';

// A goal's page in numbers: its projects (with their nested ones) and the tasks put into it directly; every project
// with how many tasks are closed, how many all, and whether its next step is missing (a goal project with an empty
// «next» section — projectview.js says the same). Open tasks first count as the goal's «left».
export function goalPage(goal, projects, tasks) {
  const own = projects.filter((project) => project.goal === goal.id);
  const rows = own.map((project) => {
    const scope = projectScope(projects, project.id);
    const mine = tasks.filter((task) => task.project && scope.has(task.project) && counted(task));
    const next = project.sections.find((section) => section.role === 'next');
    const lacksNext = project.kind === 'goal' && project.status === 'active' && Boolean(next) && !mine.some((task) => task.section === next.id && isOpen(task));
    return { project, done: mine.filter((task) => task.status === 'done').length, total: mine.length, lacksNext };
  });
  const inGoal = new Set(own.flatMap((project) => [...projectScope(projects, project.id)]));
  const direct = tasks.filter((task) => task.goal === goal.id && !(task.project && inGoal.has(task.project)) && counted(task));
  const done = rows.reduce((sum, row) => sum + row.done, 0) + direct.filter((task) => task.status === 'done').length;
  const total = rows.reduce((sum, row) => sum + row.total, 0) + direct.length;
  return { rows, direct, done, total };
}

// Open tasks per goal for the left panel: Map(id → count), mine and not filed (tasks of the goal's projects too).
export function goalCounts(goals, projects, tasks) {
  const counts = new Map(goals.map((goal) => [goal.id, 0]));
  const projectGoal = projectGoals(projects);
  for (const task of tasks) {
    if (!isOpen(task) || task.filed || task.unconfirmed) continue;
    const id = task.goal ?? (task.project ? projectGoal.get(task.project) : null);
    if (id && counts.has(id)) counts.set(id, counts.get(id) + 1);
  }
  return counts;
}

// A goal's tasks as a list: direct ones and those of its projects (with nested ones), for the goal's list.
export function goalTasks(goal, projects, tasks) {
  const scope = new Set(projects.filter((project) => project.goal === goal.id).flatMap((project) => [...projectScope(projects, project.id)]));
  return tasks.filter((task) => task.goal === goal.id || (task.project && scope.has(task.project)));
}

// The goal a name means («#» in the move sheet's search): title in full, else its start; null if none.
export function goalByName(goals, name) {
  const flat = (text) => String(text ?? '').toLowerCase().replace(/\s+/g, '');
  const wanted = flat(name);
  if (!wanted) return null;
  const list = goalList(goals);
  return list.find((goal) => flat(goal.title) === wanted) ?? list.find((goal) => flat(goal.title).startsWith(wanted)) ?? null;
}
