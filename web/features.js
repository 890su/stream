// What this copy of the client can do (CONCEPT.md §2.16): Stream has everything, the tasks app of other people has no chats,
// channels, Google, AI or «Система». The server names it in /capture-config.json (`app`); this module is the only place that
// reads it — the rest asks `has(name)`. A feature that is off is not shown (`data-feature` in index.html, styles.css) and
// asks the server for nothing. Without `app` in the answer everything is on. Pure but for markFeatures().
// `own` — the personal layer of Stream: notes, goals, contexts, reviews, filters, one's own projects (the tasks app has none, design 2026-12-25).
// A person of the tasks app has, each switched on by the owner and off by themselves (design docs/plans/2026-12-25-tasks-app-manager-design.md):
// `focus` — «Сегодня» and «Фокус» over all their tasks, `calendar` — «Календарь», `own_tasks` — their own tasks outside projects.
export const PERSON_FEATURES = ['focus', 'calendar', 'own_tasks'];
export const FEATURE_TITLES = { focus: 'Сегодня и Фокус', calendar: 'Календарь', own_tasks: 'Свои задачи' };
const ALL = ['chat', 'email', 'google', 'ai', 'system', 'orders', 'own', ...PERSON_FEATURES];

let current = { title: 'Stream', signin: 'token', on: new Set(ALL) };
let app = null; // what the server named; a person's set narrows it
let person = { granted: null, off: [] };

// `app` — { title, signin: 'token' | 'link', features: string[] }.
export function setFeatures(next) {
  app = next ?? null;
  current = app ? { title: app.title ?? 'Stream', signin: app.signin ?? 'token', on: new Set(app.features ?? ALL) } : { title: 'Stream', signin: 'token', on: new Set(ALL) };
  applyPerson();
}
// A person's own: `granted` — what the owner gave them (null — the app's set), `off` — what they switched off. Stream (no `app`) keeps everything.
export function setPersonFeatures({ granted = null, off = [] } = {}) {
  person = { granted, off };
  applyPerson();
}
function applyPerson() {
  if (!app) return;
  const base = (app.features ?? ALL).filter((name) => !PERSON_FEATURES.includes(name));
  current.on = new Set([...base, ...grantedFeatures().filter((name) => !person.off.includes(name))]);
}
// What a new word of the owner or the person changes: `merged` — to keep, `changed` — whether the app would show another set (then it reloads).
export function personChange(known, next) {
  const merged = { granted: next.granted === undefined ? known.granted : next.granted, off: next.off ?? known.off };
  const shown = ({ granted, off }) => (granted ?? app?.features ?? ALL).filter((name) => PERSON_FEATURES.includes(name) && !off.includes(name)).sort().join();
  return { merged, changed: shown(merged) !== shown(known) };
}
export const grantedFeatures = () => (person.granted ?? app?.features ?? ALL).filter((name) => PERSON_FEATURES.includes(name));
export const effectiveFeatures = () => [...current.on];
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
