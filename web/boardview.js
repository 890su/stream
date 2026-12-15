// A project as a board (task views design §5, stage 3): its columns side by side (boardcols.js), a card is the list's
// row without the swipes, so a phone pages the columns by a swipe. A card moves by a drag (the ⠿ handle, on a touch
// screen the «Готово» mark) or by «В колонку…» under its ⋯; a move into «Готово» is the same as «Готово», with the
// report. A section column is renamed, moved and removed in its head, «+ Колонка» adds one; a board without sections
// offers «Сделать · В работе · Проверить». Statuses or sections — the list view switch of the head (listswitch.js).
import { boardColumns, columnMove, columnOf, sectionsAfter, STARTER_COLUMNS } from './boardcols.js';
import { taskRow } from './tasklist.js';
import { byOrder, reorder } from './taskorder.js';
import { inlineForm } from './projectview.js';
import { popMenu } from './popmenu.js';
import { icon } from './icons.js';

const shownDone = new Set(); // projects whose «Готово» is unfolded, while the app is open

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) { node.title = label; node.setAttribute('aria-label', label); }
  return node;
}

// ctx: { project, tasks (the project's), columns ('sections' | 'status'), now, viewsOf, onOpen, quick, current() — the
// task in work, actions (projectActions: saveProject, addTask), notify, onClosed(task) — the report offer }.
export function boardNodes(ctx) {
  const { project, columns = 'sections', now = new Date(), quick, actions, notify = () => {} } = ctx;
  const byId = new Map(ctx.tasks.map((task) => [task.id, task]));
  const list = boardColumns(project, ctx.tasks, { columns, now });
  const nodes = [];
  const saveSections = (next, message) => {
    const before = project.sections;
    actions?.saveProject({ sections: next });
    if (message) notify(message, { label: 'Вернуть', run: () => actions?.saveProject({ sections: before }) });
  };

  if (columns === 'sections' && !project.sections.length) {
    const start = element('div', 'board-start');
    start.append(element('p', 'details-meta', 'Колонки доски — разделы проекта. Начать с готовых или со своей колонки.'),
      button('chip suggest', STARTER_COLUMNS.join(' · '), () => saveSections(sectionsAfter([], { add: STARTER_COLUMNS }))),
      button('link-button', '+ Своя колонка', () => start.append(inlineForm('Название колонки', (title) => saveSections(sectionsAfter([], { add: title })), { max: 60 }))));
    nodes.push(start);
  }

  // Where a card goes: a column, after a card or at the end; the order inside the column is kept by hand.
  const move = (task, id, target = null, place = 'after') => {
    const step = columnMove(task, id, project, columns);
    if (step?.error) { notify(step.error); return; }
    if (step?.done) { quick?.done(task); ctx.onClosed?.(task); return; }
    if (step?.start) { quick?.start(task, ctx.current?.()); return; }
    const column = list.find((item) => item.id === id);
    const rows = byOrder(column?.tasks ?? []);
    const orders = id === 'col:done' ? [] : reorder(step ? [...rows, task] : rows, task.id, target, place);
    const parts = orders.map(({ id: taskId, order }) => ({ id: taskId, change: { op: 'update', order, ...(taskId === task.id && step ? step.change : {}) } }));
    if (step && !parts.some((item) => item.id === task.id)) parts.push({ id: task.id, change: { op: 'update', ...step.change } });
    if (parts.length) quick?.many(parts, byId, step ? `«${task.title}» — ${column?.title ?? ''}` : 'Порядок изменён');
  };

  const card = (task, column) => {
    const item = taskRow(task, ctx.viewsOf(task), { onOpen: ctx.onOpen, showAssignee: true, showProject: false, quick, group: column.id, board: true,
      onDrop: (drop) => move(task, drop.group ?? column.id, drop.target ?? null, drop.place) });
    item.classList.add('board-card');
    const more = button('icon-button board-move', '', (event) => popMenu(event.currentTarget, list.filter((other) => other.id !== columnOf(task, project, columns))
      .map((other) => ({ icon: other.kind === 'done' ? 'check' : 'board', label: other.title, hint: 'в колонку', run: () => move(task, other.id) }))), `В колонку…: ${task.title}`);
    more.append(icon('more'));
    item.append(more);
    return item;
  };

  const board = element('div', `board board-${columns}`);
  board.setAttribute('role', 'list');
  for (const column of list) {
    const box = element('section', `board-col board-${column.kind}${column.tasks.length ? '' : ' empty'}`);
    box.dataset.dropGroup = column.id; // an empty column takes a card too (taskdrag.js)
    box.setAttribute('role', 'listitem');
    const head = element('div', 'board-col-head');
    const folded = column.kind === 'done' && !shownDone.has(project.id);
    const title = column.kind === 'done'
      ? button('link-button board-col-title', `${column.title} · ${column.tasks.length} ${folded ? '▸' : '▾'}`, () => { if (shownDone.has(project.id)) shownDone.delete(project.id); else shownDone.add(project.id); ctx.redraw?.(); })
      : element('span', 'board-col-title', `${column.title} · ${column.tasks.length}`);
    head.append(title);
    const section = column.kind === 'section' && column.key !== 'loose' ? project.sections.find((item) => item.id === column.key) : null;
    if (section) {
      const at = project.sections.indexOf(section);
      const tools = element('span', 'board-col-tools');
      tools.append(button('icon-button', '✎', () => head.after(inlineForm('Название колонки', (name) => saveSections(sectionsAfter(project.sections, { rename: { id: section.id, title: name } })), { value: section.title, max: 60 })), `Переименовать «${section.title}»`));
      if (at > 0) tools.append(button('icon-button', '‹', () => saveSections(sectionsAfter(project.sections, { move: { id: section.id, step: -1 } })), `Левее: «${section.title}»`));
      if (at < project.sections.length - 1) tools.append(button('icon-button', '›', () => saveSections(sectionsAfter(project.sections, { move: { id: section.id, step: 1 } })), `Правее: «${section.title}»`));
      tools.append(button('icon-button', '×', () => saveSections(sectionsAfter(project.sections, { remove: section.id }),
        column.tasks.length ? `Колонка «${section.title}» убрана, задачи — в «Без раздела»` : `Колонка «${section.title}» убрана`), `Убрать колонку «${section.title}»`));
      head.append(tools);
    }
    box.append(head);
    if (!folded) for (const task of column.kind === 'done' ? column.tasks : byOrder(column.tasks)) box.append(card(task, column));
    const adds = column.kind === 'section' || column.id === 'col:status:todo';
    if (adds && actions?.addTask) {
      const add = button('link-button board-add', '+ Задача', () => add.replaceWith(inlineForm(`Задача в «${column.title}»`, (name) => actions.addTask(name, column.kind === 'section' && column.key !== 'loose' ? column.key : null))));
      box.append(add);
    }
    board.append(box);
  }
  if (columns === 'sections' && project.sections.length) {
    const more = element('div', 'board-col board-new');
    const add = button('link-button board-add', '+ Колонка', () => add.replaceWith(inlineForm('Название колонки', (name) => saveSections(sectionsAfter(project.sections, { add: name })), { max: 60 })));
    more.append(add);
    board.append(more);
  }
  nodes.push(board);
  return nodes;
}
