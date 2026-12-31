import type { Fetch } from './oauth.ts';
import { GoogleError } from './calendarwrite.ts';

// The owner's Google Tasks over HTTP (Tasks API v1, docs/plans/2026-12-31-google-tasks-design.md): the lists, the default
// one, a list's tasks (closed, hidden and deleted ones too — a deletion is seen), add, change, delete a task. Google keeps
// only a task's date: the due is written as that day at 00:00 UTC. What to write is decided by taskssync.ts. Titles never
// reach the log.

const API = 'https://tasks.googleapis.com/tasks/v1';
type Accounts = { accessToken(email: string): Promise<string> };
export type TaskInput = { title?: string; notes?: string; due?: string | null; done?: boolean };

// The body Google takes: only the fields given; reopening clears the time it was completed.
export function tasksBody(input: TaskInput): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title;
  if (input.notes !== undefined) body.notes = input.notes;
  if (input.due !== undefined) body.due = input.due ? `${input.due}T00:00:00.000Z` : null;
  if (input.done !== undefined) Object.assign(body, input.done ? { status: 'completed' } : { status: 'needsAction', completed: null });
  return body;
}

export class TasksClient {
  #accounts: Accounts;
  #fetch: Fetch;
  constructor({ accounts, fetch }: { accounts: Accounts; fetch: Fetch }) { this.#accounts = accounts; this.#fetch = fetch; }

  async #call(account: string, method: string, path: string, body?: unknown): Promise<Record<string, any>> {
    const token = await this.#accounts.accessToken(account);
    const response = await this.#fetch(`${API}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (method === 'DELETE' && (response.status === 404 || response.status === 410)) return {}; // gone already
    if (!response.ok) {
      // 403 with «accessNotConfigured» — the Tasks API is off in the owner's Cloud project; else the grant lacks it.
      const reason = response.status === 403 ? String(((await response.json().catch(() => ({}))) as any)?.error?.errors?.[0]?.reason ?? '') : '';
      throw Object.assign(new GoogleError(response.status), { reason });
    }
    return response.status === 204 ? {} : await response.json() as Record<string, any>;
  }

  async lists(account: string): Promise<{ id: string; title: string }[]> {
    const body = await this.#call(account, 'GET', '/users/@me/lists?maxResults=100');
    return (body.items ?? []).map((item: Record<string, any>) => ({ id: String(item.id), title: String(item.title ?? '').trim() || 'Список' }));
  }

  async defaultList(account: string): Promise<string> {
    const body = await this.#call(account, 'GET', '/users/@me/lists/@default');
    if (typeof body.id !== 'string' || !body.id) throw new GoogleError(502);
    return body.id;
  }

  async createList(account: string, title: string): Promise<string> {
    const body = await this.#call(account, 'POST', '/users/@me/lists', { title });
    if (typeof body.id !== 'string' || !body.id) throw new GoogleError(502);
    return body.id;
  }

  // A list's tasks, each with its `list`; at most 20 pages of 100.
  async tasks(account: string, list: string): Promise<Record<string, any>[]> {
    const items: Record<string, any>[] = [];
    let page = '';
    for (let round = 0; round < 20; round += 1) {
      const query = new URLSearchParams({ showCompleted: 'true', showHidden: 'true', showDeleted: 'true', maxResults: '100', ...(page ? { pageToken: page } : {}) });
      const body = await this.#call(account, 'GET', `/lists/${encodeURIComponent(list)}/tasks?${query}`);
      items.push(...(body.items ?? []).map((item: Record<string, any>) => ({ ...item, list })));
      page = body.nextPageToken ?? '';
      if (!page) break;
    }
    return items;
  }

  insert(account: string, list: string, input: TaskInput, parent: string | null = null): Promise<Record<string, any>> {
    return this.#call(account, 'POST', `/lists/${encodeURIComponent(list)}/tasks${parent ? `?parent=${encodeURIComponent(parent)}` : ''}`, tasksBody(input));
  }

  patch(account: string, list: string, id: string, input: TaskInput): Promise<Record<string, any>> {
    return this.#call(account, 'PATCH', `/lists/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}`, tasksBody(input));
  }

  async remove(account: string, list: string, id: string): Promise<void> {
    await this.#call(account, 'DELETE', `/lists/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}`);
  }
}
