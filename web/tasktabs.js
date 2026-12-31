// The tabs of «Задачи» (owner, 2026-12-31): Задачи · Проекты · Цели · Календарь as icons in a row fixed over the sections —
// at the foot of the left panel on a computer, over the bottom bar on a phone. A tab sets what the left panel holds (the
// lists, the project tree, the goals, the lists beside the calendar) and what the centre shows (owner: no pop-up on a long
// press, the tabs are enough). `tabOf` is tested in node.
import { icon } from './icons.js';

export const TASK_TABS = [
  { id: 'tasks', title: 'Задачи', icon: 'task' },
  { id: 'projects', title: 'Проекты', icon: 'folder' },
  { id: 'goals', title: 'Цели', icon: 'goal' },
  { id: 'calendar', title: 'Календарь', icon: 'calendar' },
];
// The tab in front: the one just picked with nothing to open yet (`picked`: a tree to choose from), else what the centre shows.
export function tabOf({ view = null, calendar = false, picked = null } = {}) {
  if (picked) return picked;
  if (calendar) return 'calendar';
  if (view?.where?.goal) return 'goals';
  if (view?.where?.project) return 'projects';
  return 'tasks';
}

function tabButton(tab, on, onPick, className) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.dataset.tab = tab.id;
  node.title = tab.title;
  node.setAttribute('aria-label', tab.title);
  node.setAttribute('aria-pressed', String(on));
  node.append(icon(tab.icon));
  node.onclick = (event) => { event.stopPropagation(); onPick(tab.id); };
  return node;
}

// Fills a row of tabs (a <nav> host) for the tab in front.
export function drawTabs(host, active, onPick) {
  host.replaceChildren(...TASK_TABS.map((tab) => tabButton(tab, tab.id === active, onPick, 'task-tab')));
}
