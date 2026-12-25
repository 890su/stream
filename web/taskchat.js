// The channel «Задачи» in Stream's «Чат» (project app stage 3, docs/plans/2026-12-25-project-app-design.md): a person of the tasks app
// writes in their tasks, I answer by a comment in one of them. What a comment's line in the conversation says, which tasks an answer may go
// to, which one by default. Pure.
import { readerIds } from './given.js';

const isOpen = (task) => task && !task.trashed && !['done', 'cancelled'].includes(task.status);
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);

// «Камера на складе · Выезды PL · В работе»; `rows` — «→ 3 строки в ходе работы» when the comment was read into work lines.
export function commentLine(task, projects = [], commentId = null) {
  const project = projects.find((item) => item.id === task.project);
  const state = task.stageNow?.title ?? (task.status === 'done' ? 'Готово' : task.status === 'cancelled' ? 'Отменена' : null);
  const count = commentId ? (task.works ?? []).filter((line) => line.note === commentId).length : 0;
  return { text: [task.title, project?.title, state].filter(Boolean).join(' · '), rows: count ? `→ ${count} ${plural(count, 'строка', 'строки', 'строк')} в ходе работы` : '' };
}

// A route of the channel: one per task (the composer writes a comment in `task`).
export const taskRoute = (user, task, name) => ({ key: `tasks|${user}|${task.id}`, account: 'tasks', chat_id: user, task: task.id, title: name, taskTitle: task.title, group: false });

// The open tasks of mine a person reads (given.js readerIds), the task of their latest comment first.
export function personTasks(user, tasks, views = []) {
  const latest = views.findLast((view) => view.event?.author === `contact:user:${user}` && view.event.payload?.data?.comment)?.event.payload.data.comment.task;
  const open = tasks.filter((task) => isOpen(task) && !task.given && readerIds(task).includes(user));
  const first = open.find((task) => task.id === latest);
  return first ? [first, ...open.filter((task) => task !== first)] : open;
}
