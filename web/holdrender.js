// Redraws that wait while the owner is busy in a panel (2026-11-19): a live update rebuilds the left panel, the
// details or the centre, which would throw away a half-typed name or an open list of choices. While an input or a
// list of choices inside `box` is in use, `run()` is held and done once, when the owner leaves it.
// Also here: one redraw at a time (`serialRender`) and live events in batches (`gathered`).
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

// One redraw at a time (2026-12-28): a rebuild reads the whole journal (about a second on a long one), and a burst —
// read marks, their echoes, a channel's reconciliation — used to start one rebuild per event. Calls that arrive while
// a redraw runs are folded into one more, started when it ends; every caller waits for the redraw that covers it.
// Folded options: any `bottom`, `quiet` only if all were quiet, otherwise the latest given value (false = not given).
const foldOptions = (a, b) => {
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) if (value !== undefined && value !== null && value !== false) out[key] = value;
  out.quiet = Boolean(a.quiet) && Boolean(b.quiet);
  return out;
};

export function serialRender(render) {
  let running = false;
  let next = null; // { options, promise, resolve, reject }
  const start = (options) => {
    running = true;
    return (async () => {
      try { return await render(options); }
      finally {
        running = false;
        if (next) { const queued = next; next = null; start(queued.options).then(queued.resolve, queued.reject); }
      }
    })();
  };
  return function run(options) {
    if (!running) return start(options);
    if (next) next.options = foldOptions(next.options, options ?? {});
    else {
      let resolve, reject;
      const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
      next = { options: { ...(options ?? {}), quiet: Boolean(options?.quiet) }, promise, resolve, reject };
    }
    return next.promise;
  };
}

// Items that arrive in one turn of the event loop (a chunk of the live stream) are handled as one batch; every caller
// waits for its batch. Handled one by one, each live event waited for its own write while a redraw held the thread.
export function gathered(handle) {
  let inbox = [];
  let flushing = null;
  return function add(item) {
    inbox.push(item);
    flushing ??= (async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const batch = inbox;
      inbox = [];
      flushing = null;
      return handle(batch);
    })();
    return flushing;
  };
}

// Marks a list of choices as in use (`on`) so redraws wait; cleared when the choice is made or closed.
export function holding(node, on = true) {
  if (on) node.dataset.holding = ''; else delete node.dataset.holding;
}
