// The edit mode of a task list (Doit.im's «Изменить»; CONCEPT.md §2.12, stage 3): a round mark on every row, a tap picks
// or drops it, and a bar at the bottom works on the picked ones — ⚡ В работу (one) · Переместить · Сделать проектом
// (each picked task becomes its own project) · Готово. «Готово» of the bar's × leaves the mode. Rows are redrawn by live updates; the picks survive them
// (`paint` runs after every redraw of the list). The actions come in through `actions`; this file draws the bar and
// holds the picks. `barState` is pure (tested in node).
import { backStack } from './backclose.js';

// What the bar offers for `count` picked tasks: which buttons work and the label of the count.
export function barState(count) {
  return { label: count ? `Выбрано: ${count}` : 'Выберите задачи', work: count === 1, move: count > 0, project: count > 0, done: count > 0 };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// deps: { host (the list's scroll container), taskOf(id) → the task | undefined, actions: { work(task), move(tasks), project(tasks), done(tasks) },
//   notify(text) }
export function setupTaskEdit({ host, taskOf, actions, notify = () => {} }) {
  const ids = new Set();
  let bar = null;
  let release = null;

  const picked = () => [...ids].map(taskOf).filter(Boolean);
  function paint() {
    for (const row of host.querySelectorAll('.task-item')) {
      const on = ids.has(row.dataset.task);
      row.classList.toggle('picked', on);
      row.setAttribute('aria-selected', String(on));
    }
    if (!bar) return;
    const state = barState(picked().length);
    bar.querySelector('.edit-count').textContent = state.label;
    for (const [key, node] of Object.entries({ work: bar.querySelector('[data-act="work"]'), move: bar.querySelector('[data-act="move"]'), project: bar.querySelector('[data-act="project"]'), done: bar.querySelector('[data-act="done"]') })) node.disabled = !state[key];
  }

  // A tap on a row picks it instead of opening it; swipes and long presses do not start (capture, before the row's own).
  const inRow = (event) => event.target.closest?.('.task-item[data-task]');
  const tap = (event) => {
    const row = inRow(event);
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    const id = row.dataset.task;
    if (ids.has(id)) ids.delete(id); else ids.add(id);
    paint();
  };
  const mute = (event) => { if (inRow(event)) event.stopPropagation(); };
  const observer = new MutationObserver(() => paint());

  // Leaves the mode, then acts: the history step the mode held goes back first, a sheet of the action opens after it.
  const after = (run) => { leave(); setTimeout(run, 150); };

  function enter(first = null) {
    if (document.body.classList.contains('task-editing')) { if (first) { ids.add(first); paint(); } return; }
    document.body.classList.add('task-editing');
    if (first) ids.add(first);
    bar = element('div', 'edit-bar');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Действия с выбранными задачами');
    const act = (id, text, hint, run) => { const node = element('button', 'edit-button', text); node.type = 'button'; node.dataset.act = id; node.title = hint; node.onclick = () => run(); return node; };
    const close = element('button', 'edit-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Закончить выбор');
    close.onclick = () => leave();
    const head = element('div', 'edit-head');
    head.append(close, element('span', 'edit-count'));
    const row = element('div', 'edit-actions');
    row.append(
      act('work', '⚡ В работу', 'Одну задачу — в работу', () => { const [task] = picked(); if (task) after(() => actions.work(task)); }),
      act('move', 'Переместить', 'Ящик, проект, контекст или цель', () => { const tasks = picked(); if (tasks.length) after(() => actions.move(tasks)); }),
      act('project', 'Сделать проектом', 'Каждая задача — свой проект, пункты чеклиста — задачи проекта', () => { const tasks = picked(); if (tasks.length) after(() => actions.project(tasks)); }),
      act('done', '✓ Готово', 'Закрыть выбранные', () => { const tasks = picked(); if (tasks.length) after(() => actions.done(tasks)); }));
    bar.append(head, row);
    document.body.append(bar);
    host.addEventListener('click', tap, true);
    for (const type of ['pointerdown', 'touchstart', 'contextmenu', 'mousedown']) host.addEventListener(type, mute, true);
    observer.observe(host, { childList: true, subtree: true });
    release = backStack?.opened(() => leave(true)) ?? null;
    paint();
  }

  function leave(fromBack = false) {
    if (!document.body.classList.contains('task-editing')) return;
    document.body.classList.remove('task-editing');
    ids.clear();
    paint();
    bar?.remove();
    bar = null;
    host.removeEventListener('click', tap, true);
    for (const type of ['pointerdown', 'touchstart', 'contextmenu', 'mousedown']) host.removeEventListener(type, mute, true);
    observer.disconnect();
    if (!fromBack) release?.();
    release = null;
  }

  return { enter, leave, isOn: () => document.body.classList.contains('task-editing'), count: () => ids.size };
}
