// The left panel of the project app (design docs/plans/2026-12-25-project-app-design.md): instead of boxes, lists and filters — the
// projects the person sees with their open tasks, «Мои» and «Уведомления». On a computer it is the left column, on a phone the swipe from the
// left. The same choices are in the top bar and in the bottom sections; this is a shortcut, not a place of its own.
import { isOpen } from './taskfold.js';
import { icon } from './icons.js';

function row({ title, count = 0, on = false, mark, run }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `app-panel-row${on ? ' on' : ''}`;
  if (on) button.setAttribute('aria-current', 'page');
  button.append(icon(mark));
  const name = document.createElement('span');
  name.textContent = title;
  button.append(name);
  if (count) { const badge = document.createElement('small'); badge.textContent = String(count); button.append(badge); }
  button.onclick = run;
  return button;
}

// ctx: { projects, tasks, current: { project?: id, mine?: bool, notices?: bool }, unseen, onProject(id), onMine(), onNotices() }
export function appPanelNodes(ctx) {
  const open = ctx.tasks.filter((task) => isOpen(task));
  const head = document.createElement('div');
  head.className = 'app-panel-cap';
  head.textContent = 'Проекты';
  return [head,
    ...ctx.projects.map((project) => row({ title: project.title, mark: project.virtual ? 'inbox' : 'folder', on: ctx.current.project === project.id,
      count: open.filter((task) => task.project === project.id).length, run: () => ctx.onProject(project.id) })),
    row({ title: 'Мои задачи', mark: 'person', on: Boolean(ctx.current.mine), count: open.filter((task) => task.roles?.executors?.includes('me')).length, run: ctx.onMine }),
    row({ title: 'Уведомления', mark: 'bell', on: Boolean(ctx.current.notices), count: ctx.unseen, run: ctx.onNotices }),
  ];
}
