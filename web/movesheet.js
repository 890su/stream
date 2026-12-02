// «Переместить» (Doit.im; CONCEPT.md §2.12, stage 3): one sheet for one task or many. Above — the boxes (Входящие …
// Жду, a check on the one all the tasks are in), below a switch Проект | Контекст | Цель and the choices of the
// kind: «Не задан», what exists, «+ Новый …». A tap moves every task and closes the sheet; one «Вернуть» undoes all.
// The choices and changes are pure (tested in node); the sheet is drawn by `openMoveSheet`.
import { BOXES, boxChange, boxOf, boxTitle } from './boxes.js';
import { contextList } from './contexts.js';
import { goalList } from './goals.js';
import { isInactive } from './projects.js';
import { localDay } from './boxes.js';
import { inlineForm } from './projectview.js';
import { backStack } from './backclose.js';
import { reveal } from './motion.js';
import { icon } from './icons.js';

export const MOVE_KINDS = { project: 'Проект', context: 'Контекст', goal: 'Цель' };
const NEW_TITLES = { project: 'Новый проект', context: 'Новый контекст', goal: 'Новая цель' };

// The change that puts a task into `id` of `kind` (null — out of it); a project also leaves its section.
export const moveChange = (kind, id) => (kind === 'project' ? { project: id, section: null } : kind === 'context' ? { context: id } : { goal: id });

// What every task has for `kind`: the id, null when all have none, undefined when they differ.
export function commonValue(kind, tasks) {
  const values = new Set(tasks.map((task) => task[kind] ?? null));
  return values.size === 1 ? [...values][0] : undefined;
}

// The choices of a kind: [{ id, title, hint, on }], «Не задан» first. Finished and archived projects, archived contexts
// and goals are left out (but the one a task is in stays, so a check can show it).
export function moveChoices(kind, tasks, { projects = [], contexts = [], goals = [] }, today = localDay(new Date())) {
  const current = commonValue(kind, tasks);
  const keep = new Set(tasks.map((task) => task[kind]).filter(Boolean));
  const list = kind === 'project' ? projects.filter((item) => ['active', 'paused'].includes(item.status) || keep.has(item.id)).sort((a, b) => a.title.localeCompare(b.title, 'ru'))
    : kind === 'context' ? contextList(contexts).concat(contexts.filter((item) => item.status !== 'active' && keep.has(item.id)))
      : goalList(goals).concat(goals.filter((item) => item.status !== 'active' && keep.has(item.id)));
  const choices = list.map((item) => ({ id: item.id, title: kind === 'context' ? `@${item.title}` : item.title,
    hint: kind === 'project' && isInactive(item, today) ? 'неактивен' : kind === 'project' && item.status === 'paused' ? 'на паузе' : '', on: current === item.id }));
  return [{ id: null, title: 'Не задан', hint: '', on: current === null }, ...choices];
}

// The words of the toast: «Перемещено: 3 · Проект «Сеть»».
const NONE = { project: 'без проекта', context: 'без контекста', goal: 'без цели' };
export function moveMessage(kind, tasks, choice) {
  const where = choice.id === null ? NONE[kind] : `${MOVE_KINDS[kind]} «${choice.title.replace(/^@/, '')}»`;
  return tasks.length === 1 ? `«${tasks[0].title}» — ${where}` : `Перемещено: ${tasks.length} · ${where}`;
}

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

let closeOpen = null; // one sheet at a time

// deps: { projects, contexts, goals, now, apply(parts, byId, message) → Promise (quick.many), create(kind, title) → Promise<id> }
export function openMoveSheet(tasks, deps) {
  closeOpen?.();
  const now = deps.now ?? new Date();
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const backdrop = element('div', 'task-sheet-backdrop');
  const sheet = element('div', 'task-sheet move-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Переместить');
  let release = null;
  const close = () => {
    if (!sheet.isConnected) return;
    backdrop.remove();
    sheet.remove();
    release?.();
    closeOpen = null;
  };
  const run = async (parts, message) => { close(); await deps.apply(parts, byId, message); };

  // The boxes.
  const boxes = element('div', 'move-boxes');
  const inBox = new Set(tasks.map((task) => boxOf(task, now)));
  for (const box of BOXES) {
    const chip = button(`chip ${inBox.size === 1 && inBox.has(box.id) ? 'on' : 'suggest'}`, '', () => run(tasks.map((task) => ({ id: task.id, change: { op: 'update', ...boxChange(task, box.id, { now }) } })), `${boxTitle(box.id)}: ${tasks.length === 1 ? `«${tasks[0].title}»` : tasks.length}`));
    chip.append(icon(box.icon, 'row-icon'), element('span', '', box.title));
    chip.setAttribute('aria-pressed', String(inBox.size === 1 && inBox.has(box.id)));
    boxes.append(chip);
  }

  // The switch and the choices of the open kind.
  let kind = 'project';
  const tabs = element('div', 'move-tabs');
  tabs.setAttribute('role', 'tablist');
  const list = element('div', 'move-list');
  const draw = () => {
    for (const tab of tabs.children) { const on = tab.dataset.kind === kind; tab.classList.toggle('on', on); tab.setAttribute('aria-selected', String(on)); }
    const choices = moveChoices(kind, tasks, deps, localDay(now));
    list.replaceChildren(...choices.map((choice) => {
      const row = button(`move-row${choice.on ? ' on' : ''}`, '', () => run(tasks.map((task) => ({ id: task.id, change: { op: 'update', ...moveChange(kind, choice.id) } })), moveMessage(kind, tasks, choice)));
      row.append(element('span', 'move-row-title', choice.title), element('span', 'move-row-hint', choice.hint));
      if (choice.on) row.append(icon('check', 'row-icon'));
      row.setAttribute('aria-pressed', String(choice.on));
      return row;
    }));
    const add = button('move-row move-new', '', () => {
      add.replaceWith(inlineForm(NEW_TITLES[kind], async (title) => {
        const id = await deps.create(kind, title);
        if (id) await run(tasks.map((task) => ({ id: task.id, change: { op: 'update', ...moveChange(kind, id) } })), moveMessage(kind, tasks, { id, title }));
      }, { max: kind === 'context' ? 40 : 120 }));
    });
    add.append(element('span', 'move-row-title', `+ ${NEW_TITLES[kind]}`));
    list.append(add);
  };
  for (const [id, title] of Object.entries(MOVE_KINDS)) {
    const tab = button('move-tab', title, () => { kind = id; draw(); });
    tab.dataset.kind = id;
    tab.setAttribute('role', 'tab');
    tabs.append(tab);
  }
  sheet.append(element('p', 'task-sheet-title', tasks.length === 1 ? tasks[0].title : `Переместить: ${tasks.length}`), boxes, tabs, list);
  draw();
  backdrop.onclick = close;
  document.body.append(backdrop, sheet);
  reveal(sheet, 'translateY(24px)');
  release = backStack?.opened(close) ?? null;
  closeOpen = close;
  return close;
}
