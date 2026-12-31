import { rmSync, mkdirSync, readFileSync } from 'node:fs';
import type { JournalStore } from '../../store/store.ts';
import type { LiveFeed } from '../../server/live.ts';
import type { SourceState } from '../../store/status.ts';
import { captureConfig, telegramConfig, readSyncConfig } from '../../config.ts';
import { flushReads, nativeRead } from '../../read-sync.ts';
import { actionChanged, stateChanged } from '../../server/system.ts';
import { ingest, markDeleted } from '../ingest.ts';
import { toItem } from './convert.ts';
import { Directory, fullName } from './directory.ts';
import { Outcomes, passwordError, sendText } from './send.ts';
import { rejection, retractCopies, wrongUser, type Peer, type WrongUser } from './identity.ts';
import { readOutbox } from './receipts.ts';
import { serverId, SERVER_SHIFT, type TdObject, type TgApi, type TgFactory, type TgFiles } from './types.ts';

// The owner's own session of one Telegram account, inside the server like the WhatsApp linked device (CONCEPT.md §8.2.1,
// deploy/TELEGRAM.md): signs in by a QR (and the cloud password, if the account has one), writes the chats' messages to
// the journal exactly as the bot does (one event per message, whoever read it first) and sends the owner's replies
// from the feed as the owner — in any chat, without the bot's 24-hour window; the other side's «read up to» becomes
// receipts of the owner's messages (receipts.ts). It stays offline and syncs reads only after an explicit owner mark. A session
// signed in as another account's user is signed out at once (identity.ts). Nothing that
// happens in a handler may stop the server; only ids and states reach the log.

type Info = Record<string, unknown>;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 200);
const config = telegramConfig.user;

export class TelegramUser {
  readonly account: string;
  readonly connector: string;       // the state on the System screen (`telegram_user_<account>`)
  readonly replies: string;         // the connector of the replies it takes (the bot's: `telegram_<account>`)
  #store: JournalStore;
  #live: LiveFeed;
  #dir: string;
  #factory: TgFactory;
  #credentials: () => { id: number; hash: string } | null;
  #retryMs: number;
  #api: TgApi | null = null;
  #directory: Directory | null = null;
  #outcomes = new Outcomes();
  #running = false;
  #ready = false;
  #readBusy = false;
  #qr: string | null = null;
  #hint: string | null = null;
  #waitingPassword = false;
  #me = '';
  #name = '';
  #peers: () => Peer[];             // the other accounts' signed-in sessions
  #rejected: string | null = null;  // why the last sign-in was refused, until the right account signs in
  #signingOut: TgApi | null = null; // the refused session, while Telegram closes it
  #state: [SourceState, string | null, Info] | null = null;
  #delay: number;
  #timers = new Set<ReturnType<typeof setTimeout>>();
  #wakers = new Set<() => void>();

  constructor({ account, store, live, dir, factory, credentials, peers = () => [], retryMs = 5_000 }: {
    account: string; store: JournalStore; live: LiveFeed; dir: string; factory: TgFactory; credentials: () => { id: number; hash: string } | null; peers?: () => Peer[]; retryMs?: number;
  }) {
    this.#peers = peers;
    this.account = account;
    this.connector = telegramConfig.accounts[account]!.user_connector;
    this.replies = telegramConfig.accounts[account]!.connector;
    this.#store = store;
    this.#live = live;
    this.#dir = dir;
    this.#factory = factory;
    this.#credentials = credentials;
    this.#retryMs = retryMs;
    this.#delay = retryMs;
  }

  // The QR to sign in, while Telegram waits for it (the System screen shows it).
  get qr(): string | null { return this.#qr; }
  // True while the session can send: the bot then leaves the replies to it.
  get ready(): boolean { return this.#ready; }

  async visiblePhone(id: number): Promise<string | undefined> {
    const directory = this.#directory;
    if (!this.#ready || !directory) return;
    const number = await directory.visiblePhone(id);
    return this.#ready && this.#directory === directory ? number : undefined;
  }
  // A number's Telegram account (CONCEPT.md 2026-12-15); undefined — the session cannot ask now.
  async findByPhone(phone: string): Promise<{ id: string; name: string } | null | undefined> {
    const directory = this.#directory;
    if (!this.#ready || !directory) return undefined;
    return directory.byPhone(phone);
  }
  // The account's groups for the System screen; undefined — the session cannot ask now.
  async groups(): Promise<{ id: number; title: string }[] | undefined> {
    const directory = this.#directory;
    if (!this.#ready || !directory) return undefined;
    return directory.groups();
  }
  // The signed-in Telegram user, or ''.
  get me(): string { return this.#me; }
  get name(): string { return this.#name; }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    for (const action of this.#store.actions.failRunning(this.replies, 'Сервер перезапустился во время отправки — проверьте в Telegram, ушло ли сообщение')) actionChanged(this.#store, this.#live, action);
    const beat = setInterval(() => { if (this.#state) this.#health(...this.#state); }, config.pulse_s * 1000);
    beat.unref();
    this.#timers.add(beat);
    const reads = setInterval(() => { void this.#flushReadMarks(); }, readSyncConfig.poll_s * 1000).unref();
    this.#timers.add(reads);
    void this.#sendLoop();
    void this.#connect();
  }

  stop(): void {
    this.#running = false;
    this.#ready = false;
    this.#qr = null;
    this.#me = '';
    for (const timer of this.#timers) { clearTimeout(timer); clearInterval(timer); }
    this.#timers.clear();
    for (const wake of [...this.#wakers]) wake();
    const api = this.#api;
    this.#api = null;
    void api?.close().catch(() => {});
  }

  // The cloud password of the account, typed on the System screen. Resolves when Telegram took it.
  async submitPassword(password: string): Promise<void> {
    if (!this.#api || !this.#waitingPassword) throw new Error('Пароль сейчас не нужен');
    try { await this.#api.invoke({ _: 'checkAuthenticationPassword', password }); }
    catch (error) {
      console.log(`Telegram session ${this.account}: password refused — ${messageOf(error)}`); // Telegram's reason, never the password
      throw new Error(passwordError(messageOf(error)));
    }
    console.log(`Telegram session ${this.account}: password accepted`);
  }

  async #connect(): Promise<void> {
    if (!this.#running) return;
    if (!this.#credentials()) { this.#health('login_required', 'введите api_id и api_hash с my.telegram.org в карточке', { qr: false }); return; }
    mkdirSync(this.#dir, { recursive: true });
    let api: TgApi;
    try { api = await this.#factory(); }
    catch (error) {
      this.#health('error', `не удалось запустить TDLib (${messageOf(error)})`, { qr: false });
      this.#later(this.#backoff());
      return;
    }
    if (!this.#running) { void api.close().catch(() => {}); return; }
    this.#api = api;
    this.#directory = new Directory(api);
    api.onError((error) => console.error(`Telegram session ${this.account}: ${messageOf(error)}`));
    api.onUpdate((update) => {
      if (api !== this.#api) return;        // an old session's last words
      void this.#update(update).catch((error) => console.error(`Telegram session ${this.account}: update failed — ${messageOf(error)}`));
    });
  }

  async #update(update: TdObject): Promise<void> {
    switch (update._) {
      case 'updateAuthorizationState': return this.#auth(update.authorization_state);
      case 'updateNewMessage': return this.#message(update.message, false);
      case 'updateMessageEdited': return this.#edited(update.chat_id, update.message_id);
      case 'updateMessageSendSucceeded':
        // Our own send: the reply is in the feed already; its echo is not a new message.
        this.#outcomes.settle(update.old_message_id, { ok: true, id: update.message.id });
        return;
      case 'updateMessageSendFailed':
        this.#outcomes.settle(update.old_message_id, { ok: false, error: String(update.error?.message ?? 'error') });
        return;
      case 'updateChatReadOutbox': return this.#readOutbox(update.chat_id, update.last_read_outbox_message_id);
      case 'updateChatReadInbox': return this.#readInbox(update.chat_id, update.last_read_inbox_message_id);
      case 'updateDeleteMessages':
        if (this.#ready && update.is_permanent && !update.from_cache) markDeleted(this.account, String(update.chat_id), (update.message_ids as number[]).map(serverId), new Date().toISOString(), this.#store, this.#live);
        return;
      default: return;
    }
  }

  async #auth(state: TdObject): Promise<void> {
    const api = this.#api!;
    this.#waitingPassword = false;
    switch (state._) {
      case 'authorizationStateWaitTdlibParameters': {
        const keys = this.#credentials();
        if (!keys) { this.#health('login_required', 'введите api_id и api_hash с my.telegram.org в карточке', { qr: false }); return; }
        await api.invoke({ _: 'setTdlibParameters', use_test_dc: false, database_directory: `${this.#dir}/db`, files_directory: `${this.#dir}/files`, database_encryption_key: '',
          use_file_database: false, use_chat_info_database: true, use_message_database: true, use_secret_chats: false, api_id: keys.id, api_hash: keys.hash,
          system_language_code: 'ru', device_model: 'Stream', system_version: 'server', application_version: '1' });
        return;
      }
      case 'authorizationStateWaitPhoneNumber':
        await api.invoke({ _: 'requestQrCodeAuthentication', other_user_ids: [] });
        return;
      case 'authorizationStateWaitOtherDeviceConfirmation':
        this.#qr = state.link;
        this.#health('login_required', this.#rejected ?? 'отсканируйте QR в «Настройках»: Telegram → Настройки → Устройства → Подключить устройство', { qr: true, qr_refresh_s: config.qr_refresh_s });
        return;
      case 'authorizationStateWaitPassword':
        this.#qr = null;
        this.#waitingPassword = true;
        this.#hint = state.password_hint || null;
        this.#health('login_required', `введите облачный пароль аккаунта в «Настройках»${this.#hint ? ` (подсказка: ${this.#hint})` : ''}`, { qr: false, password: true });
        return;
      case 'authorizationStateReady': {
        this.#qr = null;
        const me = await api.invoke({ _: 'getMe' });
        const wrong = wrongUser(this.account, String(me.id), this.#store.connections.list(), this.#peers());
        if (wrong) return this.#refuse(api, fullName(me), wrong);
        this.#rejected = null;
        this.#me = String(me.id);
        this.#name = fullName(me);
        this.#directory!.setMe(me.id);
        await api.invoke({ _: 'setOption', name: 'online', value: { _: 'optionValueBoolean', value: false } }).catch(() => {});
        await api.invoke({ _: 'loadChats', chat_list: { _: 'chatListMain' }, limit: 100 }).catch(() => {});
        this.#ready = true;
        this.#delay = this.#retryMs;
        console.log(`Telegram session ${this.account}: ready`);
        this.#health('ok', null, { qr: false, user: fullName(me) });
        void this.#reconcileInbox(api);
        return;
      }
      case 'authorizationStateLoggingOut': case 'authorizationStateClosing':
        this.#ready = false;
        return;
      case 'authorizationStateLoggedOut':
        // The owner ended the session in Telegram: its keys are useless; a new connection shows a new QR.
        this.#ready = false;
        console.log(`Telegram session ${this.account}: signed out`);
        this.#drop();
        this.#health('login_required', 'сессия завершена — отсканируйте новый QR в «Настройках»', { qr: false });
        this.#later(this.#retryMs);
        return;
      case 'authorizationStateClosed':
        this.#ready = false;
        if (this.#signingOut === api) { this.#signedOut(api); return; }
        if (this.#api === api) { this.#api = null; this.#later(this.#backoff()); this.#health('error', 'связь с Telegram закрыта, подключаюсь снова', { qr: false }); }
        return;
      default:
        this.#health('error', 'Telegram просит вход по номеру и коду — поддерживается только вход по QR', { qr: false });
    }
  }

  // The wrong account signed in: nothing of it is read or sent, its copies leave the feed, and Telegram is asked to end
  // this session — a new connection then shows a new QR.
  async #refuse(api: TgApi, user: string, wrong: WrongUser): Promise<void> {
    this.#ready = false;
    this.#qr = null;
    this.#me = '';
    this.#rejected = rejection(user, this.account, wrong);
    const retracted = wrong.real ? retractCopies(this.#store, this.#live, this.account, wrong.real) : 0;
    console.log(`Telegram session ${this.account}: signed in as ${wrong.real ? `the ${wrong.real} account` : 'another account'} — signing out; ${retracted} copies retracted`);
    this.#health('login_required', this.#rejected, { qr: false });
    this.#signingOut = api;
    try { await api.invoke({ _: 'logOut' }); }
    catch (error) { console.error(`Telegram session ${this.account}: sign-out failed — ${messageOf(error)}`); this.#signedOut(api); }
  }

  #signedOut(api: TgApi): void {
    if (this.#signingOut !== api) return;
    this.#signingOut = null;
    if (this.#api !== api) return;
    this.#drop();
    this.#later(this.#retryMs);
  }

  // Closes the session's TDLib and removes its database; the next connection starts clean.
  #drop(): void {
    const api = this.#api;
    this.#api = null;
    void api?.close().catch(() => {});
    try { rmSync(this.#dir, { recursive: true, force: true }); }
    catch (error) { console.error(`Telegram session ${this.account}: removing keys failed — ${messageOf(error)}`); }
  }

  #files(): TgFiles {
    return {
      limit: Math.min(telegramConfig.media_max_bytes, captureConfig.max_media_bytes),
      allowed: (mime) => captureConfig.mime_types.some((type) => type.endsWith('/*') ? mime.startsWith(type.slice(0, -1)) : mime === type),
      download: async (fileId) => {
        const file = await this.#api!.invoke({ _: 'downloadFile', file_id: fileId, priority: 1, synchronous: true });
        const bytes = readFileSync(file.local.path);
        void this.#api?.invoke({ _: 'deleteFile', file_id: fileId }).catch(() => {});
        return bytes;
      },
      store: (sha, mime, bytes) => { this.#store.putMedia(sha, mime, bytes); },
    };
  }

  async #message(message: TdObject, edited: boolean): Promise<void> {
    if (!this.#ready || !this.#directory || message.sending_state) return;
    const chat = await this.#directory.info(message.chat_id);
    if (!chat) return;
    if (chat.kind === 'group' && !this.#store.connections.groupAllowed(this.account, String(chat.id))) return;
    const sender = message.sender_id?._ === 'messageSenderUser' ? message.sender_id.user_id : null;
    const out = Boolean(message.is_outgoing);
    const from = out ? { id: this.#me, name: '' } : sender ? { id: String(sender), name: await this.#directory.user(sender) } : { id: String(chat.id), name: chat.title };
    const item = await toItem(message, chat, from, this.#directory, this.#files(), edited);
    if (!item) return;
    if (!edited && Date.parse(item.date as string) < Date.now() - config.max_age_h * 3_600_000) return;
    const api = this.#api;
    let read = false;
    if (!out && !edited && api) {
      try { const state = await api.invoke({ _: 'getChat', chat_id: chat.id }); read = Number(state.last_read_inbox_message_id) >= Number(message.id); } catch { /* live inbox updates are still authoritative */ }
    }
    if (!this.#ready || api !== this.#api) return;
    const outcomes = ingest(this.account, [item], this.#store, this.#live, event => { if (read) nativeRead(this.#store, this.#live, event.id, 'telegram'); });
    if (read) for (const outcome of outcomes) if (outcome.id) nativeRead(this.#store, this.#live, outcome.id, 'telegram');
  }

  async #readInbox(chatId: number, lastRead: number): Promise<void> {
    const api = this.#api;
    if (!this.#ready || !api || !this.#directory || !Number.isSafeInteger(lastRead) || lastRead <= 0) return;
    const chat = await this.#directory.info(chatId);
    if (api !== this.#api || !this.#ready || !chat || this.#store.telegram.exclusions(this.account).some(item => item.chat_id === String(chatId)) || (chat.kind === 'group' && !this.#store.connections.groupAllowed(this.account, String(chatId)))) return;
    const id = this.#store.readSync.telegramUpTo(this.account, String(chatId), serverId(lastRead));
    if (id) nativeRead(this.#store, this.#live, id, 'telegram'); // one boundary per chat, only when it moved
  }

  async #inboxSnapshot(api: TgApi, chatId: number): Promise<void> {
    try { const chat = await api.invoke({ _: 'getChat', chat_id: chatId }); if (api === this.#api) await this.#readInbox(chatId, chat.last_read_inbox_message_id); }
    catch { /* The next inbox update or reconnection will reconcile. */ }
  }

  async #reconcileInbox(api: TgApi): Promise<void> {
    const since = new Date(Date.now() - readSyncConfig.history_days * 86_400_000).toISOString();
    for (const id of this.#store.readSync.telegramChats(this.account, since)) {
      if (api !== this.#api || !this.#ready) return;
      await this.#inboxSnapshot(api, Number(id));
    }
  }

  async #flushReadMarks(): Promise<void> {
    const api = this.#api;
    if (!api || !this.#ready || this.#readBusy) return;
    this.#readBusy = true;
    try { await flushReads(this.#store, 'telegram', this.account, async event => {
      const target = event.payload.data?.telegram as { chat_id: string; message_id: number; chat_type: string };
      if (api !== this.#api || !this.#ready) return false;
      // A chat not followed (excluded, a group not allowed) is not written: done, not retried.
      if (this.#store.telegram.exclusions(this.account).some(item => item.chat_id === target.chat_id)) return true;
      if (target.chat_type === 'group' && !this.#store.connections.groupAllowed(this.account, target.chat_id)) return true;
      await api.invoke({ _: 'viewMessages', chat_id: Number(target.chat_id), message_ids: [target.message_id * SERVER_SHIFT], source: null, force_read: true });
      return true;
    }); } finally { this.#readBusy = false; }
  }

  // The other side read the chat up to a message: the owner's messages up to it are read (CONCEPT.md §8.4).
  async #readOutbox(chatId: number, lastRead: number): Promise<void> {
    if (!this.#ready || !this.#directory) return;
    const chat = await this.#directory.info(chatId);
    if (!chat) return;
    if (chat.kind === 'group' && !this.#store.connections.groupAllowed(this.account, String(chat.id))) return;
    readOutbox(this.#store, this.#live, this.account, String(chat.id), Number(lastRead), new Date().toISOString());
  }

  async #edited(chatId: number, messageId: number): Promise<void> {
    if (!this.#api) return;
    const message = await this.#api.invoke({ _: 'getMessage', chat_id: chatId, message_id: messageId });
    await this.#message(message, true);
  }

  // One approved reply (the bot's connector, the owner's session). A send is not idempotent on Telegram's side, so a
  // doubtful one is never repeated.
  async #send(): Promise<boolean> {
    if (!this.#ready || !this.#api) return false;       // not ready: the bot has it, or it waits in the queue
    const action = this.#store.actions.take(this.replies);
    if (!action) return false;
    const params = action.params as { chat_id: string; text: string; reply_to_message_id?: number };
    const finish = (status: 'done' | 'failed', externalId: string | null, error: string | null) => {
      console.log(`Telegram session ${this.account}: reply ${action.id} ${status === 'done' ? 'sent' : 'failed'}`);
      actionChanged(this.#store, this.#live, this.#store.actions.finish(action.id, this.replies, status, externalId, error).action);
    };
    try { finish('done', await sendText(this.#api, this.#outcomes, params, config.send_wait_s * 1000), null); }
    catch (error) { finish('failed', null, messageOf(error)); }
    return true;
  }

  async #sendLoop(): Promise<void> {
    while (this.#running) {
      try { if (await this.#send()) continue; }
      catch (error) { console.error(`Telegram session ${this.account}: send failed — ${messageOf(error)}`); }
      await this.#sleep(1_000);
    }
  }

  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const wake = () => { clearTimeout(timer); this.#wakers.delete(wake); resolve(); };
      const timer = setTimeout(wake, ms);
      timer.unref();
      this.#wakers.add(wake);
    });
  }

  #health(state: SourceState, detail: string | null, info: Info): void {
    this.#state = [state, detail, info];
    const previous = this.#store.status.pulse(this.connector, state, detail, info, new Date().toISOString());
    stateChanged(this.#store, this.#live, this.connector, state, previous, detail);
  }

  #backoff(): number {
    const delay = this.#delay;
    this.#delay = Math.min(this.#delay * 2, config.reconnect_max_s * 1000);
    return delay;
  }

  #later(ms: number): void {
    if (!this.#running) return;
    const timer = setTimeout(() => { this.#timers.delete(timer); void this.#connect(); }, ms);
    timer.unref();
    this.#timers.add(timer);
  }
}
