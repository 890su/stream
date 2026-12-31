import type { IncomingMessage, ServerResponse } from 'node:http';
import { nameId } from '../ids.ts';
import type { JournalStore } from '../store/store.ts';
import type { JournalEvent, MediaRef } from '../contracts/validate.ts';
import type { SourceState } from '../store/status.ts';
import { VIBER_CONNECTOR } from '../contracts/viber.ts';
import { captureConfig, readSyncConfig } from '../config.ts';
import { nativeReads } from '../read-sync.ts';
import { writeReceipt } from '../receipts.ts';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import { media } from './media.ts';
import { actionChanged, stateChanged } from './system.ts';
import type { LiveFeed } from './live.ts';
import { ViberScreen, viberScreen } from './viberscreen.ts';

// The Viber bridge on the agent desktop (deploy/desktop/bin/viber-bridge, deploy/DESKTOP.md) talks to Stream here:
// incoming messages become journal events (photos and files Viber saved on the desktop are uploaded first, PUT
// media/<sha256>), the channel's state is a pulse (its changes are `system` events), and replies written in the feed
// are handed out one by one as actions and reported back. Read state comes from Viber's base too (2026-12-31): a chat's
// «read up to» moves its boundary in Stream, the other side's «seen» becomes ✓✓ on my messages (`reads`).
// The bridge holds STREAM_VIBER_TOKEN, which opens only /api/viber/*.

type Body = Record<string, unknown>;
const PHONE = /^\+[0-9]{6,15}$/;
// Viber keeps names wrapped in invisible direction isolates (U+2066–U+2069): not part of the name.
const ISOLATES = /[\u2066-\u2069]/g;
// The desktop's states (viber-health) → the System screen's: a QR screen needs the owner, the rest is an error.
const STATES: Record<string, SourceState> = { ok: 'ok', logged_out: 'login_required' };

async function readJson(request: IncomingMessage): Promise<Body> {
  let value: unknown;
  try { value = JSON.parse((await readBody(request, captureConfig.max_event_bytes)).toString('utf8')); }
  catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Ожидается объект JSON');
  return value as Body;
}
const str = (value: unknown) => typeof value === 'string' ? value.trim() : '';

// Attached files: { media_id, mime, size_bytes? } of files already uploaded (the store checks they exist).
function attachments(value: unknown): MediaRef[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) throw new HttpError(400, 'media — список до 10 файлов');
  return value.map((item) => {
    const ref = item as Record<string, unknown>;
    if (typeof ref.media_id !== 'string' || !/^[a-f0-9]{64}$/.test(ref.media_id) || typeof ref.mime !== 'string') throw new HttpError(400, 'media: media_id и mime');
    return { media_id: ref.media_id, mime: ref.mime, ...(Number.isSafeInteger(ref.size_bytes) ? { size_bytes: ref.size_bytes as number } : {}) };
  });
}

// One message. `key` is the bridge's own idempotent id — `db|<token>` from Viber's database (since 2026-12-10);
// earlier a notification's id or, for my messages read from the chat window, `out|<chat>|<time>|<hash>` — so a
// retry or a re-read writes nothing new.
// The author is `me` when the bridge marks the message as the owner's own (`mine: true`, typed in Viber from the
// phone — deploy/DESKTOP.md), else the phone when Viber shows it (the same person as their calls and SMS), else
// the chat's name. With files: kind photo (images) or file; the text is then optional.
export function viberMessage(body: Body): JournalEvent {
  const key = str(body.key); const chat = str(body.chat).replace(ISOLATES, '').trim().slice(0, 200); const phone = str(body.phone);
  const mine = body.mine === true;
  const text = typeof body.text === 'string' ? body.text : '';
  const files = attachments(body.media);
  const ms = Date.parse(str(body.received_at));
  if (!key) throw new HttpError(400, 'Нет key');
  if (!chat) throw new HttpError(400, 'Нет chat');
  if (phone && !PHONE.test(phone)) throw new HttpError(400, 'phone — номер вида +375…');
  if (!text.trim() && !files.length) throw new HttpError(400, 'Пустое сообщение');
  if (!Number.isFinite(ms)) throw new HttpError(400, 'received_at — некорректное время');
  const at = new Date(ms).toISOString();
  const viber = { chat, ...(phone ? { phone } : {}), ...(body.group === true ? { group: true } : {}), received_at: at };
  const kind = !files.length ? 'text' : files.every((file) => file.mime.startsWith('image/')) ? 'photo' : 'file';
  return {
    id: nameId(`viber|${key}`), schema_version: 1, source: 'viber', author: mine ? 'me' : `contact:viber:${phone || chat}`, ts: at, kind,
    payload: { ...(text.trim() ? { text } : {}), ...(files.length ? { media: files } : {}), data: { viber } },
  };
}

// How far apart in time my two equal texts in one chat are still one message read twice (the bubble's time is OCR'd,
// a first read may miss it and stamp the read's time): two identical messages of mine within it become one.
const MINE_SAME_MS = 3 * 86_400_000;
// Their message from a notification carries the notification's time, seconds to minutes after Viber's own.
const THEIRS_SAME_MS = 15 * 60_000;

// Keys of Viber's own message tokens, as the bridge posts messages (`db|<token>`).
const DB_KEY = /^db\|[0-9]{1,20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SEEN_MAX = 500;
function keys(value: unknown, max: number, name: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max || !value.every((key) => typeof key === 'string' && DB_KEY.test(key))) throw new HttpError(400, `${name} — до ${max} ключей db|<token>`);
  return value as string[];
}

// My message a Viber «seen» is about: written on the phone (its own event) or sent from the feed (the done action that
// the bridge matched with its copy in the base, `sent`).
function ownMessage(store: JournalStore, key: string): string | undefined {
  const event = store.getEvent(nameId(`viber|${key}`));
  if (event) return event.author === 'me' ? event.id : undefined;
  return store.actions.byExternal(VIBER_CONNECTOR, key)?.source_event ?? undefined;
}

// The desktop's last screenshot and the owner's clicks (viberscreen.ts): one desktop, one process.
export const desktopScreen = new ViberScreen();

export async function viber(request: IncomingMessage, response: ServerResponse, path: string, store: JournalStore, live: LiveFeed): Promise<void> {
  if (path.startsWith('screen') && await viberScreen(request, response, path, desktopScreen)) return;
  const upload = /^media\/([a-f0-9]{64})$/.exec(path);
  if (upload && request.method === 'PUT') return media(request, response, upload[1]!, store);
  if (request.method !== 'POST') throw new HttpError(405, 'Метод не поддерживается');
  if (path === 'messages') {
    const body = await readJson(request);
    const event = viberMessage(body);
    const viber = event.payload.data!.viber as { chat: string; phone?: string };
    const chat = { phone: viber.phone, name: viber.chat };
    // Keys `db|<Viber's message token>` come from Viber's own database: exact, no guessing — except while the reader
    // catches up on days the old notification bridge already wrote (`backfill: true`): those are matched by text or file.
    // Other keys: my message read back from the window with its time read differently is the one already written.
    const exact = str(body.key).startsWith('db|');
    const text = typeof event.payload.text === 'string' ? event.payload.text : '';
    const fresh = !store.getEvent(event.id);
    const seen = !fresh ? undefined
      : exact && body.backfill === true
        ? store.viber.backfillSeen(event.author, chat, text, (event.payload.media ?? []).map((file) => file.media_id), event.ts, event.author === 'me' ? MINE_SAME_MS : THEIRS_SAME_MS)
        : !exact && event.author === 'me' && event.kind === 'text' ? store.viber.mineSeen(chat, text, event.ts, MINE_SAME_MS) : undefined;
    if (seen) { json(response, 200, { id: seen }); return; }
    const result = store.appendEvent(event);
    if (result.created) { live.publish(result.event); store.status.seen(VIBER_CONNECTOR, result.event.received_at!); }
    json(response, result.created ? 201 : 200, { id: result.event.id });
    return;
  }
  // Read state from Viber's base: `read` — per chat the newest incoming message at or before its «read up to» (one
  // `read_up_to` per chat, only when the boundary moves); `seen` — my messages the other side has seen (✓✓ прочитано).
  if (path === 'reads') {
    const body = await readJson(request);
    const read = keys(body.read, readSyncConfig.batch_size, 'read'), seen = keys(body.seen, SEEN_MAX, 'seen');
    nativeReads(store, live, read.map((key) => nameId(`viber|${key}`)), 'viber');
    const at = new Date().toISOString();
    let receipts = 0;
    for (const key of seen) {
      const message = ownMessage(store, key);
      if (message && writeReceipt(store, live, { message, state: 'read', source: 'viber', connector: VIBER_CONNECTOR, at })) receipts += 1;
    }
    json(response, 200, { receipts });
    return;
  }
  // The bridge found the copy of a reply it sent (its token): kept on the action, so the reply gets its ✓✓.
  if (path === 'sent') {
    const body = await readJson(request);
    const action = str(body.action), key = str(body.key);
    if (!UUID.test(action) || !DB_KEY.test(key)) throw new HttpError(400, 'action и key db|<token>');
    store.actions.noteExternal(action, VIBER_CONNECTOR, key);
    response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  if (path === 'pulse') {
    const body = await readJson(request);
    const raw = str(body.state) || 'error';
    const state = STATES[raw] ?? 'error';
    const detail = state === 'ok' ? null : (str(body.detail) || raw).slice(0, 300);
    const previous = store.status.pulse(VIBER_CONNECTOR, state, detail, { state: raw }, new Date().toISOString());
    stateChanged(store, live, VIBER_CONNECTOR, state, previous, detail);
    response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  // The bridge (re)started: a send it had taken may or may not have gone out — it is not sent again.
  if (path === 'hello') {
    for (const action of store.actions.failRunning(VIBER_CONNECTOR, 'Мост Viber перезапустился во время отправки — проверьте в Viber, ушло ли сообщение')) actionChanged(store, live, action);
    response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  if (path === 'actions/next') {
    const action = store.actions.take(VIBER_CONNECTOR);
    if (!action) { response.writeHead(204, { 'Cache-Control': 'no-store' }).end(); return; }
    actionChanged(store, live, action);
    json(response, 200, { id: action.id, phone: action.params.chat_id, text: action.params.text });
    return;
  }
  const done = /^actions\/([0-9a-f-]{36})$/.exec(path);
  if (done) {
    const body = await readJson(request);
    if (body.status !== 'done' && body.status !== 'failed') throw new HttpError(400, 'status — done или failed');
    const error = body.status === 'failed' ? (str(body.error) || 'не отправлено').slice(0, 300) : null;
    const { action, changed } = store.actions.finish(done[1]!, VIBER_CONNECTOR, body.status, null, error);
    if (changed) actionChanged(store, live, action);
    response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  throw new HttpError(404, 'Маршрут не найден');
}
