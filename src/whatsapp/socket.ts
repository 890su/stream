import { mkdirSync } from 'node:fs';
import makeWASocket, { Browsers, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, useMultiFileAuthState, type WAMessage } from 'baileys';
import type { SocketFactory, WaKey, WaMessage, WaReceipt, WaUpdate } from './types.ts';

// The only file that imports Baileys (docs/plans/2026-11-20-whatsapp-baileys-design.md): one linked-device
// connection behind the narrow WaSocket interface. The session keys live in `authDir` (the data volume, never git).
// The connection settings are SOCKET_OPTIONS. The logger prints messages only, never objects: those may carry
// message content.

type Logger = NonNullable<Parameters<typeof makeWASocket>[0]['logger']>;
const say = (obj: unknown, msg?: string) => msg ?? (typeof obj === 'string' ? obj : '');
const quiet: Logger = {
  level: 'warn',
  child: () => quiet,
  trace() {}, debug() {}, info() {},
  warn(obj: unknown, msg?: string) { console.warn('WhatsApp:', say(obj, msg)); },
  error(obj: unknown, msg?: string) { console.error('WhatsApp:', say(obj, msg)); },
};

// How Stream connects: never shown as online (the phone keeps showing WhatsApp notifications), its own sends do not
// come back as messages, no link previews, no full history. Baileys' default history sync (all but FULL) is kept on
// purpose: it carries the LID ↔ phone mappings (Baileys warns that without them sessions break); of the history itself
// (`messaging-history.set`) the client keeps only the last `history_h` hours.
export const SOCKET_OPTIONS = {
  markOnlineOnConnect: false, emitOwnEvents: false, syncFullHistory: false, generateHighQualityLinkPreview: false,
} as const;

// Saving the session keys must never reject unhandled: that would stop the whole server (journal, Telegram, all).
export const saveQuietly = (save: () => Promise<void>) => (): void => {
  save().catch((error: unknown) => console.error('WhatsApp: saving keys failed —', (error as { code?: string } | null)?.code ?? 'error'));
};

// Baileys' connection.update → ours: the state, the QR, whether the phone unlinked this device or WhatsApp asked for
// a new connection (515, right after the QR is scanned), why it closed.
export function updateOf(update: { connection?: string; qr?: string; lastDisconnect?: { error?: unknown } }): WaUpdate {
  const error = update.lastDisconnect?.error as { output?: { statusCode?: number }; message?: string } | undefined;
  const result: WaUpdate = { loggedOut: error?.output?.statusCode === DisconnectReason.loggedOut };
  if (error?.output?.statusCode === DisconnectReason.restartRequired) result.restart = true;
  if (update.connection === 'open' || update.connection === 'close' || update.connection === 'connecting') result.connection = update.connection;
  if (update.qr) result.qr = update.qr;
  if (error?.message) result.reason = String(error.message).slice(0, 120);
  return result;
}

// Baileys' messages.update → receipts of the owner's own messages (CONCEPT.md §8.4): the status of a message the owner
// sent — DELIVERY_ACK (3) is delivered, READ (4) and PLAYED (5, a voice listened to) are read. The owner reading
// someone else's message (`fromMe` false), the server's own ack and every other kind of update are not receipts.
const RECEIPT_STATUS: Record<number, WaReceipt['state']> = { 3: 'delivered', 4: 'read', 5: 'read' };
export function receiptsOf(updates: { key?: { id?: string | null; fromMe?: boolean | null } | null; update?: { status?: unknown } | null }[]): WaReceipt[] {
  const receipts: WaReceipt[] = [];
  for (const { key, update } of updates) {
    const state = typeof update?.status === 'number' ? RECEIPT_STATUS[update.status] : undefined;
    if (state && key?.fromMe === true && key.id) receipts.push({ id: key.id, state });
  }
  return receipts;
}

export function incomingReads(updates: { key?: WaKey | null; update?: { status?: unknown } | null }[]): WaKey[] {
  return updates.flatMap(({key, update}) => key?.fromMe === false && key.id && key.remoteJid && (update?.status === 4 || update?.status === 5) ? [key] : []);
}

export const createSocket: SocketFactory = async (authDir) => {
  mkdirSync(authDir, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const latest = await fetchLatestBaileysVersion().catch(() => null);
  const sock = makeWASocket({
    ...SOCKET_OPTIONS, auth: state, logger: quiet, browser: Browsers.ubuntu('Stream'), ...(latest?.version ? { version: latest.version } : {}),
  });
  sock.ev.on('creds.update', saveQuietly(saveCreds));
  return {
    onUpdate: (fn) => { sock.ev.on('connection.update', (update) => fn(updateOf(update))); },
    onMessages: (fn) => { sock.ev.on('messages.upsert', (upsert) => { void fn({ messages: upsert.messages as unknown as WaMessage[], type: upsert.type }); }); },
    onHistory: (fn) => { sock.ev.on('messaging-history.set', (history) => { void fn((history.messages ?? []) as unknown as WaMessage[]); }); },
    onReceipts: (fn) => { sock.ev.on('messages.update', (updates) => { const receipts = receiptsOf(updates); if (receipts.length) fn(receipts); }); },
    onRead: (fn) => { sock.ev.on('messages.update', updates => { const keys = incomingReads(updates); if (keys.length) fn(keys); }); },
    readMessages: async (keys) => { await sock.readMessages(keys.map(key => ({ remoteJid: key.remoteJid, id: key.id, fromMe: key.fromMe }))); },
    sendText: async (jid, text) => {
      const sent = await sock.sendMessage(jid, { text });
      if (!sent?.key.id) throw new Error('WhatsApp did not return the message id');
      return sent.key.id;
    },
    download: (message) => downloadMediaMessage(message as unknown as WAMessage, 'buffer', {}, { logger: quiet, reuploadRequest: sock.updateMediaMessage }),
    pnForLid: (lid) => sock.signalRepository.lidMapping.getPNForLID(lid),
    hasAccount: async (phone) => Boolean((await sock.onWhatsApp(phone))?.[0]?.exists),
    end: () => { void sock.end(undefined); },
  };
};
