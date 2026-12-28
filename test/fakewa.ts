// A fake WhatsApp linked-device connection for tests (src/whatsapp/types.ts): the test emits connection updates and
// messages, sees what was sent, and makes a send or a LID lookup fail. No Baileys, no network.
import type { SocketFactory, WaKey, WaMessage, WaReceipt, WaSocket, WaUpdate } from '../src/whatsapp/types.ts';

export class FakeSocket implements WaSocket {
  sent: { jid: string; text: string }[] = [];
  failSend = false;
  pn = new Map<string, string>();
  downloads = new Map<string, Buffer>();   // message id → file bytes; others fail to download
  ended = false;
  failEnd = false;                         // end() throws (a socket that is already gone)
  #updates: ((update: WaUpdate) => void)[] = [];
  #messages: ((upsert: { messages: WaMessage[]; type: string }) => Promise<void>)[] = [];
  #history: ((messages: WaMessage[]) => Promise<void>)[] = [];
  #receipts: ((receipts: WaReceipt[]) => void)[] = [];
  #reads: ((keys: WaKey[]) => void)[] = [];
  readKeys: WaKey[] = [];
  #counter = 0;

  onUpdate(fn: (update: WaUpdate) => void): void { this.#updates.push(fn); }
  onMessages(fn: (upsert: { messages: WaMessage[]; type: string }) => Promise<void>): void { this.#messages.push(fn); }
  onHistory(fn: (messages: WaMessage[]) => Promise<void>): void { this.#history.push(fn); }
  onReceipts(fn: (receipts: WaReceipt[]) => void): void { this.#receipts.push(fn); }
  onRead(fn: (keys: WaKey[]) => void): void { this.#reads.push(fn); }
  emitReads(keys: WaKey[]): void { for (const fn of this.#reads) fn(keys); }
  async readMessages(keys: WaKey[]): Promise<void> { this.readKeys.push(...keys); }
  async sendText(jid: string, text: string): Promise<string> {
    if (this.failSend) throw new Error('fake send failed');
    this.sent.push({ jid, text });
    return `SENT${++this.#counter}`;
  }
  async download(message: WaMessage): Promise<Buffer> {
    const bytes = this.downloads.get(message.key.id ?? '');
    if (!bytes) throw new Error('no media in the fake');
    return bytes;
  }
  async pnForLid(lid: string): Promise<string | null> { return this.pn.get(lid) ?? null; }
  accounts = new Set<string>(); // numbers with WhatsApp
  async hasAccount(phone: string): Promise<boolean> { return this.accounts.has(phone); }
  end(): void {
    if (this.failEnd) throw new Error('fake end failed');
    this.ended = true;
  }

  emitUpdate(update: WaUpdate): void { for (const fn of this.#updates) fn(update); }
  async emitMessages(messages: WaMessage[], type = 'notify'): Promise<void> { for (const fn of this.#messages) await fn({ messages, type }); }
  async emitHistory(messages: WaMessage[]): Promise<void> { for (const fn of this.#history) await fn(messages); }
  emitReceipts(receipts: WaReceipt[]): void { for (const fn of this.#receipts) fn(receipts); }
}

export function fakeWa() {
  const sockets: FakeSocket[] = [];
  const dirs: string[] = [];
  const factory: SocketFactory = async (authDir) => { const socket = new FakeSocket(); sockets.push(socket); dirs.push(authDir); return socket; };
  return { factory, sockets, dirs, last: () => sockets.at(-1)! };
}

export async function waitFor(check: () => boolean, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('waitFor: timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
