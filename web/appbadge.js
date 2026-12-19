// The count on the app's icon and the notices of chats read since (owner, 2026-12-19; src/push/chatnotices.ts). While the app is open it
// knows better than the server: the icon shows the chats with unread messages, and a chat's notice leaves the phone's shade once the chat
// is read here or on another device.

// Pure: the tags of shown notices whose chat has nothing unread now. `unreadOf(key)` — null for a chat the app does not know.
export function readNotices(tags, unreadOf) {
  return tags.filter((tag) => tag?.startsWith('chat:') && unreadOf(tag.slice(5)) === 0);
}

let last = null;
// `chats` — the conversation list (feed.chatList()); `byKey(key)` — one conversation by any of its keys.
export function updateAppBadge({ chats, byKey }) {
  const count = chats.filter((chat) => (chat.queue?.unread ?? 0) > 0).length;
  if (count !== last && 'setAppBadge' in navigator) {
    last = count;
    (count ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => {});
  }
  if (document.visibilityState !== 'visible' || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.getRegistration().then(async (registration) => {
    const shown = (await registration?.getNotifications?.()) ?? [];
    const gone = new Set(readNotices(shown.map((notice) => notice.tag), (key) => { const chat = byKey(key); return chat ? chat.queue?.unread ?? 0 : null; }));
    for (const notice of shown) if (gone.has(notice.tag)) notice.close();
  }).catch(() => {});
}
