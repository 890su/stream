// GET /api/recipients: the chats the owner can write to — every known chat with the phone a Telegram session shows,
// plus Telegram accounts found by number in the background (src/contacts/lookup.ts), joined to their person by that number.
import type { ServerResponse } from 'node:http';
import type { JournalStore } from '../store/store.ts';
import type { createConnections } from './connectors.ts';
import { foundChats, withoutWhatsapp } from '../contacts/lookup.ts';
import { json } from './body.ts';

export async function recipientsRoute(response: ServerResponse, store: JournalStore, sessions: ReturnType<typeof createConnections>['sessions']): Promise<void> {
  const recipients = store.recipients.list();
  const active = sessions.filter((item) => item.ready);
  await Promise.all(active.map(async (session) => {
    for (const chat of recipients) {
      if (chat.group || chat.account !== session.account || !/^\d+$/.test(chat.chat_id)) continue;
      const phone = await session.visiblePhone(Number(chat.chat_id));
      if (phone) chat.phone = phone;
    }
  }));
  const rows = store.lookups.all();
  const keys = new Set(recipients.map((chat) => chat.key));
  for (const chat of foundChats(rows)) {
    const same = recipients.find((item) => item.key === chat.key);
    if (same) { same.phone ??= chat.phone; continue; }
    if (!keys.has(chat.key)) recipients.push(chat as never);
  }
  json(response, 200, { recipients, sessions: active.map((item) => item.account), lookups: { without_whatsapp: withoutWhatsapp(rows) } });
}
