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
import { accountOperation } from '../google/contact-account.ts';
import { flushContacts, trackEdit } from '../google/contact-auto.ts';
import { captureConfig, googleConfig } from '../config.ts';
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

  const writable = () => accounts.list().map((a) => a.email).filter((email) => accounts.writable(email));
  const destination = (allowed: string[]) => {
    const chosen = service.queue.destination();
    return chosen ? (allowed.includes(chosen) ? chosen : undefined) : allowed.length === 1 ? allowed[0] : undefined;
  };
  const access = async (email: string) => {
    const current = version(email);
    const token = await accounts.accessToken(email);
    return { store, fetch, token, writable: accounts.writable(email), valid: () => current === version(email) && Boolean(timer),
      publish: (e: import('../contracts/validate.ts').JournalEvent) => live.publish(e) };
  };
  let delay: ReturnType<typeof setTimeout> | undefined;
  service.track = (event) => {
    if (!timer || !configured()) return;
    const allowed = writable();
    trackEdit(service, event, allowed, destination(allowed));
    if (!delay) delay = setTimeout(() => {
      delay = undefined;
      for (const account of writable()) if (service.queue.jobs(account).length) void sync(account);
    }, googleConfig.contact_flush_ms);
  };

  function sync(email: string): Promise<void> {
    if (editing.has(email)) return Promise.resolve();
    const pending = running.get(email);
    if (pending) return pending;
    const state = service.account(email);
    if (!configured()) return Promise.resolve();
    const current = version(email);
    const read = async () => {
      try {
        const deps = await access(email);
        if (!deps.valid()) return;
        await flushContacts(email, deps, true);
        const changes = await readContactChanges(fetch, deps.token, state.cursor ?? undefined);
        if (current !== version(email) || !timer) return;
        const events = store.triage.contactEvents();
        const now = new Date().toISOString();
        const pending = new Map(service.queue.jobs(email).map((job) => [job.person, job]));
        const plan = planGoogleImport(email, changes, sourcePeople(events), service.copies(), events, now,
          (id, field) => pending.get(id)?.fields[field] !== undefined);
        const saved = store.importGoogleContacts(email, changes.syncToken, now, plan.updates, plan.journal);
        for (const event of saved) live.publish(event);
        await flushContacts(email, deps);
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

  function list(person?: string) {
    const main = destination(writable());
    return accounts.list().map(({ email }) => {
      const { syncedAt } = service.account(email);
      const pending = service.queue.jobs(email).filter((job) => !person || job.person === person);
      return { email, syncedAt, ...(main === email ? { primary: true } : {}),
        ...(pending.length ? { queued: pending.length, issue: pending.find((job) => job.issue)?.issue } : {}), ...(accounts.writable(email) ? { writable: true } : {}), pending: running.has(email), error: errors.get(email) ?? null };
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
      json(response, 200, { configured: configured(), accounts: configured() ? list(url.searchParams.get('person') ?? undefined) : [] });
      return true;
    }
    const hit = /^\/api\/google\/contacts\/accounts\/([^/]+)(\/(?:sync|copy|primary))?$/.exec(url.pathname);
    if (!hit) return false;
    const email = decodeURIComponent(hit[1]!);
    if (!accounts.list().some((account) => account.email === email)) throw new HttpError(404, 'Аккаунт Google Контактов не подключён');
    if (hit[2]) {
      if (request.method !== 'POST') return false;
      if (hit[2] === '/primary') {
        if (!accounts.writable(email)) throw new HttpError(403, 'Разрешите запись в Google Контакты');
        service.queue.choose(email);
        json(response, 200, { ok: true });
        return true;
      }
      const body = await readBody(request, captureConfig.max_event_bytes);
      let input;
      try { input = JSON.parse(body.toString('utf8')); } catch { throw new HttpError(400, 'Не удалось прочитать запрос'); }
      const other = hit[2] === '/copy' && input?.action === 'move' ? input.target : undefined;
      if (other !== undefined && !accounts.list().some((a) => a.email === other)) throw new HttpError(404, 'Аккаунт назначения не подключён');
      const locked: string[] = other ? [email, other] : [email];
      const before = locked.map(version);
      await Promise.all(locked.map((a) => running.get(a)));
      if (locked.some((a, i) => editing.has(a) || running.has(a) || before[i] !== version(a))) throw new HttpError(409, 'Дождитесь обновления контакта');
      locked.forEach((a) => editing.add(a));
      try {
        const deps = await access(email);
        const result = hit[2] === '/copy' ? await accountOperation(input, email, deps, other ? await access(other) : undefined)
          : await syncContact(input, email, deps);
        json(response, 200, result);
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(502, 'Нет ответа Google. Сверьте карточку перед повтором.');
      } finally { locked.forEach((a) => editing.delete(a)); }
      if (input.action === 'push' && before[0] === version(email)) void sync(email);
      return true;
    }
    if (request.method === 'DELETE') {
      if (editing.has(email)) throw new HttpError(409, 'Дождитесь завершения операции');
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
    stop() { clearTimeout(delay); service.track = undefined; clearInterval(timer); timer = undefined; },
  };
}
