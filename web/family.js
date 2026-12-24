// A task and its subtasks (CONCEPT.md §2.8, owner 2026-12-24). A step starts as a line of the checklist (`items`); once it needs a
// person, a day or a record it **grows** into a task of its own with the same id inside the first one (`parent`), and it can be
// taken out, put into another task, or the whole turned into a project and back (toproject.js). Nothing is lost on the way: only
// `parent` changes. Pure: no DOM — tested in node.
import { isOpen } from './taskfold.js';
import { nameUuid } from './shared.js';

export const MAX_DEPTH = 3; // a task, its subtasks, theirs; deeper is a project
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const counted = (task) => !task.filed && !task.trashed && task.status !== 'cancelled';

// Whether `task` waits, through any number of others, for the task `id`.
export function waitsFor(task, id, byId) {
  const seen = new Set();
  for (let at = task; at && !seen.has(at.id); at = at.after ? byId.get(at.after) : null) { if (at.id === id) return true; seen.add(at.id); }
  return false;
}

// Marks tasks with their family, in place: `kids` (not cancelled, in order of making), `parentTask` {id, title}, `nested` — an undated step
// of mine that stands only inside its open parent (boxes.js), `depth` from 1. A parent that is gone, closed or a loop is no parent here.
export function markFamily(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) { task.kids = []; task.parentTask = null; task.nested = false; task.depth = 1; task.afterTask = null; }
  // What a task waits for (`after`): only while that one is open; two that wait for each other wait for nobody.
  for (const task of tasks) {
    const first = task.after ? byId.get(task.after) : null;
    if (first && isOpen(first) && !first.filed && !waitsFor(first, task.id, byId)) task.afterTask = { id: first.id, title: first.title };
  }
  for (const task of tasks) {
    const parent = task.parent ? byId.get(task.parent) : null;
    if (!parent || parent === task) continue;
    const seen = new Set([task.id]);
    let up = parent;
    while (up && !seen.has(up.id)) { seen.add(up.id); up = up.parent ? byId.get(up.parent) : null; }
    if (up) continue; // a loop
    task.depth = seen.size;
    task.parentTask = { id: parent.id, title: parent.title, project: parent.project ?? null, open: isOpen(parent) };
    task.nested = isOpen(parent) && !parent.filed;
    if (counted(task)) parent.kids.push(task);
  }
  return tasks;
}

// The steps of a task as they stand: lines and subtasks in one manual order (`items_order` holds both), the rest as they came.
// → [{ id, text, done, item } | { id, text, done, task }]
export function stepsOf(task) {
  const steps = [...(task.items ?? []).map((item) => ({ id: item.id, text: item.text, done: item.done, item })),
    ...(task.kids ?? []).map((kid) => ({ id: kid.id, text: kid.title, done: !isOpen(kid), task: kid }))];
  const rank = new Map((task.itemsOrder ?? []).map((id, index) => [id, index]));
  return steps.map((step, index) => ({ step, index })).sort((a, b) => (rank.get(a.step.id) ?? 1e6 + a.index) - (rank.get(b.step.id) ?? 1e6 + b.index)).map(({ step }) => step);
}

// A line grown into a task: { id, create, parent } — two changes, the subtask first; its place stays. Ids come from the line, so a second tap
// writes the same task. Null — the line is gone or the task is somebody else's.
export function growPlan(task, itemId) {
  const item = task.items?.find((each) => each.id === itemId);
  if (!item || task.given) return null;
  const id = UUID.test(item.id) ? item.id : nameUuid(`step|${task.id}|${item.id}`);
  const order = stepsOf(task).map((step) => (step.id === item.id ? id : step.id));
  return { id, create: { op: 'create', title: item.text, status: item.done ? 'done' : 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] }, parent: task.id, ...(task.project ? { project: task.project } : {}) },
    parent: { op: 'update', items_remove: [item.id], items_order: order.slice(0, 200) } };
}

// Into another task and out of it. A subtask goes where its task goes: the project is the parent's.
export const nestChange = (parent) => ({ parent: parent.id, project: parent.project ?? null, section: null });
export const outChange = () => ({ parent: null });
const height = (task) => 1 + Math.max(0, ...(task.kids ?? []).map(height));
export const canNestInto = (task, parent) => {
  if (task.id === parent.id || !isOpen(parent) || parent.filed || parent.given || (parent.depth ?? 1) + height(task) > MAX_DEPTH) return false;
  const inside = (each) => each.id === parent.id || (each.kids ?? []).some(inside);
  return !inside(task) && task.parent !== parent.id;
};
export const canHaveSteps = (task) => (task.depth ?? 1) < MAX_DEPTH;

// Open subtasks at any depth, and the changes that close them with their task or leave them on their own.
export const openKids = (task) => (task.kids ?? []).flatMap((kid) => [...(isOpen(kid) ? [kid] : []), ...openKids(kid)]);
// The report lines of a task and of everything in it.
export const familyWorks = (task) => [...(task.works ?? []), ...(task.kids ?? []).flatMap(familyWorks)];
