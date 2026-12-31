// The boxes in one row over a task list on a phone (owner, 2026-12-24, the mock-up of docs/plans/2026-12-24-task-module-rework-design.md §5.8):
// each with its count, one tap to another list without the left panel; at its end — the projects and «Отчёты», and the
// calendar held at the right edge (owner, 2026-12-31: the calendar is a tab of «Задачи» and an icon here).
import { icon } from './icons.js';

let left = 0; // the row keeps its place over the redraws

// `boxes` — boxShortcuts (viewpanel.js); `current` — the open box; onPick(box), onProjects(), onReports(), onCalendar() | null.
export function boxRow(boxes, current, { onPick, onProjects = null, onReports = null, onCalendar = null }) {
  const row = document.createElement('nav');
  row.className = 'box-row-top';
  row.setAttribute('aria-label', 'Списки задач');
  const add = (label, run, { on = false, count = 0, late = 0, mark = null } = {}) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = `box-tab${on ? ' on' : ''}${mark ? ' mark' : ''}`;
    if (on) node.setAttribute('aria-current', 'page');
    if (mark) { node.append(icon(mark, 'ui-icon')); node.setAttribute('aria-label', label); node.title = label; } else node.append(label);
    if (count) { const number = document.createElement('small'); number.textContent = String(count); node.append(number); }
    if (late) { const red = document.createElement('small'); red.className = 'late'; red.textContent = String(late); red.setAttribute('aria-label', `просрочено ${late}`); node.append(red); }
    node.onclick = run;
    row.append(node);
    return node;
  };
  let shown = null;
  for (const box of boxes) { const node = add(box.title, () => onPick(box), { on: box.id === current, count: box.count, late: box.late }); if (box.id === current) shown = node; }
  if (onProjects) add('Проекты и другие списки', onProjects, { mark: 'folder' });
  if (onReports) add('Отчёты', onReports, { mark: 'chart' });
  if (onCalendar) add('Календарь', onCalendar, { mark: 'calendar' }).classList.add('box-tab-pinned');
  row.addEventListener('scroll', () => { if (row.isConnected) left = row.scrollLeft; }, { passive: true });
  requestAnimationFrame(() => {
    row.scrollLeft = left;
    if (shown && (shown.offsetLeft < row.scrollLeft || shown.offsetLeft + shown.offsetWidth > row.scrollLeft + row.clientWidth)) row.scrollLeft = shown.offsetLeft - 16;
  });
  return row;
}
