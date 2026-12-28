import { join } from 'node:path';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from './live.ts';
import { telegramConfig, whatsappConfig } from '../config.ts';
import { TelegramBot } from '../telegram/bot.ts';
import { WhatsAppClient } from '../whatsapp/client.ts';
import { TelegramUser } from '../telegram/user/client.ts';
import type { TgFactory } from '../telegram/user/types.ts';
import type { SocketFactory } from '../whatsapp/types.ts';
import { Triage } from '../tasks/triage.ts';
import type { Planner } from '../tasks/planner.ts';
import type { Namer } from '../tasks/namer.ts';
import type { Rechecker } from '../tasks/recheckplan.ts';
import type { DraftWriter } from '../tasks/draft.ts';
import type { ReportReader } from '../tasks/reportread.ts';
import type { WorkReader } from '../tasks/workread.ts';
import { createGoogle, type GoogleOptions } from './google.ts';
import type { SecretStore } from '../secrets.ts';
import type { ConnectorSwitches } from '../switches.ts';
import type { TriageNewTasks } from '../ownersettings.ts';
import { sourceTitle } from './system.ts';
import { nameId } from '../ids.ts';

// The connections running inside the server (System screen, owner 2026-11-21): Telegram bots, the owner's own Telegram
// sessions (CONCEPT.md §8.2.1), WhatsApp clients, the
// task triage, Google Calendar. Each runs while it has what it needs (a token, a key) and is switched on; a key entered
// or a switch flipped on the System screen applies at once — a bot or a client restarts or stops, the triage pauses,
// Google stops reading. Switching is written to the feed.

// rechecker — «✨ Сверить с перепиской» on a record (src/tasks/recheck.ts), with the same key.
// writer — ✨ «Подсказать ответ» and «Перевести» (src/tasks/draft.ts), with the same key; it runs while the triage is off.
// reporter — «✨ Разобрать» in the closing report (src/tasks/reportread.ts), with the same key.
// workReader — a phrase of the work log laid out into lines (src/tasks/workread.ts), with the same key.
export type TriageOptions = { planner: Planner | null; namer?: Namer | null; rechecker?: Rechecker | null; writer?: DraftWriter | null; reporter?: ReportReader | null; workReader?: WorkReader | null; reason?: string; everyMs?: number;
  factory?: (key: string) => { planner: Planner; namer: Namer; rechecker?: Rechecker; writer?: DraftWriter; reporter?: ReportReader; workReader?: WorkReader };
  newTasks?: () => TriageNewTasks }; // how the AI makes new tasks (src/ownersettings.ts)

export function createConnections({ store, live, ownerToken, telegram, telegramUser, whatsapp, triage, google, secrets, switches }: {
  store: JournalStore; live: LiveFeed; ownerToken: string;
  telegram?: { tokens: Record<string, string>; apiBase?: string };
  telegramUser?: { root: string; factory?: TgFactory; retryMs?: number };   // the owner's sessions: TDLib data under `root/<account>`
  whatsapp?: { accounts: string[]; authRoot: string; factory?: SocketFactory; retryMs?: number };
  triage?: TriageOptions; google?: GoogleOptions; secrets?: SecretStore; switches?: ConnectorSwitches;
}) {
  const isOn = (id: string) => switches?.isOn(id) ?? true;
  let listening = false;

  // Telegram: one bot per account with a token (the System screen's key, else .env), while switched on.
  const tokenOf = (account: string) => secrets?.get(`STREAM_TG_${account.toUpperCase()}_BOT_TOKEN` as never) ?? telegram?.tokens[account] ?? '';
  const bots: TelegramBot[] = [];
  // The owner's own session of an account (api_id and api_hash from the System screen or .env); while it can send, the bot leaves the replies to it.
  const apiKeys = () => { const id = Number(secrets?.get('STREAM_TG_API_ID') ?? process.env.STREAM_TG_API_ID); const hash = secrets?.get('STREAM_TG_API_HASH') ?? process.env.STREAM_TG_API_HASH ?? ''; return Number.isInteger(id) && id > 0 && hash ? { id, hash } : null; };
  const tgFactory: TgFactory = telegramUser?.factory ?? (async () => (await import('../telegram/user/tdlib.ts')).createTdlib());
  const sessions: TelegramUser[] = telegramUser ?Object.keys(telegramConfig.accounts).map((account) => new TelegramUser({ account, store, live, dir: join(telegramUser.root, account),
    factory: tgFactory, credentials: apiKeys, retryMs: telegramUser.retryMs,
    peers: () => sessions.filter((other) => other.account !== account && other.me).map((other) => ({ account: other.account, me: other.me })) })) : [];
  const sessionOf = (account: string) => sessions.find((session) => session.account === account);
  function syncBot(account: string): void {
    const index = bots.findIndex((bot) => bot.account === account);
    if (index >= 0) { bots[index]!.stop(); bots.splice(index, 1); }
    const token = tokenOf(account);
    if (!token || !isOn(telegramConfig.accounts[account]!.connector)) return;
    const bot = new TelegramBot({ account, token, store, live, apiBase: telegram?.apiBase, canSend: () => !sessionOf(account)?.ready });
    bots.push(bot);
    if (listening) void bot.start();
  }
  for (const account of Object.keys(telegramConfig.accounts)) syncBot(account);

  const runningSessions = new Set<TelegramUser>();
  function syncSession(session: TelegramUser): void {
    const on = listening && isOn(session.connector);
    if (on && !runningSessions.has(session)) { runningSessions.add(session); session.start(); }
    if (!on && runningSessions.has(session)) { runningSessions.delete(session); session.stop(); }
  }

  // WhatsApp: the accounts enabled at the server (deploy/WHATSAPP.md), running while switched on.
  const socketFactory: SocketFactory = whatsapp?.factory ?? (async (dir) => (await import('../whatsapp/socket.ts')).createSocket(dir));
  const whatsappClients = (whatsapp?.accounts ?? []).filter((account) => whatsappConfig.accounts[account])
    .map((account) => new WhatsAppClient({ account, store, live, authDir: join(whatsapp!.authRoot, account), factory: socketFactory, retryMs: whatsapp?.retryMs }));
  const running = new Set<WhatsAppClient>();
  function syncWhatsApp(client: WhatsAppClient): void {
    const on = listening && isOn(client.connector);
    if (on && !running.has(client)) { running.add(client); client.start().catch((error) => console.error(`WhatsApp ${client.account}: start failed`, error instanceof Error ? error.message : error)); }
    if (!on && running.has(client)) { running.delete(client); client.stop(); }
  }

  // The triage: its AI key from the System screen or .env; paused while switched off.
  const aiKey = () => secrets?.get('ANTHROPIC_API_KEY');
  const made = aiKey() && triage?.factory ? triage.factory(aiKey()!) : null;
  const triageWorker = triage ? new Triage({ store, live, planner: made?.planner ?? triage.planner, namer: made?.namer ?? triage.namer ?? null, reason: triage.reason, ...(triage.newTasks ? { newTasks: triage.newTasks } : {}) }) : null;
  let rechecker = made?.rechecker ?? triage?.rechecker ?? null;
  let writer = made?.writer ?? triage?.writer ?? null;
  let reporter = made?.reporter ?? triage?.reporter ?? null;
  let workReader = made?.workReader ?? triage?.workReader ?? null;
  let triaging = false;
  function syncTriage(): void {
    if (!triageWorker) return;
    const on = listening && isOn('ai_triage');
    if (on && !triaging) { triaging = true; triageWorker.start(triage?.everyMs); }
    if (!on && triaging) { triaging = false; triageWorker.stop(); }
  }

  const googleConnector = google?.dir ? createGoogle({ store, live, ownerToken, options: { ...google,
    credentials: secrets ? () => ({ clientId: secrets.get('STREAM_GOOGLE_CLIENT_ID') ?? google.clientId, clientSecret: secrets.get('STREAM_GOOGLE_CLIENT_SECRET') ?? google.clientSecret }) : google.credentials,
    enabled: () => isOn('google_calendar') } }) : null;

  secrets?.onChange((name) => {
    if (name.startsWith('STREAM_GOOGLE_')) { googleConnector?.reconfigure(); return; }
    if (name === 'STREAM_TG_API_ID' || name === 'STREAM_TG_API_HASH') {
      // New keys: every session starts again with them (a session already signed in keeps its database).
      for (const session of sessions) if (runningSessions.has(session)) { runningSessions.delete(session); session.stop(); syncSession(session); }
      console.log('Telegram sessions: api keys changed on the System screen');
      return;
    }
    if (name === 'ANTHROPIC_API_KEY') {
      const key = aiKey();
      const next = key && triage?.factory ? triage.factory(key) : { planner: triage?.planner ?? null, namer: triage?.namer ?? null, rechecker: triage?.rechecker ?? null, writer: triage?.writer ?? null, reporter: triage?.reporter ?? null, workReader: triage?.workReader ?? null };
      triageWorker?.use(next.planner, next.namer ?? null);
      rechecker = next.rechecker ?? null;
      writer = next.writer ?? null;
      reporter = next.reporter ?? null;
      workReader = next.workReader ?? null;
      console.log('Triage: AI key changed on the System screen');
      return;
    }
    const account = /^STREAM_TG_([A-Z]+)_BOT_TOKEN$/.exec(name)?.[1]?.toLowerCase();
    if (account && telegramConfig.accounts[account]) { syncBot(account); console.log(`Telegram ${account}: token changed on the System screen`); }
  });

  switches?.onChange((id, on) => {
    const at = new Date().toISOString();
    const result = store.appendEvent({
      id: nameId(`switch|${id}|${at}`), schema_version: 1, source: 'system', author: 'system', ts: at, kind: 'system',
      payload: { text: `${sourceTitle(id)}: ${on ? 'включён' : 'выключен'} в «Настройках»`, data: { system: { source: id, state: on ? 'ok' : 'off', previous: on ? 'off' : 'ok' } } },
    });
    if (result.created) live.publish(result.event);
    console.log(`Switch: ${id} ${on ? 'on' : 'off'}`);
    const account = Object.entries(telegramConfig.accounts).find(([, item]) => item.connector === id)?.[0];
    if (account) syncBot(account);
    for (const session of sessions) if (session.connector === id) syncSession(session);
    for (const client of whatsappClients) if (client.connector === id) syncWhatsApp(client);
    if (id === 'ai_triage') syncTriage();
    if (id === 'google_calendar') googleConnector?.reconfigure();
  });

  return {
    bots, sessions, whatsappClients, google: googleConnector, isOn,
    triage: triageWorker, // «✨ Разобрать заново» (src/tasks/retriage.ts) runs it at once
    rechecker: () => rechecker, // «✨ Сверить с перепиской» (src/tasks/recheck.ts); null — no AI key
    writer: () => writer, // ✨ «Подсказать ответ» and «Перевести» (src/tasks/draft.ts); null — no AI key
    workReader: () => workReader, // the work log's phrase (src/tasks/workread.ts); null — no AI key
    reporter: () => reporter, // «✨ Разобрать» in the closing report (src/tasks/reportread.ts); null — no AI key
    start(): void {
      listening = true;
      for (const bot of bots) void bot.start();
      for (const session of sessions) syncSession(session);
      for (const client of whatsappClients) syncWhatsApp(client);
      syncTriage();
      googleConnector?.start();
    },
    stop(): void {
      listening = false;
      for (const bot of bots) bot.stop();
      for (const session of runningSessions) session.stop();
      runningSessions.clear();
      for (const client of whatsappClients) if (running.has(client)) { running.delete(client); client.stop(); }
      if (triaging) { triaging = false; triageWorker?.stop(); }
      googleConnector?.stop();
    },
  };
}
