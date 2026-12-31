// Stretching a thing in the calendar's day (owner 2026-12-31): a long press without moving (or the right mouse button)
// on a task or an event I may change picks it — a frame and two handles, on its top and bottom edge. Pulling a handle
// moves that edge by 15 minutes, the other stays (resizeSpan, caldrag.js); let go — a task gets its start and estimate,
// an event its times (`actions.resizeTask` / `resizeEvent`, calwire.js). A press anywhere else lets it go. The pick is
// made by calpress.js (`select`); this module only draws the handles and follows them.
import { minuteAt, resizeSpan } from './caldrag.js';
import { clock } from './calparts.js';
import { element } from './dom.js';

const AFTER_MS = 350;
const state = { pulling: false, endedAt: 0 };
// Is an edge being pulled (or just let go): the swipes, the grid's scroll and the clicks stand still.
export const resizing = () => state.pulling || Date.now() - state.endedAt < AFTER_MS;

// Binds stretching to a day view `root`: `offset` — the minute at the top of the hours shown.
export function attachResize(root, { day, hourPx, offset, actions }) {
  const hours = root.querySelector('.cal-hours');
  let chosen = null; // { node, item }
  let pull = null; // { edge, span, start }
  const at = (minutes) => `${(minutes * hourPx) / 60}px`;

  function clear() {
    if (!chosen) return;
    chosen.node.classList.remove('cal-chosen');
    for (const handle of chosen.node.querySelectorAll('.cal-handle')) handle.remove();
    chosen = null;
  }

  function select(node, item) {
    clear();
    chosen = { node, item };
    node.classList.add('cal-chosen');
    for (const edge of ['top', 'bottom']) {
      const handle = element('span', `cal-handle ${edge}`);
      handle.dataset.edge = edge;
      handle.title = edge === 'top' ? 'Потяните — начало' : 'Потяните — конец';
      node.append(handle);
    }
  }

  // The block drawn at its new span while the edge moves.
  function paint(span) {
    const { node } = chosen;
    Object.assign(node.style, { top: at(span.start - offset), height: at(Math.max(20, span.end - span.start)) });
    const time = node.querySelector('.cal-block-time');
    if (time) time.textContent = `${clock(span.start)}–${clock(span.end)}`;
  }

  // Captured first: a handle is ours, a press elsewhere lets the pick go (and goes on to calpress.js).
  root.addEventListener('pointerdown', (event) => {
    const handle = event.target.closest('.cal-handle');
    if (handle && chosen) {
      event.preventDefault();
      event.stopPropagation();
      pull = { edge: handle.dataset.edge, span: { start: chosen.item.start, end: chosen.item.end } };
      state.pulling = true;
      try { handle.setPointerCapture?.(event.pointerId); } catch { /* no such pointer: the root still hears the moves */ }
      return;
    }
    if (chosen && !chosen.node.contains(event.target)) clear();
  }, true);
  root.addEventListener('pointermove', (event) => {
    if (!pull) return;
    event.preventDefault();
    pull.span = resizeSpan(chosen.item, pull.edge, minuteAt(event.clientY - hours.getBoundingClientRect().top, hourPx) + offset);
    paint(pull.span);
  }, true);
  const end = () => {
    if (!pull) return;
    const { span } = pull;
    const { item } = chosen;
    pull = null;
    state.pulling = false;
    state.endedAt = Date.now();
    if (span.start === item.start && span.end === item.end) return;
    if (item.kind === 'task') actions.resizeTask?.(item.task, day, span.start, span.end);
    else actions.resizeEvent?.(item.event, day, span.start, span.end);
  };
  root.addEventListener('pointerup', end, true);
  root.addEventListener('pointercancel', () => { if (pull) { paint({ start: chosen.item.start, end: chosen.item.end }); pull = null; state.pulling = false; } }, true);
  root.addEventListener('touchmove', (event) => { if (pull) event.preventDefault(); }, { passive: false });

  return { select, clear, pulling: () => Boolean(pull) };
}
