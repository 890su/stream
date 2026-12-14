// The system back closes what is open on top — a menu, a panel, a dialog — instead of leaving the app. Each open
// window pushes a history entry; back pops it and closes the newest window. A window closed by its own button
// takes its entry back quietly. The drawer, details and an open conversation keep their own entries (drawer.js,
// details.js, chatview.js); this is for everything else. A window opened while such a quiet back is still on its way
// (a menu closes and opens the next window) gets its entry once the back has landed — pushed earlier, it would be the
// one taken back. `createBackStack(win)` is tested with a fake window.

export function createBackStack(win) {
  const stack = []; // { close, live, pushed }
  const page = Math.random().toString(36).slice(2); // this load of the page: older entries are not ours
  const ours = () => (win.history.state?.page === page ? win.history.state.overlay : 0);
  let quiet = 0; // pops we caused ourselves, not the user's back

  let held = false; // entries wait: our back is on its way, or its popstate is still being heard by others
  const push = (entry) => { entry.pushed = true; win.history.pushState({ overlay: stack.indexOf(entry) + 1, page }, ''); };
  const flush = () => { held = false; if (!quiet) for (const entry of stack) if (!entry.pushed) push(entry); };

  win.addEventListener('popstate', () => {
    // Pushed after every listener of this popstate has read the entry it landed on.
    if (quiet) { quiet -= 1; if (!quiet && stack.some((entry) => !entry.pushed)) { held = true; setTimeout(flush, 0); } return; }
    // Close every window above the entry we landed on (one for a plain back).
    const depth = ours();
    while (stack.length > depth) {
      const top = stack.pop();
      top.live = false;
      top.close();
    }
  });

  // Call when a window opens with how to close it; call the returned function when it closes by itself.
  function opened(close) {
    const entry = { close, live: true, pushed: false };
    stack.push(entry);
    if (!quiet && !held) push(entry);
    return () => {
      if (!entry.live) return;
      entry.live = false;
      stack.splice(stack.indexOf(entry), 1);
      if (entry.pushed && ours()) { quiet += 1; win.history.back(); }
    };
  }

  // A window is still open: the pop was for one above it, and the page under them (a card, a chat, a view) stays as it is.
  return { opened, covers: () => stack.length > 0 };
}

// The browser's stack; dialogs opened with showModal() join it on their own.
export const backStack = typeof window === 'undefined' ? null : createBackStack(window);

export function watchDialogs(root = document) {
  for (const dialog of root.querySelectorAll('dialog')) {
    const show = dialog.showModal.bind(dialog);
    const hide = dialog.close.bind(dialog);
    let done = null;
    const release = () => { done?.(); done = null; };
    dialog.showModal = () => {
      show();
      release();
      done = backStack.opened(() => { done = null; hide(); });
    };
    // Closed by code (close()) or by a form with method="dialog" (the close event): the entry goes back either way.
    dialog.close = (value) => { hide(value); release(); };
    dialog.addEventListener('close', release);
  }
}
