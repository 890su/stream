// A task moved to another box that its due keeps in place (CONCEPT.md §2.12: a due today or passed holds it in «Сегодня», a later one out of
// «Следующие»). The move is written; the toast says why the task did not go and offers to move the due. Pure.
import { boxOf, boxTitle } from './boxes.js';
import { dueDay } from './taskfold.js';

// { text, label, due } or null. `due` — the new one: the start's day with the old hour, or null to take it off.
export function dueHold(task, change, now = new Date()) {
  if (change.start === undefined || change.due !== undefined || !task.due) return null;
  const after = { ...task, ...change };
  const box = boxOf(after, now);
  if (!box || box === boxOf({ ...after, due: null }, now)) return null;
  const day = after.start?.date ?? null;
  const time = String(task.due).includes('T') ? new Date(task.due) : null;
  const due = !day ? null : time ? new Date(`${day}T${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}:00`).toISOString() : day;
  return { text: `Срок ${dueDay(task).slice(5).split('-').reverse().join('.')}: задача осталась в «${boxTitle(box)}»`, label: due ? 'Перенести срок' : 'Убрать срок', due };
}
