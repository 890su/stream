import { SERVER_SHIFT, serverId, type TdObject, type TgApi } from './types.ts';

// One reply of the owner through the session (CONCEPT.md §8.2.1): TDLib answers a send at once with the message still
// pending, and tells the outcome later (`updateMessageSendSucceeded` / `updateMessageSendFailed` by the pending number).
// The client feeds those updates to `Outcomes`; `sendText` waits for the one of its message.

export type Outcome = { ok: true; id: number } | { ok: false; error: string };

export class Outcomes {
  #seen = new Map<number, Outcome>();
  #waiting = new Map<number, (outcome: Outcome) => void>();

  // The outcome of a message this session sent (its reply is in the feed already: the echo is not a new message).
  settle(pending: number, outcome: Outcome): boolean {
    const wait = this.#waiting.get(pending);
    this.#waiting.delete(pending);
    if (wait) { wait(outcome); return true; }
    this.#seen.set(pending, outcome);    // the outcome came before the answer to the send
    if (this.#seen.size > 200) this.#seen.delete(this.#seen.keys().next().value!);
    return false;
  }

  wait(pending: number, ms: number): Promise<Outcome | null> {
    const seen = this.#seen.get(pending);
    if (seen) { this.#seen.delete(pending); return Promise.resolve(seen); }
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.#waiting.delete(pending); resolve(null); }, ms);
      timer.unref();
      this.#waiting.set(pending, (outcome) => { clearTimeout(timer); resolve(outcome); });
    });
  }
}

// Russian reasons for the errors the owner can act on.
export function sendError(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : String(error);
  if (/USER_IS_BLOCKED|blocked/i.test(text)) return 'Собеседник заблокировал аккаунт';
  if (/FLOOD_WAIT|Too Many Requests|PEER_FLOOD/i.test(text)) return 'Telegram просит подождать — повторите позже';
  if (/CHAT_WRITE_FORBIDDEN|SEND_PLAIN_FORBIDDEN|not enough rights|have no rights/i.test(text)) return 'В этот чат нельзя писать от вашего аккаунта';
  if (/MESSAGE_TOO_LONG|too long/i.test(text)) return 'Сообщение слишком длинное для Telegram';
  if (/chat not found|CHAT_ID_INVALID|PEER_ID_INVALID/i.test(text)) return 'Чат не найден — откройте его в Telegram один раз';
  return `Telegram: ${text}`.slice(0, 300);
}

// Why Telegram did not take the account's cloud password.
export function passwordError(text: string): string {
  if (/PASSWORD_HASH_INVALID/.test(text)) return 'Пароль не принят — проверьте раскладку и регистр букв';
  const wait = /(?:retry after |FLOOD_WAIT_)(\d+)/.exec(text)?.[1];
  if (wait) return `Слишком много попыток: Telegram просит подождать ${Math.ceil(Number(wait) / 60)} мин`;
  return `Telegram: ${text}`.slice(0, 300);
}

// The chat must be known to TDLib: a person the bot saw but the session did not is opened by id first.
async function known(api: TgApi, chatId: number): Promise<void> {
  try { await api.invoke({ _: 'getChat', chat_id: chatId }); }
  catch (error) {
    if (chatId <= 0) throw error;
    await api.invoke({ _: 'createPrivateChat', user_id: chatId, force: false });
  }
}

// Sends the text; resolves with the external id `<chat>:<message number>` (the Bot API's number), or throws a Russian reason.
export async function sendText(api: TgApi, outcomes: Outcomes, params: { chat_id: string; text: string; reply_to_message_id?: number }, waitMs: number): Promise<string> {
  const chatId = Number(params.chat_id);
  let pending: TdObject;
  try {
    await known(api, chatId);
    pending = await api.invoke({
      _: 'sendMessage', chat_id: chatId,
      input_message_content: { _: 'inputMessageText', text: { _: 'formattedText', text: params.text } },
      ...(params.reply_to_message_id ? { reply_to: { _: 'inputMessageReplyToMessage', message_id: params.reply_to_message_id * SERVER_SHIFT } } : {}),
    });
  } catch (error) { throw new Error(sendError(error)); }
  const outcome = await outcomes.wait(pending.id, waitMs);
  if (!outcome) throw new Error('Нет подтверждения от Telegram — проверьте в чате, ушло ли сообщение');
  if (!outcome.ok) throw new Error(sendError(outcome.error));
  return `${params.chat_id}:${serverId(outcome.id)}`;
}
