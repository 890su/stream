// «+ Задача» on the task lists (review docs/reviews/2026-12-01-mobile-ui-review.md step 5, A-6): a round button at the
// bottom right of «Задачи» opens a sheet — the title and a box (Входящие · Сегодня · Завтра · Следующие ·
// Когда-нибудь), the box of the open list chosen; in a project's list the task goes into that project. The task is
// mine (author, responsible, executor). `addFields(box, now)` is pure — tested in node.
import { boxChange } from './boxes.js';
import { icon } from './icons.js';

export const ADD_BOXES = [
  { id: 'inbox', title: 'Входящие', icon: 'inbox' },
  { id: 'today', title: 'Сегодня', icon: 'star' },
  { id: 'tomorrow', title: 'Завтра', icon: 'sunrise' },
  { id: 'next', title: 'Следующие', icon: 'next' },
  { id: 'someday', title: 'Когда-нибудь', icon: 'cloud' },
];

// The box a new task goes to from the open list: that box when it is one of ADD_BOXES, a project's list — «Следующие»,
// anything else — «Входящие».
export function defaultBox(view) {
  if (ADD_BOXES.some((box) => box.id === view?.box)) return view.box;
  if (view?.box === 'scheduled') return 'tomorrow';
  if (view?.where?.project) return 'next';
  return 'inbox';
}

// The `task_change` create fields of a new task of mine in `box`.
export function addFields(title, box, { now = new Date(), project = null } = {}) {
  const fields = { op: 'create', title, status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] },
    ...boxChange({ status: 'todo' }, box, { now, time: null }), ...(project ? { project } : {}) };
  if (!fields.start) delete fields.start;
  return fields;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// deps: { view() → the task view, project() → the open project or null, save(fields) → Promise, notify(text) }
export function setupTaskAdd(deps) {
  const fab = element('button', 'task-add-fab');
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Новая задача');
  fab.append(element('span', 'task-add-plus', '+'), element('span', 'task-add-label', 'Задача'));
  document.querySelector('#messages').append(fab);

  const dialog = element('dialog', 'sheet task-add-sheet');
  dialog.setAttribute('aria-labelledby', 'task-add-heading');
  const form = element('form', 'sheet-body task-add-form');
  form.method = 'dialog';
  const heading = element('h2', 'task-add-heading', 'Новая задача');
  heading.id = 'task-add-heading';
  const input = element('input', 'details-input task-add-title');
  input.placeholder = 'Что сделать';
  input.maxLength = 120;
  input.setAttribute('aria-label', 'Название задачи');
  input.enterKeyHint = 'done';
  const where = element('p', 'hint task-add-where');
  const boxes = element('div', 'chips task-add-boxes');
  boxes.setAttribute('role', 'radiogroup');
  boxes.setAttribute('aria-label', 'Куда');
  const actions = element('div', 'dialog-actions');
  const cancel = element('button', 'link-button', 'Отмена');
  cancel.type = 'button';
  const create = element('button', 'primary', 'Создать');
  create.type = 'submit';
  actions.append(cancel, create);
  form.append(heading, input, boxes, where, actions);
  dialog.append(form);
  document.body.append(dialog);

  let chosen = 'inbox';
  const drawBoxes = () => {
    boxes.replaceChildren(...ADD_BOXES.map((box) => {
      const chip = element('button', `chip ${box.id === chosen ? 'on' : 'suggest'}`);
      chip.type = 'button';
      chip.setAttribute('role', 'radio');
      chip.setAttribute('aria-checked', String(box.id === chosen));
      chip.append(icon(box.icon, 'chip-icon'), box.title);
      chip.onclick = () => { chosen = box.id; drawBoxes(); input.focus(); };
      return chip;
    }));
  };

  fab.onclick = () => {
    chosen = defaultBox(deps.view());
    const project = deps.project();
    where.textContent = project ? `В проект «${project.title}»` : '';
    where.hidden = !project;
    input.value = '';
    drawBoxes();
    dialog.showModal();
    input.focus();
  };
  cancel.onclick = () => dialog.close();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const title = input.value.trim().replace(/\s+/g, ' ');
    if (!title) { input.focus(); return; }
    const project = deps.project();
    dialog.close();
    try {
      await deps.save(addFields(title, chosen, { project: project?.id ?? null }));
      deps.notify(`Задача добавлена: ${ADD_BOXES.find((box) => box.id === chosen).title}`);
    } catch (error) { deps.notify(error.message); }
  };
}
