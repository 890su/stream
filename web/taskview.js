// The «Задачи» centre (task view panel, 2026-11-19): what the left panel's view (viewstate.js) asks for — one project
// by its sections (the view's project with «Все открытые»), or a list by dates (or by tags / people) under a head with
// the view in words. Returns the nodes; feed.js places them. The pulse became the dashboard (dashboard.js, 2026-11-21).
import { taskRow, sectionHeader, listHead, groupsOf } from './tasklist.js';
import { projectHead, projectSectionHead, projectSections } from './projectview.js';
import { aiWaitingNodes } from './aiwaiting.js';
import { applyView, dueGroups, viewTitle, DEFAULT_VIEW } from './viewstate.js';
import { boxGroups } from './boxes.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// ctx: { tasks, viewsOf(task), now, matches (tags / a conversation), view, projects, people, counterparties, grouping,
//   onGroup, onResetView, onOpen, quick, isOpenSection(key), toggle(key, open), keepRows(key, rows), project,
//   projectActions, showDone, pulseConfig, onOpenProject(id), aiWaiting }
// `aiWaiting` — { decisions, acts, keyOf, open, tasksById }: «Ждут решения ИИ» above the «Неподтверждённые» list.
export function taskViewNodes(ctx) {
  const { viewsOf, now, quick } = ctx;
  const view = ctx.view ?? DEFAULT_VIEW;
  const data = { now, projects: ctx.projects ?? [], people: ctx.people ?? [] };
  const tasks = ctx.tasks.filter(ctx.matches ?? (() => true));
  const nodes = [];
  const row = (task, { showProject = true } = {}) => taskRow(task, viewsOf(task), { onOpen: ctx.onOpen, showAssignee: true, showProject, quick });

  if (ctx.project) {
    // One project: its header, then every section (empty ones too: the plan stays visible), loose tasks first.
    const shown = applyView(tasks, { ...view, when: 'any' }, data).filter((task) => task.status !== 'cancelled' && (task.status !== 'done' || ctx.showDone));
    nodes.push(projectHead(ctx.project, shown, ctx.projectActions));
    for (const section of projectSections(ctx.project, shown)) {
      if (section.title) nodes.push(projectSectionHead(section, ctx.project, ctx.projectActions));
      nodes.push(...section.tasks.map((task) => row(task, { showProject: false })));
    }
    return nodes;
  }
  const shown = applyView(tasks, view, data);
  nodes.push(listHead({ title: viewTitle(view, ctx) }, shown.length, { grouping: ctx.grouping, onGroup: ctx.onGroup }));
  if ((view.when === 'unconfirmed' || view.box === 'inbox') && ctx.aiWaiting) nodes.push(...aiWaitingNodes(ctx.aiWaiting));
  const byDue = ctx.grouping === 'due' || !ctx.grouping;
  // A box groups by when to take it on (Сегодня: late and today; Запланировано: by day), the others by due.
  let grouped = byDue ? (view.box && boxGroups(shown, view.box, now)) || dueGroups(shown, now) : groupsOf(shown, ctx.grouping, viewsOf);
  // A box whose tasks have no due at all: one list without the «Без срока» head.
  if (view.box && grouped.length === 1 && grouped[0].id === 'none') {
    nodes.push(...grouped[0].tasks.map((task) => row(task)));
    grouped = [];
  }
  for (const group of grouped) {
    const key = `view:${group.id}`;
    const open = !ctx.isOpenSection(key); // every group starts open; a tap folds it
    const head = sectionHeader({ ...group, folded: true }, { open, onToggle: () => ctx.flip(key, open) });
    head.dataset.group = key;
    nodes.push(head);
    if (open) {
      const rows = group.tasks.map((task) => row(task));
      ctx.keepRows(key, rows);
      nodes.push(...rows);
    }
  }
  if (!shown.length) nodes.push(element('div', 'empty', view.when === 'done' ? 'Готовых задач здесь нет.' : 'Здесь пусто — всё сделано или ничего не подходит.'));
  return nodes;
}
