// Dragging a task row by its handle (owner, 2026-11-30, like Doit.im): anywhere in its list, into another day of
// «Запланировано», onto a box, a project or a goal in the left panel. The handle takes the pointer at once (no long press:
// it has `touch-action: none`), a ghost follows it, a line shows where it lands; near the list's edges the list
// scrolls. ↑ / ↓ on the focused handle move the row by one. What a drop changes is the caller's (`onDrop`). On a touch screen
// the handle is hidden and the «Готово» mark drags the row (dragByMark, owner 2026-12-02).

function scrollParent(node) {
  for (let at = node.parentElement; at; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (/(auto|scroll)/.test(style.overflowY) && at.scrollHeight > at.clientHeight) return at;
  }
  return document.scrollingElement;
}

const MARKS = ['drop-before', 'drop-after', 'drop-into'];

// The left edge of a phone (owner, 2026-12-15): a task carried into the left 15 % opens the left panel, so it can be
// dropped on a box, a project or a goal there; the panel closes when the drag ends. Set by app.js.
export const EDGE_SHARE = 0.15;
let edge = { open: () => false, close: () => {} };
export function setDragEdge(hooks) { edge = { ...edge, ...hooks }; }
const clear = () => { for (const node of document.querySelectorAll(MARKS.map((mark) => `.${mark}`).join(','))) node.classList.remove(...MARKS); };

// Where the pointer is: a task row (before or after it), a box or a project of the panel, or nothing.
function targetAt(x, y, item) {
  const under = document.elementFromPoint(x, y);
  const row = under?.closest('.task-item[data-task]');
  if (row && row.dataset.task !== item.dataset.task && row.dataset.group !== undefined) {
    const rect = row.getBoundingClientRect();
    return { node: row, mark: y < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after', target: row.dataset.task, group: row.dataset.group };
  }
  // A group of the matrix, a year or a goal (horizons.js), empty ones too: the task goes to its end.
  const group = under?.closest('[data-drop-group]');
  if (group && group.dataset.dropGroup !== item.dataset.group) return { node: group, mark: 'drop-into', target: null, group: group.dataset.dropGroup };
  const box = under?.closest('[data-drop-box]');
  if (box) return { node: box, mark: 'drop-into', box: box.dataset.dropBox };
  const project = under?.closest('[data-drop-project]');
  if (project) return { node: project, mark: 'drop-into', project: project.dataset.dropProject };
  const goal = under?.closest('[data-drop-goal]');
  if (goal) return { node: goal, mark: 'drop-into', goal: goal.dataset.dropGoal };
  return null;
}

// The drag of one row, started by a pointer on `source` (the handle, or the «Готово» mark of a phone). `onDrop({ target,
// place, group } | { box } | { project } | { goal })`. `wasDrag()` — a drag just ended: the click that follows it is not a tap.
function dragCore(item, onDrop) {
  let drag = null;
  let justDragged = false;

  const stop = (drop) => {
    if (!drag) return;
    const { ghost, found, timer, opened } = drag;
    document.body.classList.remove('task-lifted');
    if (opened) setTimeout(() => edge.close(), found?.box || found?.project || found?.goal ? 250 : 0);
    cancelAnimationFrame(timer);
    ghost?.remove();
    item.classList.remove('dragging');
    clear();
    if (ghost) { justDragged = true; setTimeout(() => { justDragged = false; }, 400); }
    drag = null;
    if (!drop || !found) return;
    if (found.target) onDrop({ target: found.target, place: found.mark === 'drop-before' ? 'before' : 'after', group: found.group });
    else if (found.group) onDrop({ target: null, place: 'after', group: found.group });
    else if (found.box) onDrop({ box: found.box });
    else if (found.project) onDrop({ project: found.project });
    else if (found.goal) onDrop({ goal: found.goal });
  };

  // Near the top or bottom edge of the list, it scrolls while the pointer stays there.
  const edgeScroll = () => {
    if (!drag) return;
    const area = drag.scroller === document.scrollingElement ? { top: 0, bottom: innerHeight } : drag.scroller.getBoundingClientRect();
    const step = drag.y < area.top + 48 ? -12 : drag.y > area.bottom - 48 ? 12 : 0;
    if (step) drag.scroller.scrollBy(0, step);
    drag.timer = requestAnimationFrame(edgeScroll);
  };

  // The drag listens on the window, not on the handle: a live update can re-render the list and drop the handle from the
  // page mid-drag, and then no release ever reached it — the ghost stayed stuck to the screen (owner, 2026-12-02).
  const ends = (drop) => () => { unlisten(); stop(drop); };
  const onUp = ends(true);
  const onCancel = ends(false);
  const onKey = (event) => { if (event.key === 'Escape') onCancel(); };
  const onMove = (event) => {
    if (!drag) return;
    if (event.pointerId !== drag.id) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) { onCancel(); return; } // the release was lost (left the window, a menu)
    move(event);
  };
  function unlisten() {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('blur', onCancel);
    window.removeEventListener('keydown', onKey);
  }

  // `from` — the point the press began at (a held finger starts the drag on a later move); `force` — not a button press.
  function begin(event, source, { from = null, force = false } = {}) {
    if ((!force && event.button !== 0) || drag) return;
    for (const stray of document.querySelectorAll('.task-ghost')) stray.remove();
    event.preventDefault();
    event.stopPropagation(); // not a swipe, not a long press of the row
    try { source.setPointerCapture(event.pointerId); } catch { /* the window listeners carry the drag */ }
    const rect = item.getBoundingClientRect();
    const x0 = from?.x ?? event.clientX;
    const y0 = from?.y ?? event.clientY;
    drag = { id: event.pointerId, x0, y0, y: event.clientY, dy: y0 - rect.top, rect, ghost: null, found: null, scroller: scrollParent(item), timer: 0, opened: false };
    document.body.classList.add('task-lifted');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onKey);
  }
  function move(event) {
    drag.y = event.clientY;
    if (!drag.ghost) {
      if (Math.abs(event.clientY - drag.y0) < 4 && Math.abs(event.clientX - drag.x0) < 4) return;
      const ghost = item.cloneNode(true);
      ghost.classList.add('task-ghost');
      Object.assign(ghost.style, { position: 'fixed', left: `${drag.rect.left}px`, width: `${drag.rect.width}px`, top: '0', margin: '0', pointerEvents: 'none', zIndex: '1000' });
      document.body.append(ghost);
      item.classList.add('dragging');
      drag.ghost = ghost;
      drag.timer = requestAnimationFrame(edgeScroll);
    }
    drag.ghost.style.transform = `translate(${event.clientX - drag.x0}px, ${event.clientY - drag.dy}px)`;
    if (!drag.opened && event.clientX < window.innerWidth * EDGE_SHARE && edge.open()) drag.opened = true;
    clear();
    drag.found = targetAt(event.clientX, event.clientY, item);
    drag.found?.node.classList.add(drag.found.mark);
  }
  return { begin, move: (event) => { if (drag) move(event); }, active: () => Boolean(drag), wasDrag: () => justDragged };
}

// The whole row is carried (owner, 2026-12-15): a finger after a hold (a still press of 400 ms, then a move; let go
// without moving — the action sheet, `onHold`), a mouse by any place of the row that is not a button of its own. A
// short move of a finger before the hold is a scroll or a swipe, not a drag.
const HOLD_MS = 400;
const SLOP_PX = 8;
const OWN = '.task-check, .task-now, .task-drag, .board-move, .task-when, a, input, textarea, select';
export function dragByHold(item, onDrop, { onHold = null } = {}) {
  const core = dragCore(item, onDrop);
  let press = null; // { id, x, y, type, armed, timer }
  const reset = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', release);
    if (!press) return;
    clearTimeout(press.timer);
    item.classList.remove('lifted');
    press = null;
  };
  item.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest(OWN) || core.active()) return;
    reset();
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, type: event.pointerType, armed: event.pointerType === 'mouse', timer: 0 };
    // The window hears the moves: a quick mouse leaves the row before its first move reaches it.
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', release);
    if (press.type !== 'mouse') press.timer = setTimeout(() => { if (!press) return; press.armed = true; item.classList.add('lifted'); document.body.classList.add('task-lifted'); navigator.vibrate?.(10); }, HOLD_MS);
  });
  function onMove(event) {
    if (!press || event.pointerId !== press.id || core.active()) return;
    const far = Math.abs(event.clientX - press.x) > (press.type === 'mouse' ? 4 : SLOP_PX) || Math.abs(event.clientY - press.y) > (press.type === 'mouse' ? 4 : SLOP_PX);
    if (!far) return;
    if (!press.armed) { reset(); return; } // moved before the hold: a scroll or a swipe
    if (press.type === 'mouse' && !(event.buttons & 1)) { reset(); return; }
    const from = { x: press.x, y: press.y };
    item.classList.remove('lifted');
    window.getSelection?.()?.removeAllRanges();
    press = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', release);
    core.begin(event, item, { from, force: true });
    core.move(event);
  }
  function release(event) {
    if (!press || event.pointerId !== press.id) return;
    const held = press.armed && press.type !== 'mouse';
    reset();
    document.body.classList.remove('task-lifted');
    if (held && onHold) { suppressClick = true; onHold(); }
  }
  let suppressClick = false;
  item.addEventListener('pointercancel', () => { reset(); if (!core.active()) document.body.classList.remove('task-lifted'); });
  // A held finger must not scroll the list.
  item.addEventListener('touchmove', (event) => { if ((press?.armed || core.active()) && event.cancelable) event.preventDefault(); }, { passive: false });
  // A right click of a mouse opens the action sheet; a long touch keeps it for the hold above.
  item.addEventListener('contextmenu', (event) => {
    if (event.target.closest(OWN)) return;
    event.preventDefault();
    if (!press && onHold && !core.active() && event.pointerType !== 'touch' && !document.body.classList.contains('task-lifted')) onHold(event);
  });
  item.addEventListener('click', (event) => { if (core.wasDrag() || suppressClick) { suppressClick = false; event.stopPropagation(); event.preventDefault(); } }, true);
}

// The handle of one row (a mouse; a phone hides it and drags by the mark — dragByMark).
export function dragHandle(item, task, onDrop) {
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'task-drag';
  handle.textContent = '⠿';
  handle.setAttribute('aria-label', `Перетащить: ${task.title}`);
  handle.title = 'Перетащить (↑ ↓ — на одну строку)';
  const core = dragCore(item, onDrop);
  handle.addEventListener('pointerdown', (event) => core.begin(event, handle));
  handle.addEventListener('click', (event) => event.stopPropagation());
  handle.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const rows = [...(item.parentElement?.querySelectorAll(`.task-item[data-group="${CSS.escape(item.dataset.group ?? '')}"]`) ?? [])];
    const next = rows[rows.indexOf(item) + (event.key === 'ArrowUp' ? -1 : 1)];
    if (next) onDrop({ target: next.dataset.task, place: event.key === 'ArrowUp' ? 'before' : 'after', group: item.dataset.group, keyboard: true });
  });
  return handle;
}

// A phone drags a row by its «Готово» mark (owner, 2026-12-02): the handle is hidden there and the title gets its room.
// A tap on the mark still finishes the task; once the finger has moved, it is a drag and the click after it is dropped.
// Only touch and pen start it — a mouse has the handle.
export function dragByMark(item, mark, onDrop) {
  const core = dragCore(item, onDrop);
  mark.addEventListener('pointerdown', (event) => { if (event.pointerType !== 'mouse') core.begin(event, mark); });
  mark.addEventListener('click', (event) => { if (core.wasDrag()) { event.stopPropagation(); event.preventDefault(); } }, true);
}
