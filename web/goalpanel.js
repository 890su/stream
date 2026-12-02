// Goals in the left panel of «Задачи» (CONCEPT.md §2.12, stage 3): the list of goals with the open tasks in each
// (their projects' too), a tap opens the goal's page, «+ Цель» makes one. Pure drawing, the changes go through callbacks.
import { goalList, goalCounts } from './goals.js';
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

// `onOpen(id)` opens a goal's page; `onCreate(title)` makes a goal; `all` also shows done and archived goals.
export function goalTreeBlock({ goals, projects, tasks, current, onOpen, onCreate, all = false, onAll }) {
  const box = element('div', 'drawer-projects drawer-goals');
  const shown = all ? goals : goalList(goals);
  const counts = goalCounts(shown, projects, tasks);
  for (const goal of shown) {
    const open = counts.get(goal.id) ?? 0;
    const row = button(`drawer-contact project-row goal-row${goal.id === current ? ' on' : ''}${goal.status === 'active' ? '' : ' muted'}`, '', () => onOpen(goal.id));
    row.dataset.dropGoal = goal.id;
    row.append(element('span', 'drawer-title', `◎ ${goal.title}`), element('span', 'drawer-count', open ? String(open) : ''));
    row.setAttribute('aria-pressed', String(goal.id === current));
    box.append(row);
  }
  if (!shown.length) box.append(element('p', 'drawer-empty', 'Целей пока нет: цель — результат, к которому ведут проекты и задачи («Запустить сайт клиента»).'));
  const tools = element('div', 'chips');
  tools.append(button('chip suggest', '+ Цель', () => tools.after(inlineForm('Новая цель', onCreate, { max: 120 })), 'Новая цель'));
  if (onAll) tools.append(button(`chip ${all ? 'on' : 'suggest'}`, 'Все', onAll, 'Показать достигнутые и архивные цели'));
  box.append(tools);
  return box;
}
