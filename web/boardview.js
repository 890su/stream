// A project as a board (task views design §5; second version — board design 2026-12-15, stage 1): its columns side by side
// (boardcols.js), a card of its own (boardcard.js), a head with one «⋯» (boardhead.js). A card moves by a drag (the ⠿ handle,
// on a touch screen the «Готово» mark) or by «В колонку…» under its ⋯; a move into «Готово» is the same as «Готово», with
// the report. «+ Задача» adds in a row (Enter keeps the field open, it survives the redraw a new task brings); a board
// without sections offers «Сделать · В работе · Проверить». A phone pages the columns and has their tabs on top.
// Statuses or sections — the list view switch of the head (listswitch.js).
import { boardColumns, columnMove, columnOf, sectionsAfter, STARTER_COLUMNS } from './boardcols.js';
import { boardCard } from './boardcard.js';
import { columnHead, foldedColumn, columnFolded, setFolded } from './boardhead.js';
import { byOrder, reorder } from './taskorder.js';
import { inlineForm } from './projectview.js';
import { popMenu } from './popmenu.js';
import { icon } from './icons.js';

// The field «+ Задача» open in a column, kept over redraws: { project, column, top }.
let adding = null;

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

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ctx: { project, tasks (the project's), columns ('sections' | 'status'), now, viewsOf, onOpen, quick, current() — the
// task in work, actions (projectActions: saveProject, addTask), notify, onClosed(task) — the report offer, redraw }.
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

  // Every card of a column into another one; what needs a step of its own (⚡, «Готово», a rule of a given task) stays.
  const moveAll = (column, id) => {
    const target = list.find((item) => item.id === id);
    const parts = [];
    let kept = 0;
    for (const task of column.tasks) {
      const step = columnMove(task, id, project, columns);
      if (step?.change) parts.push({ id: task.id, change: { op: 'update', ...step.change } });
      else if (step) kept += 1;
    }
    if (parts.length) quick?.many(parts, byId, `${parts.length} → «${target?.title ?? ''}»${kept ? `, ${kept} остались` : ''}`);
    else if (kept) notify('Эти задачи переносятся по одной');
  };

  const card = (task, column) => {
    const item = boardCard(task, ctx.viewsOf(task), { onOpen: ctx.onOpen, quick, group: column.id, now,
      onDrop: (drop) => move(task, drop.group ?? column.id, drop.target ?? null, drop.place) });
    const more = button('icon-button board-move', '', (event) => popMenu(event.currentTarget, list.filter((other) => other.id !== columnOf(task, project, columns))
      .map((other) => ({ icon: other.kind === 'done' ? 'check' : 'board', label: other.title, hint: 'в колонку', run: () => move(task, other.id) }))), `В колонку…: ${task.title}`);
    more.append(icon('more'));
    item.append(more);
    return item;
  };

  const addsTo = (column) => (column.kind === 'section' || column.id === 'col:status:todo') && actions?.addTask;
  const addForm = (column, top) => {
    const section = column.kind === 'section' && column.key !== 'loose' ? column.key : null;
    const typed = adding?.project === project.id && adding.column === column.id && adding.top === top ? adding.value ?? '' : '';
    adding = { project: project.id, column: column.id, top, value: typed };
    // On top: an order before every card of the column (a card without an order stands after numbered ones).
    const extra = () => (top ? { order: Math.min(0, ...column.tasks.map((task) => task.order).filter((order) => typeof order === 'number')) - 1 } : {});
    const form = inlineForm(`Задача в «${column.title}»`, (name) => { if (adding) adding.value = ''; actions.addTask(name, section, extra()); }, { value: typed, keep: true, onClose: () => { adding = null; } });
    form.classList.add('board-add-form');
    form.querySelector('input')?.addEventListener('input', (event) => { if (adding) adding.value = event.target.value; });
    return form;
  };
  const isAdding = (column, top) => adding?.project === project.id && adding.column === column.id && adding.top === top;

  const board = element('div', `board board-${columns}`);
  board.setAttribute('role', 'list');
  const boxes = [];
  for (const column of list) {
    const count = column.tasks.length;
    const section = column.kind === 'section' && column.key !== 'loose' ? project.sections.find((item) => item.id === column.key) : null;
    const folded = columnFolded(project.id, column);
    const box = element('section', `board-col board-${column.kind}${count ? '' : ' board-empty'}${folded ? ' folded' : ''}`);
    if (section?.color) box.dataset.color = section.color;
    box.dataset.dropGroup = column.id; // an empty or folded column takes a card too (taskdrag.js)
    box.dataset.column = column.id;
    box.setAttribute('role', 'listitem');
    box.setAttribute('aria-label', `${column.title}: ${count}`);
    boxes.push({ column, box, count });
    if (section) dropColumnBefore(box, section.id, (id, before) => saveSections(sectionsAfter(project.sections, { place: { id, before } })));
    if (folded) {
      box.append(foldedColumn(column, count, () => { setFolded(project.id, column, false); ctx.redraw?.(); }));
      board.append(box);
      continue;
    }
    const rename = () => {
      const form = inlineForm('Название колонки', (name) => saveSections(sectionsAfter(project.sections, { rename: { id: section.id, title: name } })), { value: section.title, max: 60 });
      box.querySelector('.board-col-head')?.after(form);
    };
    box.append(columnHead({ project, column, columns: list, section, count,
      onFold: () => { setFolded(project.id, column, true); ctx.redraw?.(); },
      onRename: rename,
      onColor: (id) => saveSections(sectionsAfter(project.sections, { color: { id: section.id, color: id } })),
      onMove: (step) => saveSections(sectionsAfter(project.sections, { move: { id: section.id, step } })),
      onMoveAll: (id) => moveAll(column, id),
      onRemove: () => saveSections(sectionsAfter(project.sections, { remove: section.id }), count ? `Колонка «${section.title}» убрана, задачи — в «Без раздела»` : `Колонка «${section.title}» убрана`),
      onAddTop: addsTo(column) ? () => { adding = { project: project.id, column: column.id, top: true }; ctx.redraw?.(); } : null,
      onDropBefore: section ? true : null }));
    const cards = element('div', 'board-cards');
    if (addsTo(column) && isAdding(column, true)) cards.append(addForm(column, true));
    for (const task of column.kind === 'done' ? column.tasks : byOrder(column.tasks)) cards.append(card(task, column));
    box.append(cards);
    if (addsTo(column)) {
      if (isAdding(column, false)) box.append(addForm(column, false));
      else {
        const add = button('link-button board-add', '', () => add.replaceWith(addForm(column, false)));
        add.append(icon('plus'), document.createTextNode(' Задача'));
        box.append(add);
      }
    }
    board.append(box);
  }
  if (columns === 'sections' && project.sections.length) {
    const more = element('div', 'board-col board-new');
    const add = button('link-button board-add', '', () => add.replaceWith(inlineForm('Название колонки', (name) => saveSections(sectionsAfter(project.sections, { add: name })), { max: 60, keep: true })));
    add.append(icon('plus'), document.createTextNode(' Колонка'));
    more.append(add);
    dropColumnBefore(more, null, (id) => saveSections(sectionsAfter(project.sections, { place: { id, before: null } })));
    board.append(more);
  }
  nodes.push(columnTabs(board, boxes), board);
  return nodes;
}

// A section's head dropped on a column: the section goes before it (`before` null — last).
function dropColumnBefore(box, before, onPlace) {
  const carries = (event) => Array.from(event.dataTransfer?.types ?? []).includes('text/x-board-col');
  box.addEventListener('dragover', (event) => { if (!carries(event)) return; event.preventDefault(); box.classList.add('col-drop'); });
  box.addEventListener('dragleave', () => box.classList.remove('col-drop'));
  box.addEventListener('drop', (event) => {
    if (!carries(event)) return;
    event.preventDefault();
    box.classList.remove('col-drop');
    const id = event.dataTransfer.getData('text/x-board-col');
    if (id && id !== before) onPlace(id, before);
  });
}

// The tabs of a phone: a column's title and count; a tap pages to it, paging marks the tab of the column in sight.
function columnTabs(board, boxes) {
  const tabs = element('div', 'board-tabs');
  tabs.setAttribute('role', 'tablist');
  const buttons = boxes.map(({ column, box, count }) => {
    const tab = button('board-tab', '', () => box.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', inline: 'start', block: 'nearest' }));
    tab.setAttribute('role', 'tab');
    tab.append(element('span', 'board-tab-title', column.title), element('span', 'board-tab-count', String(count)));
    if (box.dataset.color) tab.dataset.color = box.dataset.color;
    return tab;
  });
  tabs.append(...buttons);
  const mark = () => {
    const left = board.getBoundingClientRect().left;
    let best = 0;
    boxes.forEach(({ box }, index) => { if (Math.abs(box.getBoundingClientRect().left - left) < Math.abs(boxes[best].box.getBoundingClientRect().left - left)) best = index; });
    buttons.forEach((tab, index) => tab.setAttribute('aria-selected', String(index === best)));
    buttons[best]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  let frame = 0;
  board.addEventListener('scroll', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(mark); }, { passive: true });
  buttons[0]?.setAttribute('aria-selected', 'true');
  return tabs;
}
