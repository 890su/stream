// The «Задача» page of the card — Doit.im's task page (owner, 2026-12-02: «карточка задачи как она есть в Doit.im»): the
// description as plain text, the subtasks with «Добавить подзадачу», the two buttons «В проект» (Doit's «Convert to
// project») and «Изменить» (its «Edit»), then what Stream adds, and the foot — the estimate and the bin. The fields of the
// task are not here: the line in the screen's header shows them and «Изменить» opens the editor (taskeditor.js).
import { isOpen } from './taskfold.js';
import { icon } from './icons.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function pageButton(name, text, onClick) {
  const node = element('button', 'page-button');
  node.type = 'button';
  node.onclick = onClick;
  node.append(icon(name, 'ui-icon'), element('span', '', text));
  return node;
}

// → the page node. `subtasks` — the checklist block or null, `contacts` — the call and map chips or null, `onEdit()` opens
// the editor, `onProject()` (null — no button) makes the task a project, `foot` — the estimate row, `rest` — Stream's own.
export function taskPage(task, { subtasks = null, contacts = null, onEdit = null, onProject = null, foot = null, rest = [] }) {
  const page = element('div', 'task-page');
  if (task.note) page.append(element('p', 'task-page-note', task.note));
  if (contacts) page.append(contacts);
  if (subtasks) page.append(subtasks);
  const actions = element('div', 'task-page-actions');
  if (onProject && isOpen(task)) actions.append(pageButton('folder', 'В проект', onProject));
  if (onEdit) actions.append(pageButton('edit', 'Изменить', onEdit));
  if (actions.childNodes.length) page.append(actions);
  if (rest.length) page.append(element('hr', 'task-page-rule'), ...rest);
  if (foot) page.append(foot);
  return page;
}
