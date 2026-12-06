import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from './live.ts';
import { EmailAccounts, accountProblem } from '../email/accounts.ts';
import { EmailClient } from '../email/client.ts';
import type { MailAccountInput, MailboxFactory } from '../email/types.ts';
import { createMailbox } from '../email/transport.ts';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';

// E-mail as a channel (CONCEPT.md §8.5, deploy/EMAIL.md): the mailboxes added on «Система» and one client each.
// GET /api/email/accounts — the boxes (never a password), their state and the senders the directory does not know;
// POST — add a box or a new password for it (it starts at once); DELETE /api/email/accounts/<key> — forget it (what was
// written stays in the journal).

export type EmailOptions = { dir: string; factory?: MailboxFactory; retryMs?: number };

export function createMail({ store, live, options }: { store: JournalStore; live: LiveFeed; options: EmailOptions }) {
  const accounts = new EmailAccounts(join(options.dir, 'email-accounts.json'));
  const factory: MailboxFactory = options.factory ?? createMailbox;
  const clients = new Map<string, EmailClient>();
  let listening = false;
  const clientOf = (key: string) => {
    let client = clients.get(key);
    const account = accounts.get(key);
    if (!client && account) {
      client = new EmailClient({ account, store, live, factory, dir: join(options.dir, 'state'), retryMs: options.retryMs });
      clients.set(key, client);
    }
    return client;
  };
  const startAll = () => { for (const account of accounts.all()) clientOf(account.key)!.start(); };

  async function route(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean> {
    if (url.pathname === '/api/email/accounts' && request.method === 'GET') {
      json(response, 200, { accounts: accounts.list().map((account) => ({
        ...account, state: store.status.get(account.key) ?? null,
        unknown: [...(clients.get(account.key)?.unknown.entries() ?? [])].map(([address, count]) => ({ address, count })).reverse(),
      })) });
      return true;
    }
    if (url.pathname === '/api/email/accounts' && request.method === 'POST') {
      const body = JSON.parse((await readBody(request, 4096)).toString('utf8') || '{}') as Partial<MailAccountInput>;
      const input = { ...body, imap_port: Number(body.imap_port), smtp_port: Number(body.smtp_port) };
      const problem = accountProblem(input);
      if (problem) throw new HttpError(400, problem);
      const account = accounts.add(input as MailAccountInput);
      clients.get(account.key)?.stop();
      clients.delete(account.key);
      if (listening) clientOf(account.key)!.start();
      json(response, 201, { key: account.key });
      return true;
    }
    const one = /^\/api\/email\/accounts\/(email_[a-z0-9]{4,16})$/.exec(url.pathname);
    if (one && request.method === 'DELETE') {
      clients.get(one[1]!)?.stop();
      clients.delete(one[1]!);
      if (!accounts.remove(one[1]!)) throw new HttpError(404, 'Такого ящика нет');
      json(response, 200, { ok: true });
      return true;
    }
    return false;
  }

  return {
    route,
    clients: () => [...clients.values()],
    start(): void { listening = true; startAll(); },
    stop(): void { listening = false; for (const client of clients.values()) client.stop(); },
  };
}
