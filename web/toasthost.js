// Where the toast stands: a modal window covers the page, so a toast left in the body is drawn under it and never seen
// (owner, 2026-12-03: «нету статуса после ввода пароля» on «Система»). The toast moves into the window on top and back
// when that window closes. `topWindow` is pure — tested in node.

// The window on top: the one holding the focus (windows under a modal one cannot take it), else the last in the page.
export const topWindow = (windows, focused) => windows.find((item) => item.contains(focused)) ?? windows.at(-1) ?? null;

export function overWindows(toast) {
  const host = topWindow([...document.querySelectorAll('dialog:modal')], document.activeElement) ?? document.body;
  if (toast.parentElement === host) return;
  host.append(toast);
  if (host !== document.body) host.addEventListener('close', () => { if (toast.parentElement === host) document.body.append(toast); }, { once: true });
}
