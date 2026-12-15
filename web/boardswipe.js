// Moving a board sideways (owner, 2026-12-15). A finger pages the columns: the board follows it and settles on the next
// or the previous column; a touch in the left 15 % of the screen is the left panel's (swipezones.js, `data-edge-drawer`).
// A mouse drags the board by an empty place, or anywhere with the right button. A task carried by a hold is not a page.
const WIDE = '(min-width: 1100px)';
const PAGE_PX = 40;
const EDGE = 0.15;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const lifted = () => document.body.classList.contains('task-lifted');

// The column the board stands at, and where a page of `step` lands: its left edge in the board. Pure on numbers.
export function pageTarget(lefts, scroll, dx) {
  if (!lefts.length) return 0;
  let at = 0;
  lefts.forEach((left, index) => { if (Math.abs(left - scroll) < Math.abs(lefts[at] - scroll)) at = index; });
  const step = dx <= -PAGE_PX ? 1 : dx >= PAGE_PX ? -1 : 0;
  const to = Math.max(0, Math.min(lefts.length - 1, at + step));
  return lefts[to];
}

const columnLefts = (board) => {
  const first = board.firstElementChild?.offsetLeft ?? 0;
  return [...board.querySelectorAll('[data-column]')].map((box) => box.offsetLeft - first);
};

export function bindBoardSwipe(board) {
  board.dataset.edgeDrawer = '';
  let start = null; // { x, y, scroll, horizontal }
  board.addEventListener('touchstart', (event) => {
    start = null;
    if (event.touches.length !== 1 || matchMedia(WIDE).matches || lifted()) return;
    const touch = event.touches[0];
    if (touch.clientX < window.innerWidth * EDGE) return;
    start = { x: touch.clientX, y: touch.clientY, scroll: board.scrollLeft, horizontal: null };
  }, { passive: true });
  board.addEventListener('touchmove', (event) => {
    if (!start) return;
    if (lifted()) { start = null; board.style.scrollSnapType = ''; return; }
    const touch = event.touches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (start.horizontal === null) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      start.horizontal = Math.abs(dx) > Math.abs(dy);
      if (!start.horizontal) { start = null; return; }
      board.style.scrollSnapType = 'none';
    }
    if (event.cancelable) event.preventDefault();
    board.scrollLeft = start.scroll - dx;
  }, { passive: false });
  const end = (event) => {
    if (!start?.horizontal) { start = null; return; }
    const dx = (event.changedTouches[0]?.clientX ?? start.x) - start.x;
    const left = pageTarget(columnLefts(board), start.scroll, dx);
    start = null;
    board.scrollTo({ left, behavior: reduced() ? 'auto' : 'smooth' });
    // A smooth scroll a browser does not play (a hidden window) still lands on the column.
    setTimeout(() => { if (Math.abs(board.scrollLeft - left) > 2) board.scrollLeft = left; board.style.scrollSnapType = ''; }, 450);
  };
  board.addEventListener('touchend', end, { passive: true });
  board.addEventListener('touchcancel', () => { start = null; board.style.scrollSnapType = ''; }, { passive: true });
}

// A mouse drags the board: the left button by an empty place, the right one anywhere; the list scrolls up and down too.
const BUSY = '.board-card, button, input, textarea, select, a, form, .board-col-head[draggable="true"], .board-filter, .board-view-bar';
// One pan at a time, the window's listeners set once (a board is drawn again on every change).
let pan = null; // { board, id, x, y, left, top, moved, right, list }
let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener('pointermove', (event) => {
    if (!pan || event.pointerId !== pan.id) return;
    const { board } = pan;
    if (!event.buttons || !board.isConnected) { pan = null; board.classList.remove('panning'); return; }
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    if (!pan.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    if (!pan.moved) { pan.moved = true; board.classList.add('panning'); window.getSelection?.()?.removeAllRanges(); }
    board.scrollLeft = pan.left - dx;
    if (pan.list) pan.list.scrollTop = pan.top - dy;
  });
  const stop = () => {
    if (!pan) return;
    const { moved, right, board } = pan;
    pan = null;
    board.classList.remove('panning');
    // The right button that dragged opens no menu, not even a card's.
    if (moved && right) window.addEventListener('contextmenu', (event) => { event.preventDefault(); event.stopPropagation(); }, { once: true, capture: true });
  };
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
}

export function bindBoardPan(board, scroller = () => null) {
  listen();
  board.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || lifted()) return;
    const right = event.button === 2;
    if (!right && (event.button !== 0 || event.target.closest(BUSY))) return;
    const list = scroller();
    pan = { board, id: event.pointerId, x: event.clientX, y: event.clientY, left: board.scrollLeft, top: list?.scrollTop ?? 0, moved: false, right, list };
  });
}
