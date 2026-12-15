// Keys on a board (board design 2026-12-15, stage 3): on a focused card ↑ ↓ go along its column, ← → to the nearest
// card of the next column, Enter opens it (the card's own button), N — a new task in its column, Ctrl (⌘) + ← → moves
// it to the next column. Only a pointer with hover (a computer); the drag handle keeps its own ↑ ↓ (taskdrag.js).
export const KEYS_HINT = 'Клавиши: ↑ ↓ ← → — по карточкам, Enter — открыть, N — новая задача, Ctrl + ← → — в соседнюю колонку';

const cardsOf = (cell) => [...cell.querySelectorAll('.board-card')];
const mainOf = (card) => card?.querySelector('.task-main');

// The cell beside `cell` in its row (the board or a lane's row) that has cards, `step` −1 or +1.
function besideCell(cell, step) {
  const cells = [...cell.parentElement.children].filter((node) => node.classList.contains('board-col'));
  for (let at = cells.indexOf(cell) + step; at >= 0 && at < cells.length; at += step) if (cardsOf(cells[at]).length) return cells[at];
  return null;
}

// The card of `cell` closest in height to `card`.
function nearest(cell, card) {
  const y = card.getBoundingClientRect().top;
  return cardsOf(cell).reduce((best, other) => (Math.abs(other.getBoundingClientRect().top - y) < Math.abs(best.getBoundingClientRect().top - y) ? other : best));
}

// on: { move(taskId, step) — to the next column, add(cell) — a new task in the cell (its drop group) }.
export function bindBoardKeys(board, on) {
  if (typeof matchMedia === 'function' && !matchMedia('(hover: hover)').matches) return;
  board.addEventListener('keydown', (event) => {
    const main = event.target.closest?.('.task-main');
    const card = main?.closest('.board-card');
    if (!card || event.altKey) return;
    const cell = card.closest('.board-col');
    const list = cardsOf(cell);
    const at = list.indexOf(card);
    const go = (target) => { if (!target) return; event.preventDefault(); mainOf(target).focus(); mainOf(target).scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
    const mod = event.ctrlKey || event.metaKey;
    if (mod && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) { event.preventDefault(); on.move(card.dataset.task, event.key === 'ArrowRight' ? 1 : -1); return; }
    if (mod || event.shiftKey) return;
    if (event.key === 'ArrowDown') go(list[at + 1]);
    else if (event.key === 'ArrowUp') go(list[at - 1]);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { const other = besideCell(cell, event.key === 'ArrowRight' ? 1 : -1); if (other) go(nearest(other, card)); }
    else if (event.key === 'n' || event.key === 'N' || event.key === 'т' || event.key === 'Т') { event.preventDefault(); on.add(card.dataset.group); }
  });
}
