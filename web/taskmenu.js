// ⋯ of a task's page — the one menu of what is not a field (owner, 2026-12-24: the actions stood in five places). `taskMenuItems` is
// pure (tested in node): a handler left out leaves its row out.
import { isOpen } from './taskfold.js';

// → [{ id, icon, label, hint?, run }]
export function taskMenuItems(task, run = {}) {
  const open = isOpen(task) && !task.filed;
  const mine = !task.given;
  const item = (id, icon, label, hint) => (run[id] ? [{ id, icon, label, ...(hint ? { hint } : {}), run: run[id] }] : []);
  if (!open) {
    return [
      ...(task.trashed ? item('restore', 'undo', 'Восстановить из корзины') : item('reopen', 'undo', 'Вернуть в работу')),
      ...(task.status === 'done' && mine ? item('report', 'edit', task.report ? 'Изменить отчёт' : 'Написать отчёт') : []),
      ...item('link', 'link', 'Связать…', 'заметка'),
      ...(mine && !task.trashed && !task.filed ? item('trash', 'trash', 'Удалить', 'в корзину, можно вернуть') : []),
    ];
  }
  return [
    ...(task.status === 'inbox' ? item('accept', 'check', 'Принять') : []),
    ...(task.status === 'waiting' || task.afterTask ? item('resume', 'undo', 'Больше не жду') : item('wait', 'hourglass', 'Жду…', 'человека или другую задачу')),
    ...(mine ? item('kind', 'sort', `Вид: ${task.kindNow?.title ?? 'Дело'}…`, 'этапы и что записать') : []),
    ...item('move', 'next', 'Переместить…', 'ящик, проект, цель'),
    ...item('out', 'up', 'Сделать отдельной задачей', 'записи, отчёт и люди остаются с ней'),
    ...item('nest', 'into', 'Вложить в другую задачу'),
    ...(mine ? item('project', 'folder', 'Превратить в проект', 'подзадачи станут задачами') : []),
    ...(mine ? item('link', 'link', 'Связать…', 'люди, заметки') : []),
    ...(task.messages?.length ? item('recheck', 'sparkle', 'Сверить с перепиской') : []),
    ...item('edit', 'edit', 'Все поля сразу'),
    ...(mine ? item('cancel', 'cross', 'Отменить…', 'с причиной') : []),
    ...(mine ? item('trash', 'trash', 'Удалить', 'в корзину, можно вернуть') : []),
  ];
}
