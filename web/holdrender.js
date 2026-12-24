// Redraws that wait while the owner is busy in a panel (2026-11-19): a live update rebuilds the left panel, the
// details or the centre, which would throw away a half-typed name or an open list of choices. While an input or a
// list of choices inside `box` is in use, `run()` is held and done once, when the owner leaves it.
// The checklist's item field and the board's «+ Задача» are left out: they keep focus to add one after another and
// want every redraw (the board keeps what is typed over it, boardview.js); so does the board's search, which
// filters while typed.
// The active field is asked directly (document.activeElement), not by `:focus`, which does not match while the
// window itself is not focused (another app on top, a split screen) — the redraw would throw the text away then.
// So is the input of a task's view on a computer (panelinput.js): its words wait for the task, the redraw puts the cursor back.
const TYPED = 'input:not(.checklist-add input, .board-add-form input, .board-filter-search), textarea:not(.side-input textarea), select';

export function holdRender(box, render) {
  let held = false;
  const busy = () => {
    const active = document.activeElement;
    return Boolean(box.querySelector('[data-holding]')) || Boolean(active && active !== document.body && box.contains(active) && active.matches(TYPED));
  };
  const release = () => {
    // Focus moves after focusout; check on the next turn.
    setTimeout(() => { if (held && !busy()) { held = false; render(); } }, 0);
  };
  box.addEventListener('focusout', release);
  box.addEventListener('click', release);
  return function run(...args) {
    if (busy()) { held = true; return undefined; }
    held = false;
    return render(...args);
  };
}

// Marks a list of choices as in use (`on`) so redraws wait; cleared when the choice is made or closed.
export function holding(node, on = true) {
  if (on) node.dataset.holding = ''; else delete node.dataset.holding;
}
