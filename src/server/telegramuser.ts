import type { IncomingMessage, ServerResponse } from 'node:http';
import QRCode from 'qrcode';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import type { TelegramUser } from '../telegram/user/client.ts';
import type { JournalStore } from '../store/store.ts';

// The System screen's calls for the owner's own Telegram session (CONCEPT.md §8.2.1, deploy/TELEGRAM.md), owner token:
// GET /api/telegram-user/<account>/qr — the sign-in QR as a PNG while Telegram waits for it (Telegram → Настройки →
// Устройства → Подключить устройство); POST /api/telegram-user/<account>/password — the account's cloud password, once.
// The password goes only to TDLib: it is not kept, logged or put in the journal.
// GET /api/telegram-user/<account>/groups — the account's groups with whether each is read (the owner's choice, else the
// bot's rule); POST — the owner's choice for one group (2026-12-31: groups without the bot).
export async function telegramUserRoute(request: IncomingMessage, response: ServerResponse, session: TelegramUser | undefined, route: 'qr' | 'password' | 'groups', store?: JournalStore): Promise<void> {
  if (!session) throw new HttpError(404, 'Сессия этого аккаунта не запущена на сервере');
  if (route === 'groups' && store) return groupsRoute(request, response, session, store);
  if (route === 'qr' && request.method === 'GET') {
    const qr = session.qr;
    if (!qr) throw new HttpError(404, 'QR нет: сессия уже открыта или Telegram ещё не запросил вход');
    const png = await QRCode.toBuffer(qr, { type: 'png', margin: 2, width: 320 });
    response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'Content-Length': png.length });
    response.end(png);
    return;
  }
  if (route === 'password' && request.method === 'POST') {
    let body: { password?: unknown };
    try { body = JSON.parse((await readBody(request, 4096)).toString('utf8')); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    if (typeof body.password !== 'string' || !body.password) throw new HttpError(400, 'Нужен пароль');
    try { await session.submitPassword(body.password); } catch (error) { throw new HttpError(400, error instanceof Error ? error.message : 'Пароль не принят'); }
    json(response, 200, { ok: true });
    return;
  }
  throw new HttpError(405, 'Метод не поддерживается');
}

const GROUP_ID = /^-[0-9]{1,20}$/;

async function groupsRoute(request: IncomingMessage, response: ServerResponse, session: TelegramUser, store: JournalStore): Promise<void> {
  const account = session.account;
  if (request.method === 'GET') {
    const groups = await session.groups();
    if (!groups) throw new HttpError(409, 'Сессия ещё не готова — войдите по QR');
    const rows = groups.map(({ id, title }) => {
      const chat = String(id);
      return { chat_id: chat, title, read: store.connections.groupAllowed(account, chat), by_bot: store.connections.byBot(account, chat), chosen: store.connections.followed(account, chat) !== null };
    }).sort((a, b) => Number(b.read) - Number(a.read) || a.title.localeCompare(b.title, 'ru'));
    json(response, 200, { groups: rows });
    return;
  }
  if (request.method === 'POST') {
    let body: { chat_id?: unknown; title?: unknown; read?: unknown };
    try { body = JSON.parse((await readBody(request, 4096)).toString('utf8')); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    if (typeof body.chat_id !== 'string' || !GROUP_ID.test(body.chat_id) || typeof body.read !== 'boolean') throw new HttpError(400, 'Нужны chat_id группы и read');
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) || null : null;
    store.connections.follow(account, body.chat_id, title, body.read);
    response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  throw new HttpError(405, 'Метод не поддерживается');
}
