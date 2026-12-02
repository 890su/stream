import type { IncomingMessage, ServerResponse } from 'node:http';
import QRCode from 'qrcode';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import type { TelegramUser } from '../telegram/user/client.ts';

// The System screen's calls for the owner's own Telegram session (CONCEPT.md §8.2.1, deploy/TELEGRAM.md), owner token:
// GET /api/telegram-user/<account>/qr — the sign-in QR as a PNG while Telegram waits for it (Telegram → Настройки →
// Устройства → Подключить устройство); POST /api/telegram-user/<account>/password — the account's cloud password, once.
// The password goes only to TDLib: it is not kept, logged or put in the journal.
export async function telegramUserRoute(request: IncomingMessage, response: ServerResponse, session: TelegramUser | undefined, route: 'qr' | 'password'): Promise<void> {
  if (!session) throw new HttpError(404, 'Сессия этого аккаунта не запущена на сервере');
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
