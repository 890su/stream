// Resolve personal Telegram profiles and chat metadata available to the signed-in account.
import type { ChatInfo, Names, TdObject, TgApi } from './types.ts';

// What the session knows about chats and people, asked from TDLib once and kept for a while (names change rarely).
// A chat is read only if it is a person or a group: not a bot, not Saved Messages, not Telegram's service chat, not
// a channel, not a secret chat (CONCEPT.md §8.2.1).

const SERVICE_USER = 777_000;
const KEEP_MS = 600_000;
const GROUPS_MAX = 1000;

export const fullName = (person: TdObject | undefined): string =>
  [person?.first_name, person?.last_name].filter(Boolean).join(' ') || person?.usernames?.editable_username || person?.title || '';

export class Directory implements Names {
  #api: TgApi;
  #me = 0;
  #chats = new Map<number, { at: number; info: ChatInfo | null }>();
  #people = new Map<number, { at: number; user: TdObject }>();

  constructor(api: TgApi) { this.#api = api; }

  setMe(id: number): void { this.#me = id; }

  async person(id: number): Promise<TdObject> {
    const kept = this.#people.get(id);
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.user;
    const user = await this.#api.invoke({ _: 'getUser', user_id: id });
    this.#people.set(id, { at: Date.now(), user });
    return user;
  }

  // Only private peers already present in the owner's correspondence. Never parse shared contact cards.
  async visiblePhone(id: number): Promise<string | undefined> {
    if (!Number.isSafeInteger(id) || id <= 0 || id === this.#me || id === SERVICE_USER) return;
    try {
      const user = await this.person(id);
      if (user.type?._ !== 'userTypeRegular' || user.id !== id) return;
      const number = String(user.phone_number ?? '').replace(/^\+/, '');
      return /^[1-9]\d{5,14}$/.test(number) ? '+' + number : undefined;
    } catch { return undefined; }
  }

  // The background check of a number (CONCEPT.md 2026-12-15): Telegram's search by number, which adds nobody to the
  // account's contacts. null — no account, or its owner does not let others find them by number. Errors (a limit) go up.
  async byPhone(phone: string): Promise<{ id: string; name: string } | null> {
    let user: TdObject;
    try { user = await this.#api.invoke({ _: 'searchUserByPhoneNumber', phone_number: phone.replace(/\D/g, ''), only_local: false }); }
    catch (error) {
      const text = error instanceof Error ? error.message : String((error as TdObject)?.message ?? error);
      if ((error as TdObject)?.code === 404 || /not found|PHONE_NOT_OCCUPIED|USER_NOT_FOUND/i.test(text)) return null;
      throw error instanceof Error ? error : new Error(text);
    }
    if (user.type?._ !== 'userTypeRegular' || !user.id || user.id === this.#me) return null;
    this.#people.set(user.id, { at: Date.now(), user });
    return { id: String(user.id), name: fullName(user) };
  }

  async user(id: number): Promise<string> { try { return fullName(await this.person(id)); } catch { return ''; } }

  async chat(id: number): Promise<string> { try { return (await this.#api.invoke({ _: 'getChat', chat_id: id })).title ?? ''; } catch { return ''; } }

  // The account's groups (main list and archive, not channels), for the owner to choose which are read (2026-12-31).
  // `loadChats` brings the lists in pieces until Telegram says there is no more (404); then `getChats` names them.
  async groups(limit = GROUPS_MAX): Promise<{ id: number; title: string }[]> {
    const found = new Map<number, string>();
    for (const list of [{ _: 'chatListMain' }, { _: 'chatListArchive' }]) {
      for (let round = 0; round < 20; round += 1) {
        try { await this.#api.invoke({ _: 'loadChats', chat_list: list, limit: 100 }); } catch { break; }
      }
      const { chat_ids: ids = [] } = await this.#api.invoke({ _: 'getChats', chat_list: list, limit }).catch(() => ({ chat_ids: [] }));
      for (const id of ids as number[]) {
        if (found.has(id)) continue;
        const info = await this.info(id);
        if (info?.kind === 'group') found.set(id, info.title);
      }
    }
    return [...found].map(([id, title]) => ({ id, title }));
  }

  // The chat of a message, or null when it is not one the session reads.
  async info(chatId: number): Promise<ChatInfo | null> {
    const kept = this.#chats.get(chatId);
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.info;
    let info: ChatInfo | null = null;
    try {
      const chat = await this.#api.invoke({ _: 'getChat', chat_id: chatId });
      const type = chat.type ?? {};
      if (type._ === 'chatTypePrivate') {
        const user = await this.person(type.user_id);
        if (user.type?._ !== 'userTypeBot' && type.user_id !== this.#me && type.user_id !== SERVICE_USER) info = { id: chatId, kind: 'private', title: fullName(user) };
      } else if (type._ === 'chatTypeBasicGroup' || (type._ === 'chatTypeSupergroup' && !type.is_channel)) {
        info = { id: chatId, kind: 'group', title: chat.title ?? '' };
      }
    } catch { return null; }        // not kept: the next message asks again
    this.#chats.set(chatId, { at: Date.now(), info });
    return info;
  }
}
