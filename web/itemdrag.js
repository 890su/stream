// The manual order of a task's subtasks (owner, 2026-12-06, Doit.im «Manual Sort»): a drag by ⠿ (mouse or finger)
// or ↑ ↓ on the focused handle moves an item; the new order is saved as `items_order` (checklist.js). `movedOrder` is
// pure (tested in node); `bindItemDrag` wires the handles.

// The ids after moving the item at `from` to `to` (clamped); the same array when nothing moves.
export function movedOrder(ids, from, to) {
  const target = Math.max(0, Math.min(ids.length - 1, to));
  if (from < 0 || from >= ids.length || from === target) return ids;
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved);
  return next;
}

// The row a pointer at `y` is over: the one whose vertical centre is nearest.
export function indexAt(centres, y) {
  let best = 0;
  centres.forEach((centre, index) => { if (Math.abs(centre - y) < Math.abs(centres[best] - y)) best = index; });
  return best;
}

// rows — the item rows in order, each with its ⠿ handle (`.item-handle`); ids — their ids; onOrder(ids) saves.
export function bindItemDrag(rows, ids, onOrder) {
  rows.forEach((row, from) => {
    const handle = row.querySelector('.item-handle');
    if (!handle) return;
    handle.addEventListener('keydown', (event) => {
      const delta = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
      if (!delta) return;
      event.preventDefault();
      const next = movedOrder(ids, from, from + delta);
      if (next !== ids) onOrder(next);
    });
    handle.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      row.classList.add('dragging');
      const centres = rows.map((each) => { const box = each.getBoundingClientRect(); return box.top + box.height / 2; });
      let to = from;
      const move = (moveEvent) => {
        to = indexAt(centres, moveEvent.clientY);
        rows.forEach((each, index) => each.classList.toggle('drop-target', index === to && to !== from));
      };
      const end = () => {
        handle.removeEventListener('pointermove', move);
        row.classList.remove('dragging');
        rows.forEach((each) => each.classList.remove('drop-target'));
        const next = movedOrder(ids, from, to);
        if (next !== ids) onOrder(next);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end, { once: true });
      handle.addEventListener('pointercancel', () => { to = from; end(); }, { once: true });
    });
  });
}
