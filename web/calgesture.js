// The calendar's gestures (calendar design 2026-12-07): swipes on the calendar become calnav.js gestures — vertical:
// the next ('up', the finger moves up) or previous ('down') day or week; horizontal: a day to its week (to the right),
// a week to the chosen day (to the left). A swipe that starts at a screen edge stays the app's (swipezones.js opens
// the panels): the root is a swipe object, so only the middle half is the calendar's. The hour grid scrolls by
// itself: a vertical swipe there turns the day only when the grid already stood at that edge. A move under
// TRIGGER_PX is a tap (a checkbox, a row, a day). On a computer: ↑/↓ or PageUp/PageDown — previous/next, ← — the
// week, → — the day; the wheel past the grid's edge (or anywhere in a week) — previous/next.
// `gestureOf` is pure (test/calgesture.test.ts); `attachGestures` binds it to the DOM.
import { TRIGGER_PX, zoneOf } from './swipezones.js';

// What a finished move means. `dx`, `dy` — the finger's move in px (y grows downwards); `view` — 'day' | 'week';
// `inGrid` — it started in the scrolling hour grid, which stood `atTop` / `atBottom` then. → Gesture or null.
export function gestureOf({ dx, dy, view, inGrid = false, atTop = false, atBottom = false }) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < TRIGGER_PX) return null;
  if (Math.abs(dx) > Math.abs(dy)) {
    if (dx > 0 && view === 'day') return 'toWeek';
    if (dx < 0 && view === 'week') return 'toDay';
    return null;
  }
  const gesture = dy < 0 ? 'up' : 'down';
  if (inGrid && !(gesture === 'up' ? atBottom : atTop)) return null; // the grid's own scroll
  return gesture;
}

const WHEEL_PX = 120; // the wheel past an edge, summed, that turns the page
const WHEEL_PAUSE_MS = 500; // one turn per wheel burst

// Binds the gestures to `root`. `view()` — the current view; `grid()` — the scrolling hour grid or null (a week);
// `onGesture(gesture)`; `busy()` — true while something else owns the finger (a drag, calpress.js). → detach().
export function attachGestures(root, { view, grid, onGesture, busy = () => false }) {
  root.dataset.swipeObject = '';
  root.tabIndex = 0;
  let start = null; // { x, y, inGrid, atTop, atBottom }
  let swallowClick = false;
  const edges = (scroller) => ({ atTop: scroller.scrollTop <= 0, atBottom: scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1 });

  const onStart = (event) => {
    const touch = event.touches[0];
    if (event.touches.length !== 1 || zoneOf(touch.clientX, window.innerWidth) !== 'middle') { start = null; return; }
    const scroller = grid();
    const inGrid = Boolean(scroller && scroller.contains(event.target));
    start = { x: touch.clientX, y: touch.clientY, inGrid, ...(inGrid ? edges(scroller) : { atTop: true, atBottom: true }) };
  };
  const onEnd = (event) => {
    if (!start) return;
    if (busy()) { start = null; return; }
    const touch = event.changedTouches[0];
    const gesture = gestureOf({ dx: touch.clientX - start.x, dy: touch.clientY - start.y, view: view(), ...start });
    start = null;
    if (!gesture) return;
    swallowClick = true; // the click that ends a swipe opens nothing
    setTimeout(() => { swallowClick = false; }, 400);
    onGesture(gesture);
  };
  const onClick = (event) => { if (swallowClick) { event.stopPropagation(); event.preventDefault(); swallowClick = false; } };

  const KEYS = { ArrowDown: 'up', PageDown: 'up', ArrowUp: 'down', PageUp: 'down', ArrowLeft: 'toWeek', ArrowRight: 'toDay' };
  const onKey = (event) => {
    const gesture = KEYS[event.key];
    if (busy()) return;
    if (!gesture || event.target.closest?.('input, textarea, [contenteditable]')) return;
    event.preventDefault();
    onGesture(gesture);
  };

  let wheel = 0;
  let wheelAt = 0;
  const onWheel = (event) => {
    const scroller = grid();
    if (scroller && scroller.contains(event.target)) {
      const { atTop, atBottom } = edges(scroller);
      if (!(event.deltaY > 0 ? atBottom : atTop)) { wheel = 0; return; } // the grid scrolls first
    }
    if (Date.now() - wheelAt < WHEEL_PAUSE_MS) return;
    wheel += event.deltaY;
    if (Math.abs(wheel) < WHEEL_PX) return;
    onGesture(wheel > 0 ? 'up' : 'down');
    wheel = 0;
    wheelAt = Date.now();
  };

  root.addEventListener('touchstart', onStart, { passive: true });
  root.addEventListener('touchend', onEnd);
  root.addEventListener('click', onClick, true);
  root.addEventListener('keydown', onKey);
  root.addEventListener('wheel', onWheel, { passive: true });
  return () => {
    root.removeEventListener('touchstart', onStart);
    root.removeEventListener('touchend', onEnd);
    root.removeEventListener('click', onClick, true);
    root.removeEventListener('keydown', onKey);
    root.removeEventListener('wheel', onWheel);
  };
}
