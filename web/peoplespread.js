// The gesture of the line of interlocutors (owner, 2026-12-02): a swipe up spreads it — every one of them, one per row;
// a swipe down on that field (from its top) folds it back. A mouse drags the same way. Choosing a tile folds it too
// (peoplerow.js). `swipeTurn` is pure.
const TURN_PX = 28;

// Whether the line is spread after a finger moved by (dx, dy); `atTop` — the spread list stood at its top.
export function swipeTurn(dx, dy, open, atTop) {
  if (Math.abs(dy) < TURN_PX || Math.abs(dy) < Math.abs(dx) * 1.2) return open;
  if (dy < 0) return true;
  return open && !atTop;
}

// `node` — the line; `isOpen()`, `atTop()`, `set(open)`. The click that ends a gesture does not choose a tile.
export function bindSpreadSwipe(node, { isOpen, atTop, set }) {
  let start = null;
  let turned = false;
  const begin = (x, y) => { start = { x, y, top: atTop() }; turned = false; };
  const end = (x, y) => {
    if (!start) return;
    const next = swipeTurn(x - start.x, y - start.y, isOpen(), start.top);
    start = null;
    if (next === isOpen()) return;
    turned = true;
    setTimeout(() => { turned = false; }, 0); // a click comes right after the release, or never
    set(next);
  };
  node.addEventListener('touchstart', (event) => {
    if (event.touches.length === 1) begin(event.touches[0].clientX, event.touches[0].clientY); else start = null;
  }, { passive: true });
  node.addEventListener('touchend', (event) => end(event.changedTouches[0].clientX, event.changedTouches[0].clientY), { passive: true });
  node.addEventListener('touchcancel', () => { start = null; }, { passive: true });
  node.addEventListener('mousedown', (event) => { if (event.button === 0) begin(event.clientX, event.clientY); });
  window.addEventListener('mouseup', (event) => end(event.clientX, event.clientY));
  node.addEventListener('click', (event) => { if (!turned) return; turned = false; event.preventDefault(); event.stopPropagation(); }, true);
}
