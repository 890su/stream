// Authorizes and serializes common task commands, persists receipts and recovers pending external operations.
import { HttpError } from '../server/errors.ts';
import { check } from '../contracts/validate.ts';
import type { ShareHub, ActionTarget } from '../share/hub.ts';
import type { JournalStore } from '../store/store.ts';
import { nameId } from '../ids.ts';
import { worksConfig } from '../config.ts';
// @ts-expect-error The same deterministic report parser runs in the browser and on the server.
import { readRows, linesOfWork } from '../../web/wordrows.js';
import { actionsSchema, config, parameterSchema, resultSchema, validateCommand, type Command, type Definition, type Params, type Receipt, type Rule } from './contracts.ts';

export interface CommandActor { user: string; id: number | null; name: string }
export interface Provider {
  command(task: string, command: Command, actor: CommandActor): Promise<number>;
  refresh(): Promise<void>;
  send?(input: { task: string; title: string; text: string; urgent: boolean; field: boolean; actor?: CommandActor }): Promise<unknown>;
}
interface Deps {
  hub: ShareHub; owner: string; active(user: string): boolean; name(user: string): string;
  identity(user: string, connector: string): number | null;
  journals(): JournalStore[];
}
const localVersion = (target: ActionTarget) => `task:${nameId(target.space.store.triage.taskEvents(target.task.id).map((e) => e.id).sort().join('|'))}`;
const version = (target: ActionTarget) => target.task.remote ? `order:${target.task.remote.version ?? 0}${target.task.execution ? ':' + target.task.execution.id : ''}` : localVersion(target);

export class TaskActions {
  #deps: Deps;
  #providers = new Map<string, Provider>();
  #queues = new Map<string, Promise<unknown>>();
  #timer: NodeJS.Timeout | null = null;
  #recovering = false;
  constructor(deps: Deps) { this.#deps = deps; }
  register(connector: string, provider: Provider): void { this.#providers.set(connector, provider); }
  #target(user: string, task: string): ActionTarget {
    if (!this.#deps.active(user)) throw new HttpError(403, 'Доступ закрыт');
    const target = this.#deps.hub.actionTarget(user, task);
    if (!target || target.task.trashed || target.task.filed) throw new HttpError(404, 'Задача недоступна');
    return target;
  }
  #actor(user: string, target: ActionTarget): CommandActor {
    return { user, name: this.#deps.name(user).slice(0, 80), id: target.task.remote ? this.#deps.identity(user, target.task.remote.connector) : null };
  }
  #state(target: ActionTarget, user: string): string {
    return target.task.remote?.status ?? (target.scope === 'given' && target.task.share?.people.find((p: any) => p.user === user)?.state === 'offered' ? 'offered' : target.task.status);
  }
  #allowed(target: ActionTarget, user: string, actor: CommandActor, rule: Rule): boolean {
    if (target.project && target.project.status !== 'active') return false;
    const remote = target.task.remote;
    if (!rule.states.includes(this.#state(target, user)) || (rule.remote_only && remote?.field)) return false;
    if (remote) {
      if (remote.version === undefined || !actor.id || !this.#providers.has(remote.connector)) return false;
      if (target.project?.handler?.connector !== remote.connector) return false;
      return rule.role === 'take' ? target.scope === 'keeper' || target.scope === 'queue' || (target.scope === 'project' && (target.access?.sees === 'all' || target.access?.member?.queue || target.task.createdBy === `contact:user:${user}`)) || target.scope === 'given'
        : remote.executor_id === actor.id;
    }
    if (rule.worked !== undefined) {
      const worked = target.space.store.triage.taskEvents(target.task.id).some((event) => (event.payload.data?.task as Params | undefined)?.status === 'doing');
      if (worked !== rule.worked) return false;
    }
    if (rule.role === 'keeper') return target.scope === 'keeper';
    if (target.scope === 'keeper') return true;
    if (rule.role === 'take') return target.scope === 'given';
    return target.scope === 'given' || (target.scope === 'project' && (target.access?.executor || target.access?.sees === 'all'));
  }
  describe(user: string, task: string) {
    const target = this.#target(user, task), actor = this.#actor(user, target), remote = target.task.remote;
    const actions = Object.entries(config.actions).filter(([, definition]) => {
      const rule = remote ? definition.orders : definition.local;
      return rule && this.#allowed(target, user, actor, rule);
    }).map(([id, definition]) => ({ id, title: definition.title, params: parameterSchema(definition) }));
    const unavailable = remote && (remote.version === undefined ? 'Обновите обработчик заявок: он ещё не поддерживает команды' : !actor.id ? 'Владелец должен связать аккаунт исполнителя с Telegram ID' : !this.#providers.has(remote.connector) ? 'Обработчик заявок не подключён' : null);
    const result = { task, version: version(target), state: this.#state(target, user), actions, ...(unavailable ? { unavailable } : {}) };
    check(result, actionsSchema, 'actions'); return result;
  }
  execute(user: string, task: string, input: unknown): Promise<Receipt> {
    const command = validateCommand(input), target = this.#target(user, task);
    const key = `${target.keeper}|${task}`;
    const work = (this.#queues.get(key) ?? Promise.resolve()).then(() => this.#execute(user, task, command));
    const tail = work.then(() => {}, () => {});
    this.#queues.set(key, tail);
    void tail.then(() => { if (this.#queues.get(key) === tail) this.#queues.delete(key); });
    return work;
  }
  async #execute(user: string, task: string, command: Command): Promise<Receipt> {
    let target = this.#target(user, task);
    const actor = this.#actor(user, target), store = target.space.store.taskCommands;
    const previous = store.get(user, command.id);
    const record = previous ? store.begin(user, task, command, actor.id, actor.name) : null;
    if (record) actor.name = record.actor_name;
    if (record?.result) return record.result;
    if (record?.failure) throw new HttpError(record.failure.status, record.failure.error);
    const definition = config.actions[command.action]!;
    if (!record && definition.execution === 'scheduled' && (!Number.isFinite(Date.parse(String(command.params.until))) || Date.parse(String(command.params.until)) <= Date.now())) throw new HttpError(400, 'Выберите время в будущем');
    const remote = target.task.remote;
    const rule = remote ? definition.orders : definition.local;
    const eventId = nameId(`task-command|${user}|${command.id}`);
    const alreadyLocal = !remote && target.space.store.getEvent(eventId);
    if (!record && command.expected_version !== version(target)) throw new HttpError(409, 'Задача изменилась — обновите её');
    if (!record || !remote || definition.entry || definition.execution) {
      if (!alreadyLocal && (!rule || !this.#allowed(target, user, actor, rule))) throw new HttpError(403, 'Действие недоступно для этой задачи');
    }
    store.begin(user, task, command, actor.id, actor.name);
    try {
      let confirmed: number | null = null;
      if (definition.entry) {
        const at = new Date().toISOString(), id = nameId(`entry|${command.id}`);
        const change = command.params.kind === 'step' || command.params.kind === 'done_step'
          ? { items_add: [{ id, text: command.params.text, ...(command.params.kind === 'done_step' ? { done: true } : {}) }] }
          : { works_set: linesOfWork(readRows(command.params.text), { id, at, said: command.params.text, types: worksConfig.types,
              newId: (index: number) => nameId(`entry|${command.id}|${index}`) }).map((line: Params) => ({ ...line, by: user === target.keeper ? 'me' : `user:${user}` })) };
        this.#deps.hub.writeExecution(user, task, change, eventId);
      } else if (remote) {
        if (!actor.id) throw new HttpError(409, 'Нет подтверждённой связи с Telegram');
        const provider = this.#providers.get(remote.connector);
        if (!provider) throw new HttpError(503, 'Обработчик заявок не подключён');
        // A pending operation may already have committed at the bot; replay its original version and key.
        if (definition.execution) {
          if (!['accepted', 'paused'].includes(remote.status) || remote.executor_id !== actor.id) throw new HttpError(409, 'Заявка уже изменилась');
          if (remote.status === 'accepted') confirmed = await provider.command(task, { ...command, action: 'pause', params: {} }, actor);
        } else confirmed = await provider.command(task, command, actor);
      } else if (!alreadyLocal) {
        if (command.expected_version !== version(target)) throw new HttpError(409, 'Задача изменилась — обновите её');
        const change = this.#local(target, user, command, definition);
        if (definition.execution) this.#deps.hub.writeExecution(user, task, { ...change, execution: { id: command.id, mode: definition.execution, at: new Date().toISOString(), ...command.params } }, eventId);
        else this.#deps.hub.applyAction(user, task, change, eventId);
      }
      if (definition.execution && remote) {
        const fresh = this.#deps.hub.actionTarget(user, task);
        if (remote && (fresh?.task.remote?.status !== 'paused' || fresh.task.remote.executor_id !== actor.id)) throw new HttpError(409, 'Работа изменилась после паузы. Обновите заявку.');
        this.#deps.hub.writeExecution(user, task, { execution: { id: command.id, mode: definition.execution, at: new Date().toISOString(), ...command.params } }, eventId);
      } else if (['resume', 'start', 'finish', 'cancel', 'release', 'warranty'].includes(command.action) && target.task.execution) {
        this.#deps.hub.writeExecution(user, task, { execution: null }, nameId(`clear|${command.id}`));
      }
      target = this.#deps.hub.actionTarget(user, task) ?? target;
      const receipt: Receipt = { id: command.id, task, status: 'done', version: confirmed !== null && !target.task.execution ? `order:${confirmed}` : version(target) };
      check(receipt, resultSchema, 'receipt');
      store.finish(user, command.id, receipt); return receipt;
    } catch (error) {
      if (error instanceof HttpError && error.status < 500) store.fail(user, command.id, error.status, error.message);
      throw error;
    }
  }
  #local(target: ActionTarget, user: string, command: Command, definition: Definition): Params {
    const change: Params = { ...definition.local!.change };
    if (definition.local!.claim) {
      if (target.scope === 'given') change.share_set = [{ user, state: 'accepted' }];
      else change.roles = { executors: ['me'] };
    }
    if (definition.local!.report) change.report = { ...(target.task.report ?? {}), note: command.params[definition.local!.report], missing: [], ...(command.params.billable_min !== undefined ? { billable_min: command.params.billable_min } : {}) };
    return change;
  }
  async capture(user: string, input: { id: string; project: string; title: string; text: string; field: boolean; urgent: boolean }) {
    if (!this.#deps.active(user)) throw new HttpError(403, 'Доступ закрыт');
    const eventId = nameId(`capture|${user}|${input.id}`);
    const existing = this.#deps.hub.actionTarget(user, input.id);
    const original = existing?.space.store.getEvent(eventId)?.payload.data?.task as Params | undefined;
    if (existing && (!original || original.title !== input.title || original.note !== input.text || original.project !== input.project)) throw new HttpError(409, 'Ключ заявки уже использован');
    if (!existing) this.#deps.hub.capture(user, { id: eventId, schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(),
      kind: 'task_change', payload: { ref: { type: 'task', id: input.id }, data: { task: { op: 'create', title: input.title, note: input.text,
        status: 'todo', project: input.project, roles: { author: 'me', executors: ['me'] } } } } });
    const target = this.#target(user, input.id);
    if (target.project?.handler && !target.task.remote) {
      const provider = this.#providers.get(target.project.handler.connector);
      if (!provider?.send) throw new HttpError(503, 'Публикация заявок пока недоступна');
      await provider.send({ task: input.id, title: input.title, text: input.text, field: input.field, urgent: input.urgent,
        actor: { user, name: this.#deps.name(user), id: this.#deps.identity(user, target.project.handler.connector) } });
    }
    return { id: input.id };
  }
  async recover(): Promise<void> {
    if (this.#recovering) return;
    this.#recovering = true;
    try {
      for (const journal of this.#deps.journals()) for (const record of journal.taskCommands.pending()) {
        try { await this.execute(record.actor, record.task, record.request); }
        catch (error) { if (error instanceof HttpError && error.status < 500) journal.taskCommands.fail(record.actor, record.id, error.status, error.message); }
      }
    } finally { this.#recovering = false; }
  }
  start(): void { if (!this.#timer) { this.#timer = setInterval(() => { void this.recover(); }, config.recover_ms); this.#timer.unref(); void this.recover(); } }
  stop(): void { if (this.#timer) clearInterval(this.#timer); this.#timer = null; }
}
