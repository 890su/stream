// The task line of a conversation tile (owner, 2026-12-02): it only shows and leads to tasks. With one active task — its
// title after a box that is a mark and does not react; a tap opens the task's card. With more — «Активных задач: N ⌄»,
// which spreads the tile downwards with the titles, each opening its card. With none — no line. Linking, closing and
// adding live in the head of the open conversation (chattasks.js). Only one tile is spread at a time: spreading another
// folds the previous one; the spread tile stays spread across redraws (`expandedKey`). The tasks — tileTasks in convlist.js.
import { icon } from './icons.js';

let expandedKey = null; // the conversation whose tile is spread
let foldPrevious = null; // folds that tile

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, onClick, label) {
  const node = element('button', className);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  node.onclick = (event) => { event.stopPropagation(); onClick(); };
  node.onkeydown = (event) => event.stopPropagation();
  return node;
}

// Returns { line, mount } or null with no tasks: `line` goes into the tile, `mount()` runs once the tile is built (it
// spreads a tile that was spread before the redraw). `openTask(id)`; `guessed` — the first task is the AI's choice («?»).
export function tileTaskLine(row, conversation, tasks, { openTask, guessed = false }) {
  const key = conversation.key;
  if (tasks.length < 2 && expandedKey === key) expandedKey = null;
  if (!tasks.length) return null;
  if (tasks.length === 1) {
    const [task] = tasks;
    const line = button('conv-taskone', () => openTask(task.id), `Открыть задачу «${task.title}»`);
    const mark = element('span', 'conv-mark');
    mark.setAttribute('aria-hidden', 'true');
    line.append(mark, element('span', `conv-task${guessed ? ' guessed' : ''}`, `${task.title}${guessed ? ' ?' : ''}`));
    return { line, mount: () => {} };
  }
  let panel = null;
  const line = button('conv-many', () => { if (panel) fold(); else spread(); });
  line.setAttribute('aria-expanded', 'false');
  line.append(element('span', 'conv-many-text', `Активных задач: ${tasks.length}`), icon('chevron', 'conv-many-icon'));

  const fold = () => {
    panel?.remove();
    panel = null;
    line.setAttribute('aria-expanded', 'false');
    if (expandedKey === key) { expandedKey = null; foldPrevious = null; }
  };
  const spread = () => {
    if (panel) return;
    if (expandedKey !== key) foldPrevious?.(); // one tile at a time
    panel = element('div', 'conv-tasks');
    for (const task of tasks) {
      const item = button('conv-titem', () => openTask(task.id), `Открыть задачу «${task.title}»`);
      item.textContent = task.title;
      panel.append(item);
    }
    row.append(panel);
    line.setAttribute('aria-expanded', 'true');
    expandedKey = key;
    foldPrevious = fold;
  };
  return { line, mount: () => { if (expandedKey === key) spread(); } };
}
