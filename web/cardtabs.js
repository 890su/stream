// The task card's one row of tabs (owner, 2026-12-19; docs/plans/2026-12-19-task-card-v2-design.md, variant A): icons
// only — Задача · Переписка · Процесс · Лог — and the input follows the open tab: the talk answers the chosen person, the
// process writes a comment (and its work lines), the page and the log write nothing (a phone hides the input there).
// Pure: tested in node. The card's fold (details.js) is the tab: 'page' | null (the talk) | 'process' | 'log'.

export const CARD_TABS = {
  page: { icon: 'task', title: 'Задача' },
  talk: { icon: 'chat', title: 'Переписка' },
  process: { icon: 'pulse', title: 'Процесс' },
  log: { icon: 'history', title: 'Лог' },
};

// The tabs of a part of the card: a phone has them all; a wide screen's centre (`talk`) all but «Задача», which stays
// open in the right panel (`page`, no tabs); the panel beside a list (`side`) has no conversation. `chats` — the app has
// chats (the tasks app has none: no «Переписка»).
export function cardTabKeys({ part = null, chats = true } = {}) {
  if (part === 'page') return [];
  if (part === 'side') return ['page', 'process', 'log'];
  return [...(part === 'talk' ? [] : ['page']), ...(chats ? ['talk'] : []), 'process', 'log'];
}

// The open tab for a fold: one the part has, else its first.
export function tabOfFold(fold, keys) {
  const key = fold === null ? 'talk' : fold;
  return keys.includes(key) ? key : keys[0] ?? null;
}
// The fold of a tab.
export const foldOfTab = (key) => (key === 'talk' ? null : key);

// The tab a task opens on: from a chat its «Переписка», else the one last open for it, else «Задача».
export const openingFold = ({ remembered, fromChat = false }) => (fromChat ? null : remembered !== undefined ? remembered : 'page');

// Whether the input writes on this tab (a phone hides it elsewhere).
export const writesHere = (key) => key === 'talk' || key === 'process';
