// Which part of the task card opens (owner, 2026-12-24): a task opened from a chat opens on the talk (null), else on what was
// open last for it, the page by default. The card's fold (details.js) is 'page' | null (the talk). Pure: tested in node.
export const openingFold = ({ remembered, fromChat = false }) => (fromChat ? null : remembered !== undefined ? remembered : 'page');
