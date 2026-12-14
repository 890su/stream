// Late-bound entry points to the task moves (taskmovewire.js sets them once the app is up): the action bar's «Ещё»
// level and the sheet a long press opens reach «Переместить…», «Сделать проектом» and «Выбрать несколько» through here,
// without importing the sheet and the queue themselves. A missing handler hides its item.
export const taskMoves = { move: null, project: null, select: null };
export const setTaskMoves = (handlers) => Object.assign(taskMoves, handlers);

// The items of a task's «Ещё» level that move it: [{ id: 'move' | 'project' | 'select', label }]; none for a closed task.
export function moveActions(task, handlers = taskMoves) {
  if (['done', 'cancelled'].includes(task.status)) return [];
  return [
    ...(handlers.move ? [{ id: 'move', label: 'Переместить…' }] : []),
    ...(handlers.project && !task.given ? [{ id: 'project', label: 'Сделать проектом' }] : []),
    ...(handlers.select ? [{ id: 'select', label: 'Выбрать несколько' }] : []),
  ];
}
