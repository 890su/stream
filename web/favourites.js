// Finds conversations for pinned shortcuts and search in the left panel.
export const favourites = (items) => items.filter((item) => item.pinned && item.item?.chat_id !== undefined)
  .map((item) => ({ key: `tg:${item.item.chat_id}`, title: item.title }));

export function searchConversations(conversations, query) {
  const text = query.trim().toLowerCase();
  if (!text) return [];
  const number = /^[+\d ()-]+$/.test(text) ? text.replace(/\D/g, '') : '';
  return conversations.filter(({ key, title, parts }) => key !== 'me' && !key.startsWith('task:')
    && (title.toLowerCase().includes(text) || parts?.some((p) => p.title.toLowerCase().includes(text)
      || p.key.startsWith('mail:') && p.key.slice(5).includes(text) || number && p.key.startsWith('tel:') && p.key.slice(4).includes(number)) || (number && key.startsWith('tel:') && key.slice(4).includes(number))))
    .sort((a, b) => Date.parse(b.last) - Date.parse(a.last));
}
