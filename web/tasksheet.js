// The sheet a long press on a task row opens (task card design §1): the task's title and the action bar (taskbar.js)
// sliding up from the bottom, without opening the card. A tap outside, the system back or any action closes it.
// `barContext` is the bar's context for a task — the card uses it too (taskdetails.js).
import { actionBar } from './taskbar.js';
import { inWork, isMineToDo } from './focus.js';
import { backStack } from './backclose.js';
import { reveal } from './motion.js';
import { answerable } from './participants.js';
import { icon } from './icons.js';
import { isOpen } from './taskfold.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export { answerable }; // a switched-off participant's personal chat is not answered from the task

// What the bar needs about a task: is it mine to do, the task in work, its messages, the chat to answer in.
export function barContext(task, { feed, quick, openConversation }) {
  const chat = feed.conversations().find((item) => answerable(item, task.muted) && item.tasks.some((other) => other.id === task.id));
  return {
    mine: isMineToDo(task), hasChat: Boolean(chat), views: feed.taskViews(task.id), current: inWork(feed.tasks()).current, quick,
    onReply: chat ? () => openConversation(chat.key) : null,
  };
}

let closeOpen = null; // one sheet at a time

// «Записать работу» above the bar (owner, 2026-12-14): the task's work log in its window (workswire.js).
function workButton(onClick) {
  const node = element('button', 'task-sheet-work');
  node.type = 'button';
  node.onclick = onClick;
  node.append(icon('edit', 'ui-icon'), 'Записать работу');
  return node;
}

export function openTaskSheet(task, deps) {
  closeOpen?.();
  const backdrop = element('div', 'task-sheet-backdrop');
  const sheet = element('div', 'task-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', `Действия: ${task.title}`);
  let release = null;
  const close = () => {
    if (!sheet.isConnected) return;
    backdrop.remove();
    sheet.remove();
    release?.();
    closeOpen = null;
  };
  sheet.append(element('p', 'task-sheet-title', task.title));
  if (deps.onWork && isOpen(task)) sheet.append(workButton(() => { close(); deps.onWork(task); }));
  sheet.append(actionBar(task, { ...barContext(task, deps), onDone: close }));
  backdrop.onclick = close;
  document.body.append(backdrop, sheet);
  reveal(sheet, 'translateY(24px)');
  release = backStack?.opened(close) ?? null;
  closeOpen = close;
  sheet.querySelector('.task-bar-button')?.focus({ preventScroll: true });
  return close;
}
