// One goal's page in the «Задачи» view (CONCEPT.md §2.12, stage 3): title, status, due, the progress (closed tasks over
// all), the description, the goal's projects with their own progress and a note when a project lacks its next step,
// and «Изменить». The goal's tasks follow as an ordinary list (taskview.js). Changes go through `actions`
// (feed → app): saveGoal(change), openProject(id), leave().
import { GOAL_STATUSES } from './goals.js';
import { dateField, inlineForm } from './projectview.js';
import { KINDS, isInactive } from './projects.js';
import { projectState } from './projectview.js';
import { localDay } from './boxes.js';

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

let editing = null; // the goal whose «Изменить» is open: it stays open across redraws
const dayWord = (day) => day.split('-').reverse().join('.');

// A thin bar: `done` of `total`.
export function progressBar(done, total) {
  const bar = element('div', 'goal-progress');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(total));
  bar.setAttribute('aria-valuenow', String(done));
  bar.append(element('span', 'goal-progress-fill'));
  bar.firstChild.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
  return bar;
}

export function goalHead(goal, page, actions) {
  const today = localDay(new Date());
  const box = element('div', 'project-head goal-head');
  const top = element('div', 'project-top');
  top.append(element('h2', 'project-title', `◎ ${goal.title}`), button('icon-button', '×', actions.leave, 'Закрыть цель'));
  const facts = [GOAL_STATUSES[goal.status] ?? goal.status, goal.due ? `срок ${dayWord(goal.due)}` : '', page.total ? `сделано ${page.done} из ${page.total}` : 'задач пока нет'].filter(Boolean);
  box.append(top, element('p', 'project-meta', facts.join(' · ')));
  if (page.total) box.append(progressBar(page.done, page.total));
  if (goal.description) box.append(element('p', 'goal-description', goal.description));
  for (const { project, done, total, lacksNext } of page.rows) {
    const line = button('goal-project', '', () => actions.openProject(project.id), `Открыть проект «${project.title}»`);
    line.append(element('span', 'goal-project-title', `${project.kind === 'goal' ? '▣' : '▸'} ${project.title}`), element('span', 'goal-project-count', [isInactive(project, today) ? projectState(project, today) : '', total ? `${done}/${total}` : ''].filter(Boolean).join(' · ')));
    box.append(line);
    if (lacksNext) box.append(element('p', 'project-warn goal-warn', `«${project.title}»: нет следующего шага`));
  }
  if (!page.rows.length) box.append(element('p', 'project-meta', `Проекты в цель переносит «Изменить» проекта или «Переместить → Цель» (${KINDS.goal} тоже может быть в цели).`));

  const edit = element('div', 'project-edit');
  edit.hidden = editing !== goal.id;
  const statuses = element('div', 'chips');
  for (const [value, title] of Object.entries(GOAL_STATUSES)) {
    const chip = button(`chip ${value === goal.status ? 'on' : 'suggest'}`, title, () => actions.saveGoal({ status: value }));
    chip.setAttribute('aria-pressed', String(value === goal.status));
    statuses.append(chip);
  }
  edit.append(
    button('link-button', 'Переименовать', () => edit.append(inlineForm('Название цели', (title) => actions.saveGoal({ title }), { value: goal.title, max: 120 }))),
    button('link-button', goal.description ? 'Изменить описание' : 'Описать', () => edit.append(inlineForm('Что должно получиться', (description) => actions.saveGoal({ description: description.slice(0, 1000) }), { value: goal.description ?? '', max: 1000 }))),
    dateField('Срок цели', goal.due, (due) => actions.saveGoal({ due })), statuses);
  box.append(button('link-button project-edit-toggle', 'Изменить', () => { edit.hidden = !edit.hidden; editing = edit.hidden ? null : goal.id; }), edit);
  return box;
}
