// The calendar's editing in the grid, the pointer side (design 2026-12-07, stage 2): drag a task (a block, or a line
// without a time from the side column) or an event of a calendar I may change onto an hour; a long press (or the
// right mouse button) on an empty hour offers «Задача на 14:00» / «Событие на 14:00». On a phone a drag starts after a
// hold of HOLD_MS without moving (a move before that is the grid's scroll or the calendar's swipe); with a mouse — after
// MOUSE_PX of move. While it lasts, the swipes and the grid's scroll stand still (`dragging`, calgesture.js) and a
// shadow with the new time follows the finger; dropped outside the grid, nothing changes. The arithmetic is
// caldrag.js; what to write — `actions` (CalActions, calparts.js).
import { minuteAt, SNAP_MIN } from './caldrag.js';
import { clock, itemOf } from './calparts.js';
import { popMenu } from './popmenu.js';
import { element } from './dom.js';

const HOLD_MS = 400;
const MOVE_PX = 8;
const MOUSE_PX = 5;
const AFTER_MS = 350; // the swipe and the click that end a drag do nothing

const state = { active: false, endedAt: 0 };
// Is a drag on (or has one just ended): calgesture.js and the clicks of the calendar stand still.
export const dragging = () => state.active || Date.now() - state.endedAt < AFTER_MS;

// Binds the editing to a day view `root` (calday.js) of `day`; `hourPx` — the grid's hour height.
export function attachPress(root, { day, hourPx, actions }) {
  const grid = root.querySelector('.cal-grid');
  const hours = root.querySelector('.cal-hours');
  if (!grid || !hours) return;
  let press = null; // { x, y, item, node, mouse, started, grab, timer }
  let ghost = null;
  let lastPointer = 'mouse';
  const top = () => hours.getBoundingClientRect().top;
  const inGrid = (x, y) => { const box = grid.getBoundingClientRect(); return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom; };
  const movable = (item) => Boolean(item) && (item.kind === 'task'
    ? !item.done && Boolean(actions.moveTask)
    : item.start !== null && Boolean(actions.moveEvent) && Boolean(actions.canWrite?.(item.event.calendar)));
  const empty = (target) => hours.contains(target) && !target.closest('.cal-block');

  // The menu of an empty hour: a highlighted quarter and «Задача / Событие» at its time.
  function slotMenu(minute) {
    if (!actions.newTask && !actions.newEvent) return;
    hours.querySelector('.cal-slot')?.remove();
    const slot = element('div', 'cal-slot', clock(minute));
    slot.style.top = `${(minute * hourPx) / 60}px`;
    slot.style.height = `${(SNAP_MIN * 2 * hourPx) / 60}px`;
    hours.append(slot);
    const done = () => slot.remove();
    popMenu(slot, [
      ...(actions.newTask ? [{ icon: 'check', label: `Задача на ${clock(minute)}`, run: () => { done(); actions.newTask(day, minute); } }] : []),
      ...(actions.newEvent ? [{ icon: 'calendar', label: `Событие на ${clock(minute)}`, run: () => { done(); actions.newEvent(day, minute); } }] : []),
    ]);
    setTimeout(() => document.addEventListener('pointerdown', (event) => { if (!event.target.closest('.pop-menu')) done(); }, { capture: true, once: true }));
  }

  function begin() {
    if (!press) return;
    clearTimeout(press.timer);
    if (!press.item) { const minute = minuteAt(press.y - top(), hourPx); finish(); slotMenu(minute); return; } // a hold on an empty hour
    press.started = true;
    state.active = true;
    navigator.vibrate?.(15);
    press.node.classList.add('cal-dragging');
    ghost = element('div', `cal-ghost ${press.item.kind}`);
    ghost.append(element('span', 'cal-ghost-time'), element('span', 'cal-ghost-title', press.item.title));
    hours.append(ghost);
    follow(press.y);
  }

  // The shadow at the minute under `y`, less where the block was grabbed (a block keeps its place under the finger).
  function follow(y) {
    const minute = minuteAt(y - top() - press.grab, hourPx);
    const length = press.item.start !== null && press.item.end !== null ? press.item.end - press.item.start : 30;
    Object.assign(ghost.style, { top: `${(minute * hourPx) / 60}px`, height: `${(Math.max(20, length) * hourPx) / 60}px` });
    ghost.firstChild.textContent = clock(minute);
    return minute;
  }

  function finish() {
    if (press) { clearTimeout(press.timer); press.node?.classList.remove('cal-dragging'); }
    if (press?.started) state.endedAt = Date.now();
    state.active = false;
    ghost?.remove();
    ghost = null;
    press = null;
  }

  root.addEventListener('pointerdown', (event) => {
    lastPointer = event.pointerType;
    if (event.button !== 0 || event.target.closest('.cal-check, .mini-cal, .pop-menu')) return;
    const node = event.target.closest('.cal-block, .cal-line');
    const item = node ? itemOf(node) : null;
    if (!movable(item) && !(!node && empty(event.target))) return;
    const block = node?.classList.contains('cal-block') ? node.getBoundingClientRect() : null;
    press = { x: event.clientX, y: event.clientY, item: movable(item) ? item : null, node, mouse: event.pointerType === 'mouse', started: false, grab: block ? event.clientY - block.top : 0 };
    if (!press.mouse) press.timer = setTimeout(begin, HOLD_MS);
  });
  root.addEventListener('pointermove', (event) => {
    if (!press) return;
    if (!press.started) {
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      if (press.mouse && press.item && moved > MOUSE_PX) begin();
      else if (!press.mouse && moved > MOVE_PX) finish(); // a scroll or a swipe
      return;
    }
    event.preventDefault();
    follow(event.clientY);
  });
  root.addEventListener('pointerup', (event) => {
    if (press?.started && inGrid(event.clientX, event.clientY)) {
      const minute = follow(event.clientY);
      const { item } = press;
      if (item.kind === 'task') actions.moveTask(item.task, day, minute);
      else actions.moveEvent(item.event, day, minute);
    }
    finish();
  });
  root.addEventListener('pointercancel', finish);
  // While dragging, the finger moves the shadow, not the page.
  root.addEventListener('touchmove', (event) => { if (press?.started) event.preventDefault(); }, { passive: false });
  // A click that ends a drag opens nothing.
  root.addEventListener('click', (event) => { if (dragging()) { event.stopPropagation(); event.preventDefault(); } }, true);
  // The right mouse button on an empty hour — its menu; a phone's long press is our own hold (the system menu stays shut).
  root.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (lastPointer === 'mouse' && empty(event.target)) slotMenu(minuteAt(event.clientY - top(), hourPx));
  });
}
