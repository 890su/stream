// The task list of a conversation tile (owner, 2026-12-02): at the end of the tile's task line — «+» (a new task) and a
// pill «N ⌄» (the number of the conversation's open tasks); the pill spreads the tile downwards so every linked task shows,
// each with its done box on the left, its title (a tap opens the task's card) and «remove the link» on the right. Only one
// tile is spread at a time: spreading another folds the previous one. The spread tile survives redraws (live updates
// rebuild the tiles): `expandedKey` says which. The tasks themselves — tileTasks in convlist.js.
import { icon } from './icons.js';

let expandedKey = null; // the conversation whose tile is spread
let foldPrevious = null; // folds that tile

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function iconButton(className, name, label, onClick) {
  const button = element('button', className);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.append(icon(name, `${className}-icon`));
  button.onclick = (event) => { event.stopPropagation(); onClick(event); };
  button.onkeydown = (event) => event.stopPropagation();
  return button;
}

// The list under the tile: a row per task and a field «+ задача…». `on` — { done(task), openTask(id), unlinkTask(conversation, task),
// newTask(conversation, title) }.
export function taskPanel(conversation, tasks, on) {
  const panel = element('div', 'conv-tasks');
  panel.setAttribute('role', 'list');
  for (const task of tasks) {
    const line = element('div', 'conv-trow');
    line.setAttribute('role', 'listitem');
    const check = element('button', 'task-check');
    check.type = 'button';
    check.setAttribute('aria-label', `Готово: ${task.title}`);
    check.append(element('span', 'task-check-ring'));
    check.onclick = (event) => { event.stopPropagation(); line.classList.add('closing'); on.done(task); };
    const text = element('button', 'conv-ttext', task.title);
    text.type = 'button';
    text.onclick = (event) => { event.stopPropagation(); on.openTask(task.id); };
    line.append(check, text, iconButton('conv-tunlink', 'unlink', `Убрать связь с задачей «${task.title}»`, () => on.unlinkTask(conversation, task)));
    panel.append(line);
  }
  if (on.newTask) {
    const input = element('input', 'conv-newtask');
    input.placeholder = '+ задача…';
    input.maxLength = 120;
    input.enterKeyHint = 'done';
    input.setAttribute('aria-label', `Новая задача по беседе «${conversation.title}»: название`);
    input.onclick = (event) => event.stopPropagation();
    input.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key !== 'Enter' || !input.value.trim()) return;
      event.preventDefault();
      const title = input.value.trim().slice(0, 120);
      input.value = '';
      input.blur();
      on.newTask(conversation, title);
    };
    panel.append(input);
  }
  return panel;
}

// The tail of a tile's task line and the spreading. Returns { nodes, mount }: `nodes` go at the end of the line, `mount()`
// runs once the tile is built (it spreads the tile again if it was spread before the redraw). `canAdd` — «+» is offered.
export function taskTail(row, conversation, tasks, on, { canAdd = true } = {}) {
  const key = conversation.key;
  if (!tasks.length) { if (expandedKey === key) expandedKey = null; return { nodes: [], mount: () => {} }; }
  let panel = null;
  const count = element('button', 'conv-count');
  count.type = 'button';
  count.setAttribute('aria-expanded', 'false');
  count.setAttribute('aria-label', `Задач в беседе: ${tasks.length}`);
  count.append(element('span', 'conv-count-n', String(tasks.length)), icon('chevron', 'conv-count-icon'));

  const fold = () => {
    panel?.remove();
    panel = null;
    row.classList.remove('expanded');
    count.setAttribute('aria-expanded', 'false');
    if (expandedKey === key) { expandedKey = null; foldPrevious = null; }
  };
  const spread = () => {
    if (panel) return;
    if (expandedKey !== key) foldPrevious?.(); // one tile at a time
    panel = taskPanel(conversation, tasks, on);
    row.append(panel);
    row.classList.add('expanded');
    count.setAttribute('aria-expanded', 'true');
    expandedKey = key;
    foldPrevious = fold;
  };
  count.onclick = (event) => { event.stopPropagation(); if (panel) fold(); else spread(); };
  count.onkeydown = (event) => event.stopPropagation();

  const nodes = [];
  if (canAdd && on.newTask) {
    // «+» spreads the tile and puts the cursor into the field for a new task.
    nodes.push(iconButton('conv-add', 'plus', 'Новая задача', () => { spread(); panel.querySelector('.conv-newtask')?.focus(); }));
  }
  nodes.push(count);
  return { nodes, mount: () => { if (expandedKey === key) { panel = null; spread(); } } };
}
