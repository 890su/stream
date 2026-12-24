// The actions of a task without opening its card: a long press on its row (task card design §1) slides a sheet up from the
// bottom of a phone; a right click on a computer opens the same bar beside the row — under it, above it near the bottom of
// the screen (owner, 2026-12-24). A tap outside, Esc, the system back or any action closes it.
// `barContext` is the bar's context for a task — the card uses it too (taskdetails.js).
import { actionBar } from './taskbar.js';
import { inWork, isMineToDo } from './focus.js';
import { backStack } from './backclose.js';
import { reveal } from './motion.js';
import { answerable } from './participants.js';
import { writeRow } from './quickwrite.js';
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

const GAP = 6;
const EDGE = 8;
// Where the window stands beside a row: under it, above when there is no room; `side` — where it stands now, kept while it
// fits, so that a second level does not throw it over. `x` — the pointer. Pure, tested in node.
export function placeBeside(row, size, view, { x = row.left, side = 'below' } = {}) {
  const fits = { below: row.bottom + GAP + size.height <= view.height - EDGE, above: row.top - GAP - size.height >= EDGE };
  const other = side === 'below' ? 'above' : 'below';
  const to = fits[side] || !fits[other] ? side : other;
  const top = to === 'below' ? row.bottom + GAP : row.top - GAP - size.height;
  const clamp = (value, room) => Math.max(EDGE, Math.min(value, room - EDGE));
  return { side: to, left: clamp(Math.max(row.left, x - 24), view.width - size.width), top: clamp(top, view.height - size.height) };
}
const beside = () => matchMedia('(min-width: 900px), (hover: hover) and (pointer: fine)').matches;

let closeOpen = null; // one sheet at a time

// `deps.at` — { item, x }: the row it was opened on and the pointer; `deps.writer` — a field for a subtask, work or a note (quickwrite.js).
export function openTaskSheet(task, deps) {
  closeOpen?.();
  const item = deps.at?.item?.isConnected && beside() ? deps.at.item : null;
  const backdrop = element('div', 'task-sheet-backdrop');
  const sheet = element('div', 'task-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', `Действия: ${task.title}`);
  let release = null;
  let watch = null;
  let marked = item;
  // A redrawn list may move the row: it is marked anew, and the window, staying put, says whose it is.
  const follow = () => {
    if (!item || !sheet.isConnected) return;
    const row = [...document.querySelectorAll('.task-item')].find((node) => node.dataset.task === task.id && node.offsetParent) ?? null;
    if (row !== marked) { marked?.classList.remove('has-menu'); row?.classList.add('has-menu'); marked = row; }
    sheet.classList.toggle('moved', !row || Math.abs(row.getBoundingClientRect().top - top) > 4);
  };
  let top = 0;
  const redrawn = new MutationObserver(follow);
  const close = () => {
    if (!sheet.isConnected) return;
    backdrop.remove();
    sheet.remove();
    watch?.disconnect();
    redrawn.disconnect();
    marked?.classList.remove('has-menu');
    document.removeEventListener('keydown', onKey, true);
    release?.();
    closeOpen = null;
  };
  sheet.append(element('p', 'task-sheet-title', task.title));
  const now = () => deps.feed.task(task.id) ?? task;
  const drawBar = () => actionBar(now(), { ...barContext(now(), deps), onDone: close });
  let bar = drawBar();
  const write = deps.writer && isOpen(task) && !task.filed ? writeRow(now, deps.writer, {
    onWriting: (on) => { bar.hidden = on; },
    onSaved: () => { const next = drawBar(); bar.replaceWith(next); bar = next; },
  }) : null;
  if (write) sheet.append(write.node);
  sheet.append(bar);
  const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  backdrop.onclick = close;
  // A right click on another row goes straight to that row.
  backdrop.oncontextmenu = (event) => {
    event.preventDefault();
    close();
    const { clientX, clientY } = event;
    if (item) document.elementFromPoint(clientX, clientY)?.closest('.task-item, [data-swipe-object]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }));
  };
  document.body.append(backdrop, sheet);
  write?.shape(); // words not sent last time
  if (item) {
    const row = item.getBoundingClientRect(); // kept: a live update may redraw the row
    top = row.top;
    item.classList.add('has-menu');
    redrawn.observe(item.closest('main') ?? item.parentElement, { childList: true, subtree: true });
    backdrop.classList.add('clear');
    sheet.classList.add('beside');
    let side = 'below';
    const place = () => {
      const at = placeBeside(row, { width: sheet.offsetWidth, height: sheet.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, { x: deps.at.x, side });
      side = at.side;
      sheet.classList.toggle('above', side === 'above');
      sheet.style.left = `${at.left}px`;
      sheet.style.top = `${at.top}px`;
    };
    place();
    watch = new ResizeObserver(place); // a second level opened or closed
    watch.observe(sheet);
  }
  reveal(sheet, item ? 'translateY(4px)' : 'translateY(24px)');
  release = backStack?.opened(close) ?? null;
  closeOpen = close;
  // A computer writes at once; on a phone the keyboard waits for a tap on the field.
  (item && write ? write.input : bar.querySelector('.task-bar-button'))?.focus({ preventScroll: true });
  return close;
}
