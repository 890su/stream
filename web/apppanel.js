// The left panel of the project app (design docs/plans/2026-12-25-project-app-design.md): instead of boxes, lists and filters — the
// projects the person sees with their open tasks, «Мои» and «Уведомления». On a computer it is the left column, on a phone the swipe from the
// left. The same choices are in the top bar and in the bottom sections; this is a shortcut, not a place of its own. With «Сегодня и Фокус»
// (design 2026-12-25-tasks-app-manager) «Входящие» and the boxes of «Фокус» stand over the projects, and «Мои задачи» gives way to them.
import { executorHome } from './projectapp.js';
import { EXECUTOR_SECTIONS, executorSection } from './executor.js';
import { isOpen } from './taskfold.js';
import { icon } from './icons.js';

function row({ title, count = 0, late = 0, on = false, mark, run }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `app-panel-row${on ? ' on' : ''}`;
  if (on) button.setAttribute('aria-current', 'page');
  button.append(icon(mark));
  const name = document.createElement('span');
  name.textContent = title;
  button.append(name);
  if (count) { const badge = document.createElement('small'); badge.textContent = String(count); button.append(badge); }
  if (late) { const red = document.createElement('small'); red.className = 'late'; red.textContent = String(late); red.setAttribute('aria-label', `просрочено ${late}`); button.append(red); }
  button.onclick = run;
  return button;
}

const cap = (text) => { const head = document.createElement('div'); head.className = 'app-panel-cap'; head.textContent = text; return head; };

// ctx: { projects, tasks, current: { project?: id, box?: id, mine?: bool, notices?: bool }, unseen, onProject(id), onMine(), onNotices(),
//   boxes?: [{ id, title, icon, count, group }] — with «Сегодня и Фокус», onBox(id) }
export function appPanelNodes(ctx) {
  const project = executorHome(ctx.projects, ctx.current.project);
  if (project) {
    return [
      ...EXECUTOR_SECTIONS.map((title, index) => row({ title, mark: ['inbox', 'sunrise', 'calendar', 'clock', 'check'][index],
        count: ctx.tasks.filter((task) => task.project === project.id && task.remote && executorSection(task) === index).length,
        on: !ctx.current.notices && (ctx.current.executor_section ?? 1) === index,
        run: () => ctx.onExecutor(project.id, index) })),
      row({ title: 'Уведомления', mark: 'bell', on: Boolean(ctx.current.notices), count: ctx.unseen, run: ctx.onNotices }),
    ];
  }
  const open = ctx.tasks.filter((task) => isOpen(task));
  const boxRow = (box) => row({ title: box.title, mark: box.icon, on: ctx.current.box === box.id, count: box.count, late: box.late ?? 0, run: () => ctx.onBox(box.id) });
  if (ctx.boxes) {
    return [...ctx.boxes.filter((box) => box.group === 'collect').map(boxRow), cap('Фокус'), ...ctx.boxes.filter((box) => box.group === 'focus').map(boxRow),
      cap('Проекты'), ...ctx.projects.map((project) => row({ title: project.title, mark: project.virtual ? 'inbox' : 'folder', on: ctx.current.project === project.id,
        count: open.filter((task) => task.project === project.id).length, run: () => ctx.onProject(project.id) })),
      row({ title: 'Уведомления', mark: 'bell', on: Boolean(ctx.current.notices), count: ctx.unseen, run: ctx.onNotices })];
  }
  return [cap('Проекты'),
    ...ctx.projects.map((project) => row({ title: project.title, mark: project.virtual ? 'inbox' : 'folder', on: ctx.current.project === project.id,
      count: open.filter((task) => task.project === project.id).length, run: () => ctx.onProject(project.id) })),
    row({ title: 'Мои задачи', mark: 'person', on: Boolean(ctx.current.mine), count: open.filter((task) => task.roles?.executors?.includes('me')).length, run: ctx.onMine }),
    row({ title: 'Уведомления', mark: 'bell', on: Boolean(ctx.current.notices), count: ctx.unseen, run: ctx.onNotices }),
  ];
}
