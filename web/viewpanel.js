// The left panel of «Задачи» (review step 4, 2026-12-01): ⚡ Сейчас · Заметки · Собрать · Фокус (the boxes) · Проекты ·
// Мои виды · Ещё (all mine, delegated, closed, and «Свой фильтр» to make and save a view). One answer to «где задача».
// With the tabs of «Задачи» (`ctx.tab`, tasktabs.js, owner 2026-12-31) the projects and the goals are tabs of their own:
// «projects» — only the project tree, «goals» — only the goals, «tasks» / «calendar» — the rest. Without a tab — all of it.
import { contextList, contextCounts } from './contexts.js';
import { MORE_LISTS, WHEN, WHOSE, applyView, countsFor, viewTitle, isDefaultView } from './viewstate.js';
import { projectTreeBlock } from './projectpanel.js';
import { goalTreeBlock } from './goalpanel.js';
import { BOXES, isLate } from './boxes.js';
import { filterView } from './userfilters.js';
import { icon } from './icons.js';
import { element, button } from './dom.js';

export function taskShortcuts(tasks, data) {
  return MORE_LISTS.map(({ title, icon: iconName, view }) => ({ view, title, icon: iconName, count: applyView(tasks, view, data).length }));
}

// The GTD boxes of the panel (CONCEPT.md §2.12): «Собрать» and «Фокус», each with its count; «Контроль» also with its late ones
// (`late`, a red number beside the count — owner 2026-12-31).
export function boxShortcuts(tasks, data) {
  return BOXES.map((box) => {
    const view = { when: 'all', whose: 'all', where: {}, box: box.id };
    const list = applyView(tasks, view, data);
    return { ...box, view, count: list.length, ...(box.id === 'control' ? { late: list.filter((task) => isLate(task, data?.now)).length } : {}) };
  });
}

function row(title, count, on, onClick, iconName = null, late = 0) {
  const node = button(`drawer-contact view-row${on ? ' on' : ''}`, '', onClick);
  node.setAttribute('aria-pressed', String(on));
  if (iconName) node.append(icon(iconName, 'row-icon'));
  node.append(element('span', 'drawer-title', title));
  if (count) node.append(element('span', 'drawer-count', String(count)));
  if (late) { const red = element('span', 'drawer-count late', String(late)); red.setAttribute('aria-label', `просрочено ${late}`); node.append(red); }
  return node;
}

function section(key, title, expanded, active, ...children) {
  const details = element('details', 'drawer-disclosure');
  details.open = expanded.get(key) ?? active;
  details.addEventListener('toggle', () => { if (details.isConnected) expanded.set(key, details.open); });
  const body = element('div', 'view-options');
  body.append(...children);
  details.append(element('summary', 'drawer-summary', title), body);
  return details;
}

export function viewPanel(ctx) {
  const { store, tasks, projects, people, expanded, done } = ctx;
  const view = store.get();
  const data = { now: new Date(), projects, people, contexts: ctx.contexts ?? [], goals: ctx.goals ?? [], filters: ctx.filters ?? [] };
  const box = element('div', 'view-panel');
  const open = (next) => { store.replace(next); done(); };
  const set = (change) => store.set(change);
  const tab = ctx.tab ?? null;
  const project = view.where?.project;
  const goal = view.where?.goal;
  const projectTree = () => projectTreeBlock({ projects, tasks, current: project, onCreate: ctx.onCreateProject,
    onOpen: (id) => open({ when: 'all', whose: 'all', where: { project: id } }) });
  // Цели (stage 3): a result above projects and tasks; a tap opens the goal's page.
  const goalTree = () => goalTreeBlock({ goals: ctx.goals ?? [], projects, tasks, current: goal, onCreate: ctx.onCreateGoal ?? (() => {}),
    onOpen: (id) => open({ when: 'all', whose: 'all', where: { goal: id } }) });
  if (tab === 'projects') { box.append(element('h3', 'drawer-section', 'Проекты'), projectTree()); return box; }
  if (tab === 'goals') { box.append(element('h3', 'drawer-section', 'Цели'), goalTree()); return box; }

  // «Сейчас» — the dashboard (in work, paused, next; dashboard.js), since the queue took the main screen (2026-11-22).
  if (ctx.now) box.append(row('Сейчас', ctx.now.count, ctx.now.on, ctx.now.open, 'bolt'));
  // «Отчёты» (reportsview.js): the report lines of all tasks.
  if (ctx.reports) box.append(row('Отчёты', 0, false, ctx.reports, 'chart'));
  // «Заметки» (CONCEPT.md §2.13): not tasks, a list of their own here.
  if (ctx.notes) box.append(row('Заметки', ctx.notes.count, ctx.notes.on, ctx.notes.open, 'note'));
  const located = Object.values(view.where ?? {}).some(Boolean);
  // The boxes: «Собрать» (Входящие), «Фокус» (the rest); a box with a person or a project narrowed shows in words.
  for (const item of boxShortcuts(tasks, data)) {
    if (item.id === 'today') box.append(element('h3', 'drawer-section', 'Фокус'));
    if (item.id === 'inbox') box.append(element('h3', 'drawer-section', 'Собрать'));
    const on = ctx.inTasks && !ctx.now?.on && !located && view.box === item.id;
    const node = row(item.title, item.count, on, () => open(item.view), item.icon, item.late);
    node.classList.add('box-row', `box-${item.id}`);
    node.dataset.dropBox = item.id; // a task row dragged here goes into the box (taskdrag.js)
    box.append(node);
  }
  const shortcuts = taskShortcuts(tasks, data);
  const simple = !view.box && !located && shortcuts.some(({ view: next }) => next.when === view.when && next.whose === view.whose);
  const filterRows = shortcuts.map((item) => {
    const on = ctx.inTasks && !ctx.now?.on && simple && item.view.when === view.when && item.view.whose === view.whose;
    return row(item.title, item.count, on, () => open(item.view), item.icon);
  });

  if (!tab) {
    box.append(section('projects', 'Проекты', expanded, Boolean(project), projectTree()));
    box.append(section('goals', 'Цели', expanded, Boolean(goal), goalTree()));
  }
  // Контексты (Doit.im's «Contexts», 2026-12-02): where or with what a task is done; a tap shows my open tasks of it.
  const contexts = contextList(ctx.contexts ?? []);
  if (contexts.length) {
    const counts = contextCounts(tasks, contexts);
    const current = view.where?.context;
    box.append(section('contexts', 'Контексты', expanded, Boolean(current), ...contexts.map((item) => row(`@${item.title}`, counts.get(item.id), ctx.inTasks && !ctx.now?.on && current === item.id,
      () => open({ when: 'all', whose: 'mine', where: { context: item.id } }), 'pin'))));
  }
  box.append(...ownFilters(ctx, view, data, open));

  const chips = (axis, options) => {
    const counts = countsFor(tasks, view, axis, data);
    const wrap = element('div', 'chips view-axis');
    for (const option of options) {
      const on = view[axis] === option.id;
      const count = counts.get(option.id);
      const chip = button(`chip ${on ? 'on' : 'suggest'}`, `${option.title}${count ? ` ${count}` : ''}`, () => set({ [axis]: option.id, box: null, filter: null }));
      chip.setAttribute('aria-pressed', String(on));
      wrap.append(chip);
    }
    return wrap;
  };
  const custom = !simple && !project && !view.box && !view.filter;
  const builder = [
    element('h3', 'drawer-section', 'Срок и состояние'), chips('when', WHEN),
    element('h3', 'drawer-section', 'Роль'), chips('whose', WHOSE),
    directorySearch(ctx, view, data, set),
    saveForm(ctx, view),
  ];
  if (ctx.showApply) builder.push(button('chip on view-apply', 'Показать задачи', done));
  const own = section('custom', 'Свой фильтр', expanded, custom, ...builder.filter(Boolean));
  own.classList.add('view-custom');
  box.append(section('more', 'Ещё', expanded, (simple || custom) && ctx.inTasks && !ctx.now?.on, ...filterRows, own));
  return box;
}

function directorySearch(ctx, view, data, set) {
  const people = ctx.people.filter((person) => person.status !== 'deleted' && person.points.length);
  const counterparties = ctx.counterparties.filter((item) => item.status === 'active');
  if (!people.length && !counterparties.length) return null;
  const box = element('div', 'view-directory');
  const search = element('input', 'details-input view-search');
  search.type = 'search';
  search.placeholder = 'Найти по имени или названию';
  search.setAttribute('aria-label', 'Люди и контрагенты');
  const found = element('div', 'view-found');
  search.oninput = () => {
    const query = search.value.trim().toLowerCase();
    if (!query) { found.replaceChildren(); return; }
    const matches = (items, name, key) => items.filter((item) => name(item).toLowerCase().includes(query)).slice(0, 5).map((item) => {
      const other = key === 'person' ? 'counterparty' : 'person';
      const on = view.where[key] === item.id;
      const where = { [key]: on ? null : item.id, [other]: null };
      const count = applyView(ctx.tasks, { ...view, when: view.when,
        where: { ...view.where, [key]: item.id, [other]: null } }, data).length;
      return row(name(item), count, on, () => { set({ where }); ctx.done(); });
    });
    const hits = [...matches(people, (item) => item.name, 'person'), ...matches(counterparties, (item) => item.title, 'counterparty')];
    found.replaceChildren(...(hits.length ? hits : [element('p', 'drawer-empty', 'Ничего не найдено')]));
  };
  box.append(element('h3', 'drawer-section', 'Люди и контрагенты'), search, found);
  return box;
}

// «Мои фильтры» (stage 4): the owner's own filters from the journal, each with its count and a pencil to its editor, «+ Новый
// фильтр», and — while the device still keeps views of the old kind — one tap to move them into the journal.
function ownFilters(ctx, view, data, open) {
  const nodes = [element('h3', 'drawer-section', 'Мои фильтры')];
  for (const filter of ctx.filters ?? []) {
    const line = element('div', 'view-saved');
    const on = ctx.inTasks && !ctx.now?.on && view.filter === filter.id;
    line.append(row(filter.title, applyView(ctx.tasks, filterView(filter), data).length, on, () => open(filterView(filter)), 'filter'),
      button('icon-button', '', () => ctx.onEditFilter?.(filter), `Изменить фильтр «${filter.title}»`));
    line.lastChild.append(icon('edit', 'ui-icon'));
    nodes.push(line);
  }
  nodes.push(button('drawer-contact view-row view-new', '+ Новый фильтр', () => ctx.onNewFilter?.()));
  const old = ctx.store.saved().length;
  if (old) nodes.push(button('chip suggest view-migrate', `Перенести виды с этого устройства в журнал · ${old}`, () => ctx.onMigrateFilters?.()));
  return nodes;
}

// The filter made by hand is kept as «Мои виды» under a name.
function saveForm(ctx, view) {
  if (isDefaultView(view) || view.box) return null;
  const form = element('form', 'view-save');
  const input = Object.assign(document.createElement('input'), { placeholder: 'Название вида', maxLength: 60, className: 'details-input view-search' });
  input.setAttribute('aria-label', 'Название вида');
  form.append(input, button('chip suggest', 'Сохранить как фильтр', () => form.requestSubmit()));
  form.onsubmit = (event) => { event.preventDefault(); ctx.onSaveFilter?.(input.value || viewTitle(view, ctx), view); input.value = ''; };
  return form;
}
