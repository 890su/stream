// Connects Google Contacts accounts and imports their changes into the Stream directory.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from './live.ts';
import type { GoogleAccounts, Fetch } from '../google/oauth.ts';
import { NeedsLogin } from '../google/oauth.ts';
import { readContactChanges } from '../google/people.ts';
import { planGoogleImport } from '../google/contact-import.ts';
import { sourcePeople } from '../contacts/fold.ts';
import { HttpError } from './errors.ts';
import { syncContact } from '../google/contact-sync.ts';
import { captureConfig } from '../config.ts';
import { json, readBody } from './body.ts';

export function createGoogleContacts({ store, live, accounts, fetch, configured, pollSeconds }: {
  store: JournalStore; live: LiveFeed; accounts: GoogleAccounts; fetch: Fetch; configured: () => boolean; pollSeconds: number;
}) {
  const service = store.googleContacts;
  const errors = new Map<string, string>();
  const editing = new Set<string>();
  const running = new Map<string, Promise<void>>();
  const versions = new Map<string, number>();
  let timer: ReturnType<typeof setInterval> | undefined;
  const version = (email: string) => versions.get(email) ?? 0;
  const invalidate = (email: string) => versions.set(email, version(email) + 1);

  function sync(email: string): Promise<void> {
    if (editing.has(email)) return Promise.resolve();
    const pending = running.get(email);
    if (pending) return pending;
    const state = service.account(email);
    if (!configured()) return Promise.resolve();
    const current = version(email);
    const read = async () => {
      try {
        const changes = await readContactChanges(fetch, await accounts.accessToken(email), state.cursor ?? undefined);
        if (current !== version(email) || !timer) return;
        const events = store.triage.contactEvents();
        const now = new Date().toISOString();
        const plan = planGoogleImport(email, changes, sourcePeople(events), service.copies(), events, now);
        const saved = store.importGoogleContacts(email, changes.syncToken, now, plan.updates, plan.journal);
        for (const event of saved) live.publish(event);
        errors.delete(email);
      } catch (error) {
        if (current !== version(email) || !timer) return;
        const status = error instanceof Error ? /^Google Контакты: HTTP (\d+)$/.exec(error.message)?.[1] : undefined;
        errors.set(email, error instanceof NeedsLogin || status === '401' ? 'Нужен повторный вход'
          : status === '403' ? 'Проверьте разрешение на контакты и включение People API' : 'Не удалось прочитать контакты Google');
      }
    };
    const work = read().finally(() => { if (running.get(email) === work) running.delete(email); });
    running.set(email, work);
    return work;
  }

  function list() {
    return accounts.list().map(({ email }) => {
      const { syncedAt } = service.account(email);
      return { email, syncedAt, ...(accounts.writable(email) ? { writable: true } : {}), pending: running.has(email), error: errors.get(email) ?? null };
    });
  }

  function linked(email: string): Promise<void> {
    invalidate(email);
    running.delete(email);
    errors.delete(email);
    return sync(email);
  }

  async function route(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean> {
    if (url.pathname === '/api/google/contacts' && request.method === 'GET') {
      json(response, 200, { configured: configured(), accounts: configured() ? list() : [] });
      return true;
    }
    const hit = /^\/api\/google\/contacts\/accounts\/([^/]+)(\/sync)?$/.exec(url.pathname);
    if (!hit) return false;
    const email = decodeURIComponent(hit[1]!);
    if (!accounts.list().some((account) => account.email === email)) throw new HttpError(404, 'Аккаунт Google Контактов не подключён');
    if (hit[2]) {
      if (request.method !== 'POST') return false;
      const body = await readBody(request, captureConfig.max_event_bytes);
      let input;
      try { input = JSON.parse(body.toString('utf8')); } catch { throw new HttpError(400, 'Не удалось прочитать запрос'); }
      const current = version(email);
      await running.get(email);
      if (editing.has(email) || current !== version(email)) throw new HttpError(409, 'Дождитесь обновления контакта');
      editing.add(email);
      try {
        const result = await syncContact(input, email, { store, fetch, token: await accounts.accessToken(email),
          writable: accounts.writable(email), valid: () => current === version(email), publish: (e) => live.publish(e) });
        json(response, 200, result);
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(502, 'Нет ответа Google. Сверьте карточку перед повтором.');
      } finally { editing.delete(email); }
      if (input.action === 'push' && current === version(email)) void sync(email);
      return true;
    }
    if (request.method === 'DELETE') {
      invalidate(email);
      running.delete(email);
      errors.delete(email);
      accounts.remove(email);
      json(response, 200, { ok: true });
      return true;
    }
    if (request.method === 'POST') {
      await sync(email); // «Обновить»: read now
      json(response, 200, { accounts: list() });
      return true;
    }
    return false;
  }
  const poll = () => { for (const { email } of accounts.list()) void sync(email); };
  return {
    route, linked,
    start() { timer = setInterval(poll, pollSeconds * 1000); timer.unref(); poll(); },
    stop() { clearInterval(timer); timer = undefined; },
  };
}
