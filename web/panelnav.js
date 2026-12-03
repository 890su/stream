// Resolves persisted panel modes and docked versus overlay navigation button transitions.
const MODES = ['conversations', 'tasks', 'notes'];

export const panelMode = (stored) => stored === 'contacts' ? 'conversations' : MODES.includes(stored) ? stored : 'tasks';

// Wide columns transfer the default on a second press; overlays only open, switch or close.
export function modePress(shown, pressed, docked, open = false) {
  if (docked) return shown === pressed ? 'default' : 'show';
  if (!open) return 'open';
  return shown === pressed ? 'close' : 'show';
}
