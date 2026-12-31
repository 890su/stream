// The calendar's editing in the grid, the pointer side (design 2026-12-07, stage 2): drag a task (a block, or a line
// without a time from the side column) or an event of a calendar I may change onto an hour; a long press (or the
// right mouse button) on an empty hour offers «Задача на 14:00» / «Событие на 14:00». On a phone a drag starts after a
// hold of HOLD_MS without moving (a move before that is the grid's scroll or the calendar's swipe); with a mouse — after
// MOUSE_PX of move. While it lasts, the swipes and the grid's scroll stand still (`dragging`, calgesture.js) and a
// shadow with the new time follows the finger; dropped outside the grid, nothing changes. The arithmetic is
// caldrag.js; what to write — `actions` (CalActions, calparts.js).
// Owner 2026-12-31: a hold let go without moving (or the right mouse button) picks a block for stretching (calresize.js);
// a drop into the side column takes the time away — a task keeps its day, an event becomes all day — and an all-day
// event dragged from the column onto an hour lasts an hour. The grid shows the hours of `range` (calhours.js).
import { minuteAt, SNAP_MIN } from './caldrag.js';
import { clock, itemOf } from './calparts.js';
import { attachResize, resizing } from './calresize.js';
import { addDays } from './boxes.js';
import { popMenu } from './popmenu.js';
import { element } from './dom.js';

const HOLD_MS = 400;
const MOVE_PX = 8;
const MOUSE_PX = 5;
const AFTER_MS = 350; // the swipe and the click that end a drag do nothing

const state = { active: false, endedAt: 0 };
// Is a drag on (or has one just ended): calgesture.js and the clicks of the calendar stand still.
export const dragging = () => state.active || resizing() || Date.now() - state.endedAt < AFTER_MS;

// An all-day event of one day (a longer one stays where it is).
const oneDay = (event) => Boolean(event.allDay) && event.end === addDays(event.start, 1);

// Binds the editing to a day view `root` (calday.js) of `day`; `hourPx` — the grid's hour height; `range` — the hours shown.
export function attachPress(root, { day, hourPx, actions, range = { from: 0, to: 24 } }) {
  const grid = root.querySelector('.cal-grid');
  const hours = root.querySelector('.cal-hours');
  const side = root.querySelector('.cal-side-list');
  if (!grid || !hours) return;
  const offset = range.from * 60;
  const resize = attachResize(root, { day, hourPx, offset, actions });
  let press = null; // { x, y, item, node, mouse, held, started, grab, timer }
  let ghost = null;
  let lastPointer = 'mouse';
  const top = () => hours.getBoundingClientRect().top;
  const within = (node, x, y) => { if (!node) return false; const box = node.getBoundingClientRect(); return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom; };
  const inGrid = (x, y) => within(grid, x, y);
  const inSide = (x, y) => within(side, x, y);
  // The minute under `y`, inside the hours shown.
  const minuteOf = (y) => Math.min(range.to * 60 - SNAP_MIN, Math.max(offset, minuteAt(y - top(), hourPx) + offset));
  const movable = (item) => Boolean(item) && (item.kind === 'task'
    ? !item.done && Boolean(actions.moveTask)
    : (item.start !== null || oneDay(item.event)) && Boolean(actions.moveEvent) && Boolean(actions.canWrite?.(item.event.calendar)));
  const stretchable = (node, item) => Boolean(node?.classList.contains('cal-block')) && movable(item) && item.start !== null;
  const empty = (target) => hours.contains(target) && !target.closest('.cal-block');

  // The menu of an empty hour: a highlighted quarter and «Задача / Событие» at its time.
  function slotMenu(minute) {
    if (!actions.newTask && !actions.newEvent) return;
    hours.querySelector('.cal-slot')?.remove();
    const slot = element('div', 'cal-slot', clock(minute));
    slot.style.top = `${((minute - offset) * hourPx) / 60}px`;
    slot.style.height = `${(SNAP_MIN * 2 * hourPx) / 60}px`;
    hours.append(slot);
    const done = () => slot.remove();
    popMenu(slot, [
      ...(actions.newTask ? [{ icon: 'check', label: `Задача на ${clock(minute)}`, run: () => { done(); actions.newTask(day, minute); } }] : []),
      ...(actions.newEvent ? [{ icon: 'calendar', label: `Событие на ${clock(minute)}`, run: () => { done(); actions.newEvent(day, minute); } }] : []),
    ]);
    setTimeout(() => document.addEventListener('pointerdown', (event) => { if (!event.target.closest('.pop-menu')) done(); }, { capture: true, once: true }));
  }

  // A finger held still: an empty hour opens its menu; a thing is lifted — a move drags it, letting go picks it to stretch.
  function hold() {
    if (!press) return;
    clearTimeout(press.timer);
    if (!press.item) { const minute = minuteOf(press.y); finish(); slotMenu(minute); return; } // a hold on an empty hour
    press.held = true;
    navigator.vibrate?.(15);
    press.node.classList.add('cal-held');
  }

  function begin() {
    if (!press) return;
    clearTimeout(press.timer);
    press.node.classList.remove('cal-held');
    press.started = true;
    state.active = true;
    if (press.mouse) navigator.vibrate?.(15);
    press.node.classList.add('cal-dragging');
    ghost = element('div', `cal-ghost ${press.item.kind}`);
    ghost.append(element('span', 'cal-ghost-time'), element('span', 'cal-ghost-title', press.item.title));
    hours.append(ghost);
    follow(press.x, press.y);
  }

  // The shadow at the minute under `y`, less where the block was grabbed (a block keeps its place under the finger);
  // over the side column the shadow hides and the column lights up: «без времени».
  function follow(x, y) {
    const toSide = !inGrid(x, y) && inSide(x, y) && press.item.start !== null;
    side?.classList.toggle('cal-drop', toSide);
    ghost.hidden = toSide;
    const minute = minuteOf(y - press.grab);
    const length = press.item.start !== null && press.item.end !== null ? press.item.end - press.item.start : press.item.kind === 'event' ? 60 : 30;
    Object.assign(ghost.style, { top: `${((minute - offset) * hourPx) / 60}px`, height: `${(Math.max(20, length) * hourPx) / 60}px` });
    ghost.firstChild.textContent = clock(minute);
    return minute;
  }

  function finish() {
    side?.classList.remove('cal-drop');
    if (press) { clearTimeout(press.timer); press.node?.classList.remove('cal-dragging', 'cal-held'); }
    if (press?.started || press?.held) state.endedAt = Date.now();
    state.active = false;
    ghost?.remove();
    ghost = null;
    press = null;
  }

  root.addEventListener('pointerdown', (event) => {
    lastPointer = event.pointerType;
    if (event.button !== 0 || resize.pulling() || event.target.closest('.cal-check, .mini-cal, .pop-menu, .cal-handle')) return;
    const node = event.target.closest('.cal-block, .cal-line');
    const item = node ? itemOf(node) : null;
    if (!movable(item) && !(!node && empty(event.target))) return;
    const block = node?.classList.contains('cal-block') ? node.getBoundingClientRect() : null;
    press = { x: event.clientX, y: event.clientY, item: movable(item) ? item : null, node, mouse: event.pointerType === 'mouse', held: false, started: false, grab: block ? event.clientY - block.top : 0 };
    if (!press.mouse) press.timer = setTimeout(hold, HOLD_MS);
  });
  root.addEventListener('pointermove', (event) => {
    if (!press) return;
    if (!press.started) {
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      if (press.mouse && press.item && moved > MOUSE_PX) begin();
      else if (!press.mouse && moved > MOVE_PX) { if (press.held) begin(); else finish(); } // held — a drag; else a scroll or a swipe
      return;
    }
    event.preventDefault();
    follow(event.clientX, event.clientY);
  });
  root.addEventListener('pointerup', (event) => {
    if (press?.started) {
      const { item } = press;
      const x = event.clientX;
      const y = event.clientY;
      if (inGrid(x, y)) {
        const minute = follow(x, y);
        if (item.kind === 'task') actions.moveTask(item.task, day, minute);
        else actions.moveEvent(item.event, day, minute);
      } else if (inSide(x, y) && item.start !== null) {
        if (item.kind === 'task') actions.untimeTask?.(item.task, day);
        else actions.untimeEvent?.(item.event, day);
      }
    } else if (press?.held && stretchable(press.node, press.item)) {
      const { node, item } = press;
      finish();
      state.endedAt = Date.now(); // the click that follows opens nothing
      resize.select(node, item);
      return;
    }
    finish();
  });
  root.addEventListener('pointercancel', finish);
  // A selected word would start the browser's own drag and cancel ours (seen 2026-12-31).
  root.addEventListener('dragstart', (event) => event.preventDefault());
  // While dragging, the finger moves the shadow, not the page.
  root.addEventListener('touchmove', (event) => { if (press?.started || press?.held) event.preventDefault(); }, { passive: false });
  // A click that ends a drag opens nothing.
  root.addEventListener('click', (event) => { if (dragging()) { event.stopPropagation(); event.preventDefault(); } }, true);
  // The right mouse button on an empty hour — its menu, on a block — picked to stretch; a phone's long press is our own
  // hold (the system menu stays shut).
  root.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (lastPointer !== 'mouse') return;
    const node = event.target.closest('.cal-block');
    const item = node ? itemOf(node) : null;
    if (stretchable(node, item)) resize.select(node, item);
    else if (empty(event.target)) slotMenu(minuteOf(event.clientY));
  });
}
