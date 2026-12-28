// What an order of the bot means for its task (CONCEPT.md §2.15). Pure: the order, the task as it is, and the order as it was seen
// last (`task.remote`) → the task's change, or null. Only what changed in the bot is written, so what the owner edited here
// stays: a title or a description is replaced only while it is still the one that came from there.
import { nameId } from '../ids.ts';
import { worksConfig } from '../config.ts';
import { isOpen, type Remote, type Task, type WorkLine } from '../tasks/fold.ts';
import { isClosed, stageTo, stateOf, type StagedKind, type StateTable } from '../exchange/states.ts';
import type { Order, OrderWorks } from './client.ts';

export const orderTaskId = (connector: string, order: Order): string =>
  (order.source === 'stream' && order.key && /^[0-9a-f-]{36}$/.test(order.key) ? order.key : nameId(`order|${connector}|${order.id}`));

// `states` — the connector's states in ours; `kind` — the kind the task is of here (its own or its project's).
export interface SyncContext { connector: string; project: string; executor: string; states: StateTable; kind?: (task: Task | null) => StagedKind | null; party: (person: { id: number | null; name: string }) => string }
const hash = (value: unknown): string => nameId(JSON.stringify(value)).slice(0, 8);
const line = (text: string, max: number): string => { const flat = text.replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat; };

export const titleOf = (order: Order): string => line(order.title || order.text.split('\n').find((row) => row.trim()) || `Заявка ${order.number}`, 120);

// The finished work of the order as lines of the work log, one per episode; a refused one is nobody's work.
export function episodeLines(connector: string, order: Order): WorkLine[] {
  const work = worksConfig.types.find((type) => type.key === 'work')!;
  return order.episodes.filter((episode) => episode.ended_at && episode.status !== 'refused' && (episode.actual_min || episode.billable_min || episode.result)).map((episode) => {
    const minutes = episode.actual_min ?? episode.billable_min; // an on-site order has no timer: only the billable time
    return { id: `order-${connector.replace(/_/g, '-')}-${order.id}-${episode.n}`, at: new Date(episode.ended_at!).toISOString(), type: work.id,
      text: (episode.result || `Работа по заявке ${order.number}`).slice(0, 1000), act: !episode.warranty,
      ...(minutes === null ? {} : { qty: minutes, unit: 'min' }),
      fields: { ...(episode.executor.name ? { who: episode.executor.name.slice(0, 100) } : {}), ...(episode.billable_min === null ? {} : { billable_min: episode.billable_min }) } };
  });
}

export function remoteOf(connector: string, order: Order): Remote {
  const episode = (order.episodes ?? []).find((item) => !item.ended_at && item.status !== 'refused');
  const intervals = episode?.intervals ?? [];
  const elapsed_ms = intervals.reduce((sum, item) => sum + (item.end ? Math.max(0, Date.parse(item.end) - Date.parse(item.start)) : 0), 0);
  const running = intervals.find((item) => !item.end);
  return { elapsed_ms, ...(running && order.status === 'accepted' && !order.field ? { running_since: running.start } : {}), connector, id: order.id, number: order.number, status: order.status, title: titleOf(order), text: hash(order.text), works: hash(episodeLines(connector, order)),
    ...(order.version === undefined ? {} : { version: order.version, field: order.field, warranty: order.warranty }),
    ...(order.url ? { url: order.url } : {}), ...(order.executor ? { executor: order.executor.name.slice(0, 100) || String(order.executor.id), executor_id: order.executor.id ?? 0 } : {}),
    ...(order.accepted_at ? { accepted_at: order.accepted_at } : {}), ...(order.closed_at ? { closed_at: order.closed_at } : {}) };
}

const noteOf = (order: Order): string => order.text.trim().slice(0, 1000);

export function orderChange(order: Order, task: Task | null, ctx: SyncContext): Record<string, unknown> | null {
  const remote = remoteOf(ctx.connector, order);
  const before = task?.remote ?? null;
  const lines = episodeLines(ctx.connector, order);
  const author = ctx.party(order.author);
  const mine = author === 'me' || order.source === 'stream';
  const executors = [order.executor ? ctx.party(order.executor) : `name:${ctx.executor}`];
  if (before && JSON.stringify(before) === JSON.stringify(remote) && JSON.stringify(task?.roles.executors) === JSON.stringify(executors)) return null;
  const controller = mine && !executors.includes('me') ? 'me' : null;
  const state = stateOf(ctx.states, order.status);
  const closed = isClosed(ctx.states, order.status);
  const stage = closed ? null : stageTo(ctx.states, order.status, ctx.kind?.(task) ?? null, task?.stage);
  const result = (order.result || state.result || '').slice(0, 500);
  const minutes = order.episodes.filter((item) => item.status !== 'refused').reduce((sum, item) => sum + (item.actual_min ?? 0), 0);
  const report = { ...(task?.report ?? {}), ...(result ? { note: result } : {}), ...(minutes ? { duration_min: minutes } : {}), missing: [] };

  if (!task) {
    if (order.status === 'deleted') return null;
    const contact = order.contact.phone && /^\+\d{6,15}$/.test(order.contact.phone) ? [`tel:${order.contact.phone}`] : [];
    return { op: 'create', title: titleOf(order), project: ctx.project, remote, ...(noteOf(order) && noteOf(order) !== titleOf(order) ? { note: noteOf(order) } : {}),
      roles: { author: order.author.name || order.author.id ? author : null, responsible: executors.includes('me') ? 'me' : null, executors, controller, ...(contact.length ? { members: contact } : {}) },
      status: state.status, ...(stage ? { stage: stage.id } : {}),
      ...(closed ? { report } : {}), ...(lines.length ? { works_set: lines } : {}) };
  }
  const change: Record<string, unknown> = { op: 'update', remote };
  if (task.execution && before?.status !== order.status && order.status !== 'paused') change.execution = null;
  if (before && before.title !== remote.title && task.title === before.title) change.title = remote.title;
  if (before && before.text !== remote.text && hash(task.note ?? '') === before.text) change.note = noteOf(order);
  if (!before || before.executor_id !== remote.executor_id || JSON.stringify(task.roles.executors) !== JSON.stringify(executors)) change.roles = { executors, controller, ...(executors.includes('me') ? { responsible: 'me' } : {}) };
  const was = before ? isClosed(ctx.states, before.status) : false;
  if (stage && before?.status !== order.status && isOpen(task)) { change.stage = stage.id; if (task.status !== stage.base) change.status = stage.base; }
  if (closed && !was && isOpen(task)) { change.status = state.status; change.report = report; }
  else if (closed && task.status === 'done' && state.status === 'done' && before?.works !== remote.works) change.report = report; // the report edited in the bot
  if (!closed && was && !isOpen(task)) change.status = 'todo'; // back in work: a warranty case
  if (before?.works !== remote.works && (lines.length || before)) {
    if (lines.length) change.works_set = lines;
    const kept = new Set(lines.map((item) => item.id));
    const gone = (task.works ?? []).filter((item) => item.id.startsWith(`order-${ctx.connector.replace(/_/g, '-')}-${order.id}-`) && !kept.has(item.id)).map((item) => item.id);
    if (gone.length) change.works_remove = gone;
  }
  return change;
}

// The works the owner wrote in Stream, for the bot's table: the bot's own time stays out (it is there already). null — none.
// Sums in the connector's currency only; the costs go only when the project says so.
export function worksForTable(task: Task, { currency, costs, connector }: { currency: string; costs: boolean; connector: string }): OrderWorks | null {
  const own = (task.works ?? []).filter((item) => !item.id.startsWith(`order-${connector.replace(/_/g, '-')}-`));
  if (!own.length) return null;
  const roles = new Map(worksConfig.types.map((type) => [type.id, type.role]));
  const sum = (items: WorkLine[], key: 'price' | 'cost') => { const values = items.filter((item) => typeof item[key] === 'number' && item.currency === currency); return values.length ? Math.round(values.reduce((total, item) => total + item[key]!, 0) * 100) / 100 : null; };
  const role = (item: WorkLine) => roles.get(item.type ?? '') ?? 'line';
  const deal = own.filter((item) => role(item) === 'deal' && item.currency === currency && typeof item.price === 'number').sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  const lines = own.filter((item) => role(item) === 'line');
  const text = [...lines].sort((a, b) => a.at.localeCompare(b.at)).map((item) => {
    const quantity = item.qty === undefined || item.qty === null ? '' : item.unit === 'min' ? `${Math.round(item.qty)} мин` : `${item.qty}${item.unit ? ` ${item.unit}` : ''}`;
    const price = typeof item.price === 'number' ? `${item.price} ${item.currency ?? ''}`.trim() : '';
    return [line(item.text, 200) || 'Без описания', quantity, price].filter(Boolean).join(' — ');
  }).join('\n');
  return { text: text || 'Договорённость', price: deal ? deal.price! : sum(lines.filter((item) => item.act), 'price'), cost: costs ? sum(lines, 'cost') : null };
}
