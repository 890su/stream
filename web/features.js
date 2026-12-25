// What this copy of the client can do (CONCEPT.md §2.16): Stream has everything, the tasks app of other people has no chats,
// channels, Google, AI or «Система». The server names it in /capture-config.json (`app`); this module is the only place that
// reads it — the rest asks `has(name)`. A feature that is off is not shown (`data-feature` in index.html, styles.css) and
// asks the server for nothing. Without `app` in the answer everything is on. Pure but for markFeatures().
// `own` — the personal layer: one's own tasks, lists, notes, calendar (the tasks app has none, design 2026-12-25).
const ALL = ['chat', 'email', 'google', 'ai', 'system', 'orders', 'own'];

let current = { title: 'Stream', signin: 'token', on: new Set(ALL) };

// `app` — { title, signin: 'token' | 'link', features: string[] }.
export function setFeatures(app) {
  current = app ? { title: app.title ?? 'Stream', signin: app.signin ?? 'token', on: new Set(app.features ?? ALL) } : { title: 'Stream', signin: 'token', on: new Set(ALL) };
}
export const has = (name) => current.on.has(name);
export const appTitle = () => current.title;
// How a person gets in: the owner types a token, an invited person comes by a link (join.js).
export const signsInByLink = () => current.signin === 'link';
// The view the app opens on and the system back ends at: the conversation queue, without chats — the tasks.
export const rootView = () => (has('chat') ? 'home' : 'tasks');

// Names the features that are off on <html>, for the stylesheet.
export function markFeatures(root = document.documentElement) {
  root.dataset.without = [...ALL.filter((name) => !has(name)), ...(signsInByLink() ? ['token'] : ['link'])].join(' ');
}
