// The tabs of the task card (owner, 2026-12-24, docs/plans/2026-12-24-task-module-rework-design.md §5.1): the page — everything of the
// task in one scroll — and the conversation with its people; the tabs show only when there is someone to talk with. The input writes
// into the open tab: a record of «Ход работы», or a word to the person. Pure: tested in node. The card's fold (details.js) is the
// tab: 'page' | null (the talk).
export const CARD_TABS = {
  page: { icon: 'task', title: 'Задача' },
  talk: { icon: 'chat', title: 'Переписка' },
};

// The tabs of a part of the card: a phone — the page and the talk; a wide screen's centre (`talk`) — the talk, or «Ход работы»
// (`process`) when there is nobody to talk with, the page stands in the right panel (`page`, `side`: no tabs).
export function cardTabKeys({ part = null, talk = true } = {}) {
  if (part === 'page' || part === 'side') return [];
  if (part === 'talk') return [talk ? 'talk' : 'process'];
  return ['page', ...(talk ? ['talk'] : [])];
}

// The open tab for a fold: one the part has, else its first.
export function tabOfFold(fold, keys) {
  const key = fold === null ? 'talk' : fold;
  return keys.includes(key) ? key : keys[0] ?? null;
}

// The tab a task opens on: from a chat its «Переписка», else the one last open for it, else the page.
export const openingFold = ({ remembered, fromChat = false }) => (fromChat ? null : remembered !== undefined ? remembered : 'page');
