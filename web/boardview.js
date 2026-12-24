// A project as a board (task views design §5; second version — board design 2026-12-15): its columns side by side
// (boardcols.js; by a field — boardgroups.js), a card of its own (boardcard.js), a head with one «⋯» (boardhead.js),
// «Вид» over it (boardviewpanel.js) and, when chosen, lanes across the columns. A card moves by a drag (the ⠿ handle, on
// a touch screen the «Готово» mark) or by «В колонку…» under its ⋯; a move into «Готово» is the same as «Готово», with
// the report; a move into another lane changes the lane's field too. «+ Задача» adds in a row (Enter keeps the field
// open, it survives the redraw a new task brings) with the column's and lane's values. A phone pages the columns and
// has their tabs on top.
import { stageChange } from './kinds.js';
import { boardColumns, columnMove, columnOf, sectionsAfter, STARTER_COLUMNS } from './boardcols.js';
import { lanesOf, keyOf, fieldMove, cellId, splitCell } from './boardgroups.js';
import { boardCard } from './boardcard.js';
import { columnHead, foldedColumn, columnFolded, setFolded } from './boardhead.js';
import { boardViewBar } from './boardviewpanel.js';
import { filterOf, setFilter, passes, filterChoices, filterBar, isEmpty, filterShown } from './boardfilter.js';
import { bindBoardKeys } from './boardkeys.js';
import { bindBoardSwipe, bindBoardPan } from './boardswipe.js';
import { byOrder, reorder } from './taskorder.js';
import { inlineForm } from './projectview.js';
import { popMenu } from './popmenu.js';
import { icon } from './icons.js';

// The field «+ Задача» open in a cell, kept over redraws: { project, cell, top, value }.
let adding = null;
// The card to focus after redraws (a move by keys: the save and the server's answer each redraw), for 2 s, and
// whether the board's search had the focus.
let focusTask = null; // { id, until }
let searching = false;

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
const FIELD_KINDS = new Set(['people', 'priority', 'due']);

// ctx: { project, tasks (the project's), shown (listView: columns, lanes, fields, doneDays), now, viewsOf, onOpen,
// quick, current() — the task in work, actions (projectActions: saveProject, addTask), notify, onClosed(task) — the
// report offer, onBoardView(fields) — a view_change, redraw }.
export function boardNodes(ctx) {
  const { project, now = new Date(), quick, actions, notify = () => {} } = ctx;
  const shown = ctx.shown ?? { id: `project:${project.id}`, columns: ctx.columns ?? 'sections', lanes: 'none', fields: null, doneDays: 30 };
  const columns = shown.columns;
  const lanes = shown.lanes ?? 'none';
  const fields = shown.fields ? new Set(shown.fields) : null;
  const byId = new Map(ctx.tasks.map((task) => [task.id, task]));
  const list = boardColumns(project, ctx.tasks, { columns, now, doneDays: shown.doneDays ?? 30, viewsOf: ctx.viewsOf });
  const laneList = lanesOf(lanes, list.flatMap((column) => column.tasks), { viewsOf: ctx.viewsOf });
  const nodes = [];
  const look = ctx.onBoardView ? boardViewBar(shown, { onChange: ctx.onBoardView, redraw: ctx.redraw }) : null;
  if (look) nodes.push(look);
  // The filter (boardfilter.js): what does not match is hidden, the heads keep the real counts.
  const filter = filterOf(project.id);
  const open = list.filter((column) => column.kind !== 'done').flatMap((column) => column.tasks);
  const fits = (task) => passes(task, filter, now);
  if (filterShown(project.id)) nodes.push(filterBar(filter, filterChoices(open, ctx.viewsOf), { shown: open.filter(fits).length, total: open.length,
    onChange: (change) => { setFilter(project.id, change); ctx.redraw?.(); } }));
  const limits = shown.limits ?? {};
  const setLimit = (column, value) => {
    const next = { ...limits };
    if (value > 0) next[column.id] = Math.min(99, value); else delete next[column.id];
    ctx.onBoardView?.({ limits: next });
  };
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

  const inLane = (tasks, laneKey) => (lanes === 'none' ? tasks : tasks.filter((task) => keyOf(task, lanes, now) === laneKey));
  const shownIn = (tasks, laneKey) => (isEmpty(filter) ? inLane(tasks, laneKey) : inLane(tasks, laneKey).filter(fits));

  // Where a card goes: a cell (a column, in a lane), after a card or at the end; the order inside is kept by hand.
  const move = (task, group, target = null, place = 'after') => {
    const { column: id, lane } = splitCell(group);
    const step = columnMove(task, id, project, columns, now);
    if (step?.error) { notify(step.error); return; }
    const across = lane !== null && lanes !== 'none' && id !== 'col:done' ? fieldMove(task, lanes, lane, now) : null;
    if (across?.error) { notify(across.error); return; }
    if (step?.done) { quick?.done(task); ctx.onClosed?.(task); return; }
    if (step?.stage) { quick?.stage(task, step.stage, ctx.current?.(), across?.change ?? {}); return; }
    if (step?.start) { // ⚡ keeps its rule (the task in work before pauses); the lane's field goes first
      if (across) quick?.many([{ id: task.id, change: { op: 'update', ...across.change } }], byId, `«${task.title}» — ${laneList.find((item) => item.key === lane)?.title ?? ''}`);
      quick?.start(task, ctx.current?.());
      return;
    }
    const change = { ...(step?.change ?? {}), ...(across?.change ?? {}) };
    const moved = Object.keys(change).length > 0;
    const column = list.find((item) => item.id === id);
    const rows = byOrder(inLane(column?.tasks ?? [], lane ?? ''));
    const orders = id === 'col:done' ? [] : reorder(moved ? [...rows, task] : rows, task.id, target, place);
    const parts = orders.map(({ id: taskId, order }) => ({ id: taskId, change: { op: 'update', order, ...(taskId === task.id ? change : {}) } }));
    if (moved && !parts.some((item) => item.id === task.id)) parts.push({ id: task.id, change: { op: 'update', ...change } });
    const laneTitle = across ? laneList.find((item) => item.key === lane)?.title : null;
    if (parts.length) quick?.many(parts, byId, moved ? `«${task.title}» — ${[column?.title, laneTitle].filter(Boolean).join(' · ')}` : 'Порядок изменён');
  };

  // Every card of a column into another one; what needs a step of its own (⚡, «Готово», a rule of a given task) stays.
  const moveAll = (column, id) => {
    const target = list.find((item) => item.id === id);
    const parts = [];
    let kept = 0;
    for (const task of column.tasks) {
      const step = columnMove(task, id, project, columns, now);
      if (step?.stage && step.stage.base !== 'doing') parts.push({ id: task.id, change: { op: 'update', ...stageChange(task, step.stage) } });
      else if (step?.change) parts.push({ id: task.id, change: { op: 'update', ...step.change } });
      else if (step) kept += 1;
    }
    if (parts.length) quick?.many(parts, byId, `${parts.length} → «${target?.title ?? ''}»${kept ? `, ${kept} остались` : ''}`);
    else if (kept) notify('Эти задачи переносятся по одной');
  };

  const card = (task, group) => {
    const item = boardCard(task, ctx.viewsOf(task), { onOpen: ctx.onOpen, quick, group, now, fields, staleDays: shown.staleDays ?? 14,
      onDrop: (drop) => { if ((drop.box || drop.project || drop.goal) && ctx.onPanelDrop?.(task, drop)) return; if (drop.box || drop.project || drop.goal) return; move(task, drop.group ?? group, drop.target ?? null, drop.place); } });
    const more = button('icon-button board-move', '', (event) => popMenu(event.currentTarget, list.filter((other) => other.id !== columnOf(task, project, columns, now))
      .map((other) => ({ icon: other.kind === 'done' ? 'check' : 'board', label: other.title, hint: 'в колонку', run: () => move(task, cellId(other.id, keyOf(task, lanes, now), lanes)) }))), `В колонку…: ${task.title}`);
    more.append(icon('forward'));
    item.append(more);
    return item;
  };

  // A new task takes the column's value (a section, who does it, a priority, a due) and the lane's.
  const addsTo = (column) => Boolean(actions?.addTask) && (column.kind === 'section' || column.id === 'col:status:todo' || (column.kind === 'stage' && project.kindNow?.stages?.[0]?.id === column.key) || (FIELD_KINDS.has(column.kind) && column.key !== 'overdue'));
  const valuesOf = (column, laneKey) => {
    const blank = { roles: { executors: ['me'] }, priority: 0 };
    const own = FIELD_KINDS.has(column.kind) ? fieldMove(blank, column.kind, column.key, now)?.change ?? {} : {};
    const across = lanes !== 'none' ? fieldMove(blank, lanes, laneKey, now)?.change ?? {} : {};
    const values = { ...own, ...across };
    if (values.roles) values.roles = { author: 'me', responsible: 'me', ...values.roles };
    return values;
  };
  const addForm = (column, laneKey, top) => {
    const cell = cellId(column.id, laneKey, lanes);
    const section = column.kind === 'section' && column.key !== 'loose' ? column.key : null;
    const typed = adding?.project === project.id && adding.cell === cell && adding.top === top ? adding.value ?? '' : '';
    adding = { project: project.id, cell, top, value: typed };
    // On top: an order before every card of the cell (a card without an order stands after numbered ones).
    const extra = () => ({ ...valuesOf(column, laneKey), ...(top ? { order: Math.min(0, ...inLane(column.tasks, laneKey).map((task) => task.order).filter((order) => typeof order === 'number')) - 1 } : {}) });
    const form = inlineForm(`Задача в «${column.title}»`, (name) => { if (adding) adding.value = ''; actions.addTask(name, section, extra()); }, { value: typed, keep: true, onClose: () => { adding = null; } });
    form.classList.add('board-add-form');
    form.querySelector('input')?.addEventListener('input', (event) => { if (adding) adding.value = event.target.value; });
    return form;
  };
  const isAdding = (column, laneKey, top) => adding?.project === project.id && adding.cell === cellId(column.id, laneKey, lanes) && adding.top === top;

  // The cards of a column in a lane, with «+ Задача» under them.
  const fillCell = (box, column, laneKey) => {
    const group = cellId(column.id, laneKey, lanes);
    box.dataset.dropGroup = group; // an empty or folded cell takes a card too (taskdrag.js)
    const cards = element('div', 'board-cards');
    if (addsTo(column) && isAdding(column, laneKey, true)) cards.append(addForm(column, laneKey, true));
    const tasks = shownIn(column.tasks, laneKey);
    for (const task of column.kind === 'done' ? tasks : byOrder(tasks)) cards.append(card(task, group));
    box.append(cards);
    if (!addsTo(column)) return;
    if (isAdding(column, laneKey, false)) box.append(addForm(column, laneKey, false));
    else {
      const add = button('link-button board-add', '', () => add.replaceWith(addForm(column, laneKey, false)));
      add.append(icon('plus'), document.createTextNode(' Задача'));
      box.append(add);
    }
  };

  // The head of a column (or its folded strip) into `box`.
  const headInto = (box, column, section, folded) => {
    const count = column.tasks.length;
    if (folded) { box.append(foldedColumn(column, count, () => { setFolded(project.id, column, false); ctx.redraw?.(); })); return; }
    const rename = () => {
      const form = inlineForm('Название колонки', (name) => saveSections(sectionsAfter(project.sections, { rename: { id: section.id, title: name } })), { value: section.title, max: 60 });
      box.querySelector('.board-col-head')?.after(form);
    };
    const limit = column.kind !== 'done' ? limits[column.id] ?? null : null;
    if (limit && count > limit) box.classList.add('over');
    box.append(columnHead({ project, column, columns: list, section, count, limit,
      onLimit: column.kind !== 'done' && ctx.onBoardView ? () => {
        const form = inlineForm('Лимит задач (пусто — без лимита)', (text) => setLimit(column, Number.parseInt(text, 10) || 0), { value: limit ? String(limit) : '', max: 2 });
        const input = form.querySelector('input');
        input.inputMode = 'numeric';
        form.onsubmit = (event) => { event.preventDefault(); form.remove(); setLimit(column, Number.parseInt(input.value, 10) || 0); };
        box.querySelector('.board-col-head')?.after(form);
      } : null,
      onFold: () => { setFolded(project.id, column, true); ctx.redraw?.(); },
      onRename: rename,
      onColor: (id) => saveSections(sectionsAfter(project.sections, { color: { id: section.id, color: id } })),
      onMove: (step) => saveSections(sectionsAfter(project.sections, { move: { id: section.id, step } })),
      onMoveAll: (id) => moveAll(column, id),
      onRemove: () => saveSections(sectionsAfter(project.sections, { remove: section.id }), count ? `Колонка «${section.title}» убрана, задачи — в «Без раздела»` : `Колонка «${section.title}» убрана`),
      onAddTop: addsTo(column) && lanes === 'none' ? () => { adding = { project: project.id, cell: column.id, top: true, value: '' }; ctx.redraw?.(); } : null,
      onDropBefore: section ? true : null }));
  };

  const colBox = (column, extraClass = '') => {
    const section = column.kind === 'section' && column.key !== 'loose' ? project.sections.find((item) => item.id === column.key) : null;
    const folded = columnFolded(project.id, column);
    const box = element('section', `board-col board-${column.kind}${column.tasks.length ? '' : ' board-empty'}${folded ? ' folded' : ''}${extraClass}`);
    if (section?.color) box.dataset.color = section.color;
    box.dataset.column = column.id;
    if (section) dropColumnBefore(box, section.id, (id, before) => saveSections(sectionsAfter(project.sections, { place: { id, before } })));
    return { box, section, folded };
  };

  const board = element('div', `board board-${columns}${lanes !== 'none' ? ' has-lanes' : ''}`);
  const heads = [];
  if (lanes === 'none') {
    board.setAttribute('role', 'list');
    for (const column of list) {
      const { box, section, folded } = colBox(column);
      box.setAttribute('role', 'listitem');
      box.setAttribute('aria-label', `${column.title}: ${column.tasks.length}`);
      heads.push({ column, box, count: column.tasks.length });
      headInto(box, column, section, folded);
      if (folded) box.dataset.dropGroup = column.id;
      else fillCell(box, column, '');
      board.append(box);
    }
    if (columns === 'sections' && project.sections.length) board.append(newColumn(project, saveSections));
  } else {
    // Lanes: the heads in one row, then each lane — its title and a row of cells under the heads.
    const headRow = element('div', 'board-row board-heads');
    for (const column of list) {
      const { box, section, folded } = colBox(column, ' board-headcell');
      box.setAttribute('aria-label', `${column.title}: ${column.tasks.length}`);
      heads.push({ column, box, count: column.tasks.length });
      headInto(box, column, section, folded);
      if (folded) box.dataset.dropGroup = column.id;
      headRow.append(box);
    }
    if (columns === 'sections' && project.sections.length) headRow.append(newColumn(project, saveSections));
    board.append(headRow);
    for (const lane of laneList) {
      const box = element('div', 'board-lane');
      const count = list.reduce((sum, column) => sum + inLane(column.tasks, lane.key).length, 0);
      const title = element('div', 'board-lane-title');
      title.append(element('span', 'board-lane-name', lane.title), element('span', 'board-col-count', String(count)));
      const row = element('div', 'board-row');
      for (const column of list) {
        const folded = columnFolded(project.id, column);
        const cell = element('div', `board-col board-cell board-${column.kind}${folded ? ' folded' : ''}`);
        if (!folded) fillCell(cell, column, lane.key);
        else cell.dataset.dropGroup = cellId(column.id, lane.key, lanes);
        row.append(cell);
      }
      box.append(title, row);
      board.append(box);
    }
  }
  nodes.push(columnTabs(board, heads), board);
  bindBoardSwipe(board);
  bindBoardPan(board, () => board.closest('#messages') ?? document.scrollingElement);

  // Keys of a computer (boardkeys.js): Ctrl + ← → moves a card to the next column (not into «Готово»: that is ✓), N adds.
  const columnIds = list.filter((column) => column.kind !== 'done').map((column) => column.id);
  bindBoardKeys(board, {
    move: (id, step) => {
      const task = byId.get(id);
      if (!task) return;
      const to = columnIds[columnIds.indexOf(columnOf(task, project, columns, now)) + step];
      if (!to) return;
      focusTask = { id, until: Date.now() + 2000 };
      move(task, cellId(to, keyOf(task, lanes, now), lanes));
    },
    add: (group) => {
      const { column: id, lane } = splitCell(group);
      const column = list.find((item) => item.id === id) ?? list.find(addsTo);
      if (!column || !addsTo(column)) return;
      adding = { project: project.id, cell: cellId(column.id, lane ?? '', lanes), top: false, value: '' };
      ctx.redraw?.();
    },
  });
  // After a redraw: the card moved by keys keeps the focus, the search keeps it while typed.
  const search = nodes.find((node) => node.classList?.contains('board-filter'))?.querySelector('input');
  search?.addEventListener('focus', () => { searching = true; });
  search?.addEventListener('blur', () => { setTimeout(() => { if (!search.isConnected) return; searching = false; }, 0); });
  // Right after the redraw is in the page (a microtask), again on the next frame if it was not in yet.
  const refocus = () => {
    const lost = document.activeElement === document.body || !document.activeElement;
    if (focusTask && Date.now() < focusTask.until) {
      const main = board.isConnected ? board.querySelector(`.board-card[data-task="${CSS.escape(focusTask.id)}"] .task-main`) : null;
      if (main && lost) main.focus();
    } else if (searching && search?.isConnected && document.activeElement !== search && (document.activeElement === document.body || !document.activeElement)) {
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    }
  };
  queueMicrotask(refocus);
  requestAnimationFrame(refocus);
  return nodes;
}

// «+ Колонка» at the end of the board; a section's head dropped on it goes last.
function newColumn(project, saveSections) {
  const more = element('div', 'board-col board-new');
  const add = button('link-button board-add', '', () => add.replaceWith(inlineForm('Название колонки', (name) => saveSections(sectionsAfter(project.sections, { add: name })), { max: 60, keep: true })));
  add.append(icon('plus'), document.createTextNode(' Колонка'));
  more.append(add);
  dropColumnBefore(more, null, (id) => saveSections(sectionsAfter(project.sections, { place: { id, before: null } })));
  return more;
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
    const tab = button('board-tab', '', () => board.scrollTo({ left: box.offsetLeft - board.firstElementChild.offsetLeft, behavior: reduced() ? 'auto' : 'smooth' }));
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
    if (tabs.offsetParent) buttons[best]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  let frame = 0;
  board.addEventListener('scroll', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(mark); }, { passive: true });
  buttons[0]?.setAttribute('aria-selected', 'true');
  return tabs;
}
