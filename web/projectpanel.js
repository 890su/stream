// Projects outside the project view (CONCEPT.md §2.11): the tree in the left panel of Задачи (a tap opens the project,
// «+ Проект» creates one).
import { projectTree, defaultSections, KINDS, isInactive } from './projects.js';
import { localDay } from './boxes.js';
import { inlineForm } from './projectview.js';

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
  if (label) node.setAttribute('aria-label', label);
  return node;
}

// The tree: `onOpen(id)` opens a project; `onCreate({ title, kind, sections })` makes one; `all` shows finished too.
export function projectTreeBlock({ projects, tasks, current, onOpen, onCreate, all = false, onAll }) {
  const box = element('div', 'drawer-projects');
  const rows = projectTree(projects, tasks, { all });
  const today = localDay(new Date());
  for (const { project, depth, open } of rows) {
    const row = button(`drawer-contact project-row${project.id === current ? ' on' : ''}${project.status === 'active' && !isInactive(project, today) ? '' : ' muted'}`, '', () => onOpen(project.id));
    row.dataset.dropProject = project.id; // a task row dragged here moves into the project (taskdrag.js)
    row.style.paddingInlineStart = `${12 + depth * 16}px`;
    row.append(element('span', 'drawer-title', `${project.kind === 'goal' ? '▣' : '▸'} ${project.title}`), element('span', 'drawer-count', open ? String(open) : ''));
    row.setAttribute('aria-pressed', String(project.id === current));
    box.append(row);
  }
  if (!rows.length) box.append(element('p', 'drawer-empty', 'Проектов пока нет: «Поток» — работа без конца (удалёнка, заявки), «С целью» — с планом и следующим шагом.'));
  const tools = element('div', 'chips');
  const create = (kind) => () => tools.after(inlineForm(`Новый проект: ${KINDS[kind]}`, (title) => onCreate({ title, kind, sections: defaultSections(kind) }), { max: 120 }));
  tools.append(button('chip suggest', '+ Поток', create('stream'), 'Новый проект без конца'), button('chip suggest', '+ С целью', create('goal'), 'Новый проект с целью'));
  if (onAll) tools.append(button(`chip ${all ? 'on' : 'suggest'}`, 'Все', onAll, 'Показать завершённые и архивные проекты'));
  box.append(tools);
  return box;
}
