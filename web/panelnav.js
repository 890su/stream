// Resolves section defaults and docked versus overlay navigation button transitions.
const MODES = ['conversations', 'tasks', 'notes'];

export const panelMode = (mode) => MODES.includes(mode) ? mode : 'conversations';
export const panelForView = (view) => ['now', 'feed'].includes(view) ? 'tasks' : panelMode(view);

// The section in front (bottomnav.js `navActive`: home, tasks, notes, plan) in the panel's terms.
export const sectionMode = (active) => active === 'home' ? 'conversations' : active;

// A press on a section button (owner, 2026-12-06). `current` — the section in front, `shown` — the panel's content.
// Another section opens its default in the centre at once, with no panel. The section in front keeps its view:
// an overlay panel opens on the first press and closes on the next; a docked one only shows that section.
export function modePress(current, shown, pressed, docked, open = false) {
  if (current !== pressed) return 'default';
  if (docked) return shown === pressed ? 'stay' : 'show';
  if (!open) return 'open';
  return shown === pressed ? 'close' : 'show';
}

// Where the panel's scroll goes to put a field (at `fieldTop`) at the top of the panel (at `boxTop`), a little below it.
export const fieldScroll = (current, fieldTop, boxTop, gap = 8) => Math.max(0, Math.round(current + fieldTop - boxTop - gap));
