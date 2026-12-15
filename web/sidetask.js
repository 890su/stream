// A task beside its list (task views design §7, owner 2026-12-14): where three columns fit, a task picked in a list, the
// dashboard or an open chat opens whole in the right panel; the centre stays where it was. ↑ ↓ — the next task of the
// list, Esc — the plan again. Its people open their own chat in the centre; «Вся переписка» — the old card over the
// centre (details.js showTask). `sideFits` and `neighbour` are pure.
import { partyConversation } from './cardtalk.js';

// Does a task open beside the centre: a list of tasks, the dashboard or an open chat (the queue keeps the whole card).
export const sideFits = ({ wide, mode, conversation = null }) => Boolean(wide && (mode === 'tasks' || mode === 'now' || (mode === 'conversations' && conversation)));

// The task `step` rows away from `id` in the order shown (`ids`); none past the ends.
export function neighbour(ids, id, step) {
  const at = ids.indexOf(id);
  if (at < 0) return ids[step > 0 ? 0 : ids.length - 1] ?? null;
  return ids[at + step] ?? null;
}

// The ids of the task rows the centre shows, top to bottom, once each.
export const shownTaskIds = (root = document.querySelector('#feed-list')) =>
  [...new Set([...(root?.querySelectorAll('[data-task]') ?? [])].map((node) => node.dataset.task))];

// The row of the task beside the list is lit; the others are not.
export function markShown(id, root = document.querySelector('#feed-list')) {
  for (const node of root?.querySelectorAll('[data-task]') ?? []) node.classList.toggle('side-open', node.dataset.task === id);
  if (id) root?.querySelector(`[data-task="${CSS.escape(id)}"]`)?.scrollIntoView?.({ block: 'nearest' });
}

// The conversation a person of the card opens in the centre.
export const chatKeyOf = (party, conversations) => partyConversation(party, conversations)?.key ?? null;

// ↑ ↓ and Esc while a task stands beside the list; typing, a menu or a window over the page keep their keys.
export function bindSideKeys({ active, move, close }) {
  document.addEventListener('keydown', (event) => {
    if (!active() || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"], dialog, .pop-menu')) return;
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); move(event.key === 'ArrowDown' ? 1 : -1); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
}
