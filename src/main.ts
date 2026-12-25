// Server entry point: reads .env, opens the journal store, starts HTTP, Telegram bots, WhatsApp and the task triage.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { JournalStore } from './store/store.ts';
import { createApp } from './server/http.ts';
import { SecretStore } from './secrets.ts';
import { ConnectorSwitches } from './switches.ts';
import { LiveFeed } from './server/live.ts';
import { migrateTopics } from './tasks/topicsgone.ts';
import { OwnerSettings } from './ownersettings.ts';
import { anthropicPlanner, anthropicNamer, anthropicRechecker, anthropicWriter, anthropicReportReader, anthropicWorkReader } from './tasks/anthropic.ts';
import { AccessStore } from './people/access.ts';
import { Spaces } from './people/spaces.ts';
import { createPeopleApp } from './server/people/app.ts';
import { createShare } from './share/setup.ts';
import { captureConfig, telegramConfig, whatsappConfig } from './config.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const port = Number(process.env.PORT || 3790);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Некорректный PORT');
const ownerToken = process.env.STREAM_OWNER_TOKEN ?? '';
if (ownerToken.length < captureConfig.min_owner_token_length) throw new Error(`Задайте STREAM_OWNER_TOKEN длиной минимум ${captureConfig.min_owner_token_length} символа`);
const dataDir = resolve(process.env.DATA_DIR || 'data');
const store = new JournalStore(dataDir);
const live = new LiveFeed();
// Topics were dropped (2026-11-24): their records become tasks or close, once (writes nothing the second time).
console.log('Topics migration', migrateTopics({ store, live, at: new Date().toISOString() }));
// Optional: without it the phone companion cannot write; the owner token still opens /api/phone/*.
const phoneToken = process.env.STREAM_PHONE_TOKEN || undefined;
// Optional: the Viber bridge on the agent desktop (deploy/DESKTOP.md); without it only the owner token opens /api/viber/*.
const viberToken = process.env.STREAM_VIBER_TOKEN || undefined;
// One bot per Telegram account (CONCEPT.md §8.2): STREAM_TG_BY_BOT_TOKEN, STREAM_TG_PL_BOT_TOKEN.
const tokens = Object.fromEntries(Object.keys(telegramConfig.accounts)
  .map((account) => [account, process.env[`STREAM_TG_${account.toUpperCase()}_BOT_TOKEN`] ?? ''] as const).filter(([, value]) => value));
// TELEGRAM_API_BASE — only for local tests against a fake Bot API.
// Task triage (CONCEPT.md §2.8): without ANTHROPIC_API_KEY the triage is off and the System screen says so.
const aiKey = process.env.ANTHROPIC_API_KEY || '';
// The owner's settings from the System screen (src/ownersettings.ts): how the AI makes new tasks.
const settings = new OwnerSettings(resolve(dataDir, 'settings.json'));
const triage = { newTasks: () => settings.triageNewTasks(), planner: aiKey ? anthropicPlanner(aiKey) : null, namer: aiKey ? anthropicNamer(aiKey) : null, rechecker: aiKey ? anthropicRechecker(aiKey) : null, writer: aiKey ? anthropicWriter(aiKey) : null, reporter: aiKey ? anthropicReportReader(aiKey) : null, workReader: aiKey ? anthropicWorkReader(aiKey) : null, reason: 'нет ключа Anthropic — введите его на «Системе» (Разбор задач)',
  factory: (key: string) => ({ planner: anthropicPlanner(key), namer: anthropicNamer(key), rechecker: anthropicRechecker(key), writer: anthropicWriter(key), reporter: anthropicReportReader(key), workReader: anthropicWorkReader(key) }) };
// WhatsApp linked devices (deploy/WHATSAPP.md): STREAM_WA_<ACCOUNT>_ENABLED=1; session keys in <DATA_DIR>/whatsapp/<account>.
const whatsappAccounts = Object.keys(whatsappConfig.accounts).filter((account) => process.env[`STREAM_WA_${account.toUpperCase()}_ENABLED`] === '1');
const whatsapp = whatsappAccounts.length ? { accounts: whatsappAccounts, authRoot: resolve(dataDir, 'whatsapp') } : undefined;
// Keys entered on the System screen (src/secrets.ts): over .env, applied at once.
const secrets = new SecretStore(resolve(dataDir, 'secrets.json'));
// Connections switched off on the System screen (src/switches.ts).
const switches = new ConnectorSwitches(resolve(dataDir, 'switches.json'));
// Google Calendar (deploy/GOOGLE.md): the owner's Google client — from the System screen or .env.
// Mailboxes as a channel (CONCEPT.md §8.5, deploy/EMAIL.md): added on «Система», kept in <DATA_DIR>/email.
const email = { dir: resolve(dataDir, 'email') };
const google = { publicUrl: process.env.STREAM_PUBLIC_URL || 'https://stream.sekond.pl', dir: resolve(dataDir, 'google') };
// The tasks app for invited people (CONCEPT.md §2.16): a server and a port of its own in this process, a journal per person.
const tasksPort = Number(process.env.TASKS_PORT || 3795);
if (!Number.isInteger(tasksPort) || tasksPort < 1 || tasksPort > 65535 || tasksPort === port) throw new Error('Некорректный TASKS_PORT');
const people = { access: new AccessStore(resolve(dataDir, 'access.db')), spaces: new Spaces(resolve(dataDir, 'people')), url: (process.env.STREAM_TASKS_URL || 'https://tasks.sekond.pl').replace(/\/+$/, '') };
const share = createShare({ ...people, owner: { store, live }, dataDir, settings });
const tasksServer = createPeopleApp({ ...people, share });
const server = createApp({ store, ownerToken, phoneToken, viberToken, telegram: { tokens, apiBase: process.env.TELEGRAM_API_BASE || undefined }, telegramUser: { root: resolve(dataDir, 'telegram-user') }, triage, whatsapp, google, email, orders: {}, secrets, switches, settings, people: { ...people, changed: () => share.hub.peopleChanged() }, giving: share, live });
// Bind to loopback by default; the container sets HOST=0.0.0.0 and Docker publishes only on host loopback.
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => console.log(`Stream http://${host}:${port}`));
tasksServer.listen(tasksPort, host, () => console.log(`Tasks app http://${host}:${tasksPort}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  tasksServer.close();
  tasksServer.closeAllConnections();
  share.reminders.stop();
  share.chats.stop();
  share.pusher.stop();
  server.close(() => { store.close(); people.spaces.close(); people.access.close(); share.pusher.store.close(); process.exit(0); });
  server.closeIdleConnections();
});
