// Resolves persisted panel modes and docked versus overlay navigation button transitions.
const MODES = ['conversations', 'tasks', 'notes'];

export const panelMode = (stored) => stored === 'contacts' ? 'conversations' : MODES.includes(stored) ? stored : 'tasks';

// Wide columns transfer the default on a second press; overlays only open, switch or close.
export function modePress(shown, pressed, docked, open = false) {
  if (docked) return shown === pressed ? 'default' : 'show';
  if (!open) return 'open';
  return shown === pressed ? 'close' : 'show';
}

// Where the panel's scroll goes to put a field (at `fieldTop`) at the top of the panel (at `boxTop`), a little below it.
export const fieldScroll = (current, fieldTop, boxTop, gap = 8) => Math.max(0, Math.round(current + fieldTop - boxTop - gap));
