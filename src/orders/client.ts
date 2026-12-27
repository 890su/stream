// The order bot's entry for Stream (it890-orders, app/stream.py): publish a task, list the orders, send the works written
// here. Plain HTTPS with the connector's own secret; a failure says what to do, in words. `fetch` is injected in tests.
import { HttpError } from '../server/errors.ts';
import { readFileSync } from 'node:fs';
import { check } from '../contracts/validate.ts';
const commandResult = JSON.parse(readFileSync(new URL('../../contracts/order-command-result.schema.json', import.meta.url), 'utf8'));
const commandInput = JSON.parse(readFileSync(new URL('../../contracts/order-command.schema.json', import.meta.url), 'utf8'));

export interface OrderPerson { id: number | null; name: string }
export interface OrderEpisode { n: number; status: string; warranty: boolean; field: boolean; executor: OrderPerson; started_at: string; ended_at: string | null; actual_min: number | null; billable_min: number | null; result: string; intervals?: { start: string; end: string | null }[] }
export interface Order {
  id: number; number: string; version?: number; source: string; key: string | null; status: string; urgent: boolean; field: boolean; warranty: boolean; title: string; text: string;
  author: OrderPerson; executor: OrderPerson | null; contact: { phone: string; name: string; counterparty: string };
  created_at: string; accepted_at: string | null; closed_at: string | null; result: string; episodes: OrderEpisode[]; url: string | null;
}
export interface NewOrder { key: string; title: string; text: string; urgent: boolean; field: boolean; author?: { id?: number; name: string } }
export interface OrderWorks { text: string; price: number | null; cost: number | null }
export type OrderFetch = (url: string, init: RequestInit) => Promise<Response>;
export interface OrderCommand { id: string; operation: string; expected_version: number; actor: { id: number; name: string }; params: Record<string, unknown> }

const REASONS: Record<number, string> = { 400: 'проверьте параметры действия', 403: 'ключ или исполнитель не допущен к боту', 404: 'бот не знает Stream — нужна его новая версия', 409: 'заявка изменилась или действие недоступно — обновите её', 410: 'эта заявка удалена в боте',
  502: 'Telegram не принял заявку — повторите', 503: 'бот не настроен на группу' };

export function orderClient({ url, secret, timeoutMs, fetch: call }: { url: string; secret: string; timeoutMs: number; fetch: OrderFetch }) {
  async function request<T>(method: string, path: string, body?: unknown, command = false): Promise<T> {
    let response: Response;
    try {
      response = await call(`${url}${path}`, { method, headers: { Authorization: `Bearer ${secret}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(timeoutMs) });
    } catch { throw new HttpError(502, 'Бот заявок не отвечает — повторите через минуту'); }
    const answer = await response.json().catch(() => null) as (T & { ok?: boolean }) | null;
    if (!response.ok || !answer?.ok) throw new HttpError(command && [400, 403, 404, 409].includes(response.status) ? response.status : response.status === 410 ? 409 : 502, `Бот заявок: ${REASONS[response.status] ?? `ошибка ${response.status}`}`);
    return answer;
  }
  return {
    create: async (order: NewOrder): Promise<Order> => (await request<{ order: Order }>('POST', '/stream/orders', order)).order,
    list: async (days: number): Promise<Order[]> => (await request<{ orders: Order[] }>('GET', `/stream/orders?days=${days}`)).orders,
    works: async (id: number, works: OrderWorks): Promise<void> => { await request('POST', `/stream/orders/${id}/works`, works); },
    command: async (id: number, input: OrderCommand): Promise<Order> => {
      check(input, commandInput, 'order-command');
      const result = await request<{ order: Order; command: string }>('POST', `/stream/orders/${id}/commands`, input, true);
      try { check(result, commandResult, 'order-command-result'); } catch { throw new HttpError(502, 'Обработчик вернул некорректный результат команды'); }
      if (result.command !== input.id || result.order.id !== id) throw new HttpError(502, 'Обработчик вернул результат другой команды');
      return result.order;
    },
  };
}
export type OrderClient = ReturnType<typeof orderClient>;
