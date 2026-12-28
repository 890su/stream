// The link with an order bot (CONCEPT.md §2.15, owner 2026-12-14), one worker per connector of registry/orders.json: asks the bot for
// its orders and writes what changed into their tasks (sync.ts), takes new orders into the project handled by it, sends the
// works written here to the bot's table, and publishes a task as an order when the owner says so. It never changes an order's
// state: accepting, timing and closing stay in the bot. Works only while a project has this handler, the key is set and the
// connection is on; its state is a pulse on «Система».
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import { HttpError } from '../server/errors.ts';
import { stateChanged } from '../server/system.ts';
import { foldTasks, isOpen, type Task } from '../tasks/fold.ts';
import { foldProjects, type Project } from '../tasks/projects.ts';
import { nameId } from '../ids.ts';
import type { OrderConnector } from '../config.ts';
import { orderClient, type Order, type OrderClient, type OrderFetch } from './client.ts';
import { orderChange, orderTaskId, worksForTable, type SyncContext } from './sync.ts';
import { isClosed } from '../exchange/states.ts';
import { kindsConfig } from '../config.ts';
import type { Command } from '../taskactions/contracts.ts';
import type { CommandActor } from '../taskactions/service.ts';
// @ts-expect-error The same buildless module runs on both sides.
import { foldKinds, kindOf } from '../../web/kinds.js';

export interface OrdersDeps { store: JournalStore; live: LiveFeed; secret: () => string | undefined; isOn: () => boolean; me: () => { id: string; name: string }; fetch?: OrderFetch; partyFor?: (id: number) => string | null }
export interface SendInput { actor?: CommandActor; task: string; title: string; text: string; urgent: boolean; field: boolean }

export class OrdersWorker {
  #id: string; #config: OrderConnector; #deps: OrdersDeps;
  #timer: NodeJS.Timeout | null = null;
  #queue: Promise<unknown> = Promise.resolve(); // one thing at a time: a poll never meets a half-written send
  #seen = new Map<number, string>(); // order id → its last answer, so an unchanged one costs nothing
  #sent = new Map<number, string>(); // order id → the works the table has

  constructor(id: string, config: OrderConnector, deps: OrdersDeps) { this.#id = id; this.#config = config; this.#deps = deps; }

  start(): void {
    this.#timer = setInterval(() => { void this.poll(); }, this.#config.poll_s * 1000);
    this.#timer.unref();
    void this.poll();
  }
  stop(): void { if (this.#timer) clearInterval(this.#timer); this.#timer = null; }

  #turn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(work, work);
    this.#queue = next.catch(() => {});
    return next;
  }
  #client() {
    const secret = this.#deps.secret();
    return secret ? orderClient({ url: this.#config.url, secret, timeoutMs: this.#config.timeout_s * 1000, fetch: this.#deps.fetch ?? fetch }) : null;
  }
  #projects(): Project[] {
    return foldProjects(this.#deps.store.triage.projectEvents()).filter((project) => project.handler?.connector === this.#id && project.status === 'active')
      .sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  }
  #task(id: string): Task | null { return foldTasks(this.#deps.store.triage.taskEvents(id))[0] ?? null; }

  // Who a person of the bot is here: me, someone of the directory by their Telegram id, else the name as the bot tells it.
  #context(project: string): SyncContext {
    const { store, me } = this.#deps;
    const known = JSON.stringify(store.triage.contactEvents().map((event) => event.payload.data));
    const kinds = foldKinds(store.triage.kindEvents(), kindsConfig.kinds);
    const projects = foldProjects(store.triage.projectEvents());
    return { connector: this.#id, project, executor: this.#config.executor, states: this.#config.states, kind: (task) => kindOf(task ?? { project }, kinds, projects), party: ({ id, name }) => {
      if (id !== null && String(id) === me().id) return 'me';
      const party = id === null ? null : this.#deps.partyFor?.(id);
      if (party) return party;
      if (id !== null && known.includes(`"tg:${id}"`)) return `tg:${id}`;
      return `name:${name.replace(/\s+/g, ' ').trim().slice(0, 100) || (id === null ? this.#config.title : String(id))}`;
    } };
  }

  #write(taskId: string, task: Task | null, change: Record<string, unknown>): void {
    const { store, live } = this.#deps;
    const ts = new Date(Math.max(Date.now(), task ? Date.parse(task.updated_at) + 1 : 0)).toISOString();
    const key = task ? `order-update|${taskId}|${task.updated_at}|${JSON.stringify(task.remote ?? null)}|${JSON.stringify(change)}` : `order-create|${taskId}`;
    const result = store.appendEvent({ id: nameId(key), schema_version: 1, source: 'system', author: 'system', ts, kind: 'task_change', payload: { ref: { type: 'task', id: taskId }, data: { task: change } } });
    if (result.created) live.publish(result.event);
  }

  poll(): Promise<void> { return this.#turn(() => this.#poll()); }
  async #poll(): Promise<void> {
    const { store, live, isOn } = this.#deps;
    if (!isOn()) return;
    const projects = this.#projects();
    const pulse = (state: 'ok' | 'error', detail: string | null) => stateChanged(store, live, this.#id, state, store.status.pulse(this.#id, state, detail, null, new Date().toISOString()), detail);
    // No project uses the bot: nothing to ask; a link there was before is quiet on purpose, not silent.
    if (!projects.length) { if (store.status.get(this.#id)) pulse('ok', 'ни один проект не связан с ботом'); return; }
    const client = this.#client();
    if (!client) { pulse('error', 'нет ключа — введите его здесь'); return; }
    try {
      const orders = await client.list(this.#config.days);
      const failures: string[] = [];
      for (const order of [...orders].sort((a, b) => a.id - b.id)) {
        try { this.#apply(order, projects); await this.#works(order, projects, client); }
        catch (error) { this.#seen.delete(order.id); failures.push(`${order.number}: ${error instanceof Error ? error.message : error}`); } // one bad order does not stop the others
      }
      if (failures.length) { console.error(`Orders ${this.#id}: ${failures.join('; ')}`); pulse('error', failures[0]!.slice(0, 300)); } else pulse('ok', null);
    } catch (error) { pulse('error', (error instanceof Error ? error.message.replace(/^\d{3} /, '') : String(error)).slice(0, 300)); }
  }

  #apply(order: Order, projects: Project[]): void {
    const raw = JSON.stringify(order);
    if (this.#seen.get(order.id) === raw) return;
    const taskId = orderTaskId(this.#id, order);
    const task = this.#task(taskId);
    if (task?.remote?.version !== undefined && order.version !== undefined && order.version < task.remote.version) return;
    const home = projects.find((project) => project.handler!.take);
    const history = isClosed(this.#config.states, order.status) && (!home?.handler_since || !order.closed_at || Date.parse(order.closed_at) < Date.parse(home.handler_since));
    // A new order becomes a task in the project that takes them; what was closed before the link was made stays history.
    if (task ? !task.remote || task.remote.connector === this.#id : home && order.source !== 'stream' && !history) {
      const change = orderChange(order, task, this.#context(home?.id ?? ''));
      if (change) this.#write(taskId, task, change);
    }
    this.#seen.set(order.id, raw);
  }

  // The works of the task and of its parts (2026-12-24): a part done by someone is the same order; one that is an order itself has its own row.
  #family(task: Task, seen = new Set<string>()): Task['works'] {
    if (seen.has(task.id)) return [];
    seen.add(task.id);
    const parts = this.#deps.store.triage.partsOf(task.id).map((events) => foldTasks(events)[0]).filter((part): part is Task => Boolean(part) && part!.parent === task.id && !part!.remote);
    return [...(task.works ?? []), ...parts.flatMap((part) => this.#family(part, seen) ?? [])];
  }

  async #works(order: Order, projects: Project[], client: OrderClient): Promise<void> {
    if (order.status === 'deleted') return;
    const task = this.#task(orderTaskId(this.#id, order));
    const handler = task?.remote && projects.find((project) => project.id === task.project)?.handler;
    if (!task || !handler || !handler.works) return;
    const works = worksForTable({ ...task, works: this.#family(task) }, { currency: this.#config.currency, costs: handler.costs, connector: this.#id });
    if (!works && !this.#sent.has(order.id)) return;
    const body = works ?? { text: '', price: null, cost: null };
    const raw = JSON.stringify(body);
    if (this.#sent.get(order.id) === raw) return;
    await client.works(order.id, body);
    this.#sent.set(order.id, raw);
  }

  // «Отдать в работу»: the task published as an order. A retry after a lost answer returns the same order (the key is the task).
  send(input: SendInput): Promise<Order> {
    return this.#turn(async () => {
      if (!this.#deps.isOn()) throw new HttpError(409, 'Связь с ботом заявок выключена в «Настройках»');
      const client = this.#client();
      if (!client) throw new HttpError(409, 'Нет ключа бота заявок — введите его в «Настройках»');
      const task = this.#task(input.task);
      if (!task) throw new HttpError(404, 'Задача ещё не дошла до сервера — повторите через несколько секунд');
      if (task.remote) throw new HttpError(409, `Эта задача уже в работе: заявка ${task.remote.number}`);
      if (!isOpen(task)) throw new HttpError(409, 'Задача закрыта');
      if (!this.#projects().some((project) => project.id === task.project)) throw new HttpError(409, 'Проект задачи не связан с ботом заявок');
      const me = input.actor ? { id: String(input.actor.id ?? ''), name: input.actor.name } : this.#deps.me();
      const order = await client.create({ key: task.id, title: input.title, text: input.text, urgent: input.urgent, field: input.field,
        ...(me.name ? { author: { ...(/^\d+$/.test(me.id) ? { id: Number(me.id) } : {}), name: me.name } } : {}) });
      const fresh = this.#task(task.id)!;
      const change = orderChange(order, fresh, this.#context(task.project!));
      if (change) this.#write(task.id, fresh, change);
      this.#seen.set(order.id, JSON.stringify(order));
      return order;
    });
  }
  // The same worker serializes polling and commands, so an old snapshot cannot undo a confirmed command.
  command(taskId: string, command: Command, actor: CommandActor): Promise<number> {
    return this.#turn(async () => {
      if (!this.#deps.isOn()) throw new HttpError(503, 'Связь с ботом заявок выключена');
      const client = this.#client(), task = this.#task(taskId);
      if (!client) throw new HttpError(503, 'Не задан ключ обработчика заявок');
      if (!task?.remote || task.remote.connector !== this.#id || !this.#projects().some((p) => p.id === task.project)) throw new HttpError(409, 'Обработчик задачи изменился');
      if (!actor.id || !/^order:\d+(?::[0-9a-f-]{36})?$/.test(command.expected_version)) throw new HttpError(409, 'Нет связи с Telegram или версии заявки');
      try {
        const order = await client.command(task.remote.id, { id: command.id, operation: command.action, expected_version: Number(command.expected_version.split(':')[1]), actor: { id: actor.id, name: actor.name }, params: command.params });
        this.#seen.delete(order.id);
        this.#apply(order, this.#projects());
        return order.version!;
      } catch (error) {
        // A conflict must refresh the projection before the next request can use its version.
        if (error instanceof HttpError && error.status === 409) {
          try { for (const order of await client.list(this.#config.days)) this.#apply(order, this.#projects()); } catch { /* The original conflict remains visible. */ }
        }
        throw error;
      }
    });
  }
  refresh(): Promise<void> { this.#seen.clear(); return this.poll(); }
}
