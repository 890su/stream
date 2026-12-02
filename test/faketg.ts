// A fake TDLib for the owner's own Telegram session (src/telegram/user/types.ts): the test emits updates, sees every
// request, and chooses the answers. No TDLib, no network.
import type { TdObject, TgApi, TgFactory } from '../src/telegram/user/types.ts';

export const SHIFT = 1_048_576;

export class FakeTg implements TgApi {
  requests: TdObject[] = [];
  answers = new Map<string, (request: TdObject) => TdObject | Promise<TdObject>>();
  closed = false;
  #updates: ((update: TdObject) => void)[] = [];
  #errors: ((error: unknown) => void)[] = [];

  constructor() {
    // A person (501) the session knows and a bot (777), a group (-100200) and a channel (-100300).
    const chats: Record<number, TdObject> = {
      501: { id: 501, title: 'Анна Тестова', type: { _: 'chatTypePrivate', user_id: 501 } },
      777: { id: 777, title: 'Бот', type: { _: 'chatTypePrivate', user_id: 777 } },
      [-100200]: { id: -100200, title: 'Группа', type: { _: 'chatTypeSupergroup', is_channel: false } },
      [-100300]: { id: -100300, title: 'Канал', type: { _: 'chatTypeSupergroup', is_channel: true } },
    };
    const users: Record<number, TdObject> = {
      501: { id: 501, first_name: 'Анна', last_name: 'Тестова', type: { _: 'userTypeRegular' } },
      777: { id: 777, first_name: 'Бот', type: { _: 'userTypeBot' } },
      9: { id: 9, first_name: 'Владелец', type: { _: 'userTypeRegular' } },
    };
    this.answers.set('getChat', (request) => { const chat = chats[request.chat_id]; if (!chat) throw new Error('Not Found: chat not found'); return chat; });
    this.answers.set('getUser', (request) => users[request.user_id] ?? { id: request.user_id, first_name: 'Кто-то', type: { _: 'userTypeRegular' } });
    this.answers.set('getMe', () => users[9]!);
  }

  async invoke(request: TdObject): Promise<TdObject> {
    this.requests.push(request);
    const answer = this.answers.get(request._);
    return answer ? answer(request) : {};
  }
  onUpdate(fn: (update: TdObject) => void): void { this.#updates.push(fn); }
  onError(fn: (error: unknown) => void): void { this.#errors.push(fn); }
  async close(): Promise<void> { this.closed = true; }

  emit(update: TdObject): void { for (const fn of this.#updates) fn(update); }
  state(state: TdObject): void { this.emit({ _: 'updateAuthorizationState', authorization_state: state }); }
  of(type: string): TdObject[] { return this.requests.filter((request) => request._ === type); }
}

export function fakeTg() {
  const apis: FakeTg[] = [];
  const factory: TgFactory = () => { const api = new FakeTg(); apis.push(api); return api; };
  return { factory, apis, last: () => apis.at(-1)! };
}
