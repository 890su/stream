import type { IncomingMessage, ServerResponse } from 'node:http';
import type { JournalEvent } from '../contracts/validate.ts';

// Cloudflare closes a proxied connection after 100 s without bytes; a comment line keeps it open.
const HEARTBEAT_MS = 25_000;
const RETRY_MS = 3_000;

// Pushes newly appended journal events to every open client (Server-Sent Events).
// In-process only: one server, one owner (CONTEXT.md, rule 10).
export class LiveFeed {
  #clients = new Set<ServerResponse>();
  #listeners = new Set<(event: JournalEvent) => void>();
  #heartbeat: NodeJS.Timeout | undefined;

  subscribe(request: IncomingMessage, response: ServerResponse): void {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    response.write(`retry: ${RETRY_MS}\n: connected\n\n`);
    this.#clients.add(response);
    this.#heartbeat ??= setInterval(() => { for (const client of this.#clients) client.write(': ping\n\n'); }, HEARTBEAT_MS).unref();
    request.on('close', () => {
      this.#clients.delete(response);
      if (!this.#clients.size) { clearInterval(this.#heartbeat); this.#heartbeat = undefined; }
    });
  }

  // Told of every event that reaches this journal's readers, whoever wrote it (src/share/hub.ts).
  onPublish(listener: (event: JournalEvent) => void): void { this.#listeners.add(listener); }

  // «Something besides the journal changed, ask again»: the tasks others gave (CONCEPT.md §2.16).
  signal(name: string): void { for (const client of this.#clients) client.write(`event: ${name}\ndata: {}\n\n`); }

  publish(event: JournalEvent): void {
    const message = `event: append\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of this.#clients) client.write(message);
    for (const listener of this.#listeners) listener(event);
  }

  // Ends every connection: the access behind them is gone (the tasks app, CONCEPT.md §2.16).
  close(): void { for (const client of this.#clients) client.end(); }

  get size(): number { return this.#clients.size; }
}
