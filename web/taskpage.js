// The «Задача» page of the card — Doit.im's task page (owner, 2026-12-02: «карточка задачи как она есть в Doit.im»): the
// description as plain text, the subtasks with «Добавить подзадачу», then what Stream adds, and the foot — the estimate
// and the bin. The fields of the task are not here: the line in the screen's header shows them and ✎ by the title opens
// the editor (taskeditor.js); «В проект» is gone from the page (owner, 2026-12-06), «Сделать проектом» stays in «Ещё».

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// → the page node. `subtasks` — the checklist block or null, `contacts` — the call and map chips or null, `foot` — the
// estimate row, `rest` — Stream's own.
export function taskPage(task, { subtasks = null, contacts = null, foot = null, rest = [] }) {
  const page = element('div', 'task-page');
  if (task.note) page.append(element('p', 'task-page-note', task.note));
  if (contacts) page.append(contacts);
  if (subtasks) page.append(subtasks);
  if (rest.length) page.append(element('hr', 'task-page-rule'), ...rest);
  if (foot) page.append(foot);
  return page;
}
