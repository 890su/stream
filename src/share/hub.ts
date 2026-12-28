// The meeting place of the journals (CONCEPT.md §2.16): a given task is stored once, with its keeper. The hub knows which task is given to
// whom (kept in memory, read from the journals at the start), shows it to them (view.ts), takes their changes into the keeper's
// journal (split.ts) and tells both sides. Every event of every journal comes by through LiveFeed.onPublish, whoever wrote it.
import { HttpError } from '../server/errors.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import { worksConfig } from '../config.ts';
import { splitChange, splitProjectChange } from './split.ts';
import { userAuthor, userParty, viewFor } from './view.ts';
import { ClientChats } from './clientindex.ts';
import { config as actionConfig } from '../taskactions/contracts.ts';
import type { PeopleReply } from '../ownersettings.ts';
import { commentNotices, taskNotices, projectNotices, memberTaskNotices, memberCommentNotices, type Notice } from './notices.ts';
import { MemberIndex, type Reach } from './memberindex.ts';
// @ts-expect-error The same buildless folds run on both sides.
import { foldProjects } from '../../web/projects.js';
// @ts-expect-error One table for both sides.
import { PERSON_STATUSES } from '../../web/sharefields.js';
// @ts-expect-error The same buildless fold runs on both sides.
import { foldTasks, sharedWith } from '../../web/taskfold.js';
// @ts-expect-error The same buildless fold runs on both sides.
import { foldWorkTypes } from '../../web/works.js';

type Any = Record<string, any>;
interface Space { store: JournalStore; live: LiveFeed }
export interface Acquaintance { id: string; name: string; contact?: string | null }
export interface HubDeps {
  space: (user: string) => Space | null; // null — no such person
  users: () => string[]; // everyone with a journal
  nameOf: (user: string) => string;
  ownName?: (user: string) => string; // '' — not given yet: the owner is asked at the first giving
  acquaintances: (user: string) => Acquaintance[]; // whom the user may give a task to
  tell?: (notice: Notice) => void;
  ringsChats?: (user: string) => boolean; // a person's comment rings this user as a chat (the owner's «Чат», src/push/chatnotices.ts), not here
  peopleReply?: () => PeopleReply; // through which channels people answer a task's client (src/ownersettings.ts)
  zoneOf?: (user: string) => string;
}
interface Given { keeper: string; id: string; users: string[] }
export interface ActionTarget { keeper: string; space: Space; task: Any; scope: 'keeper' | 'given' | 'project' | 'queue'; access?: Any; project: Any | null }
const AUTHOR = /^contact:user:(.+)$/;
const COMMENT_OPS = new Set(['edit', 'delete', 'restore']);
const dataOf = (event: JournalEvent | undefined, key: string) => event?.payload.data?.[key] as Any | undefined;

export class ShareHub {
  #deps: HubDeps;
  #given = new Map<string, Given>(); // `${keeper}|${task}`
  #watched = new Set<string>();
  #members: MemberIndex; // the projects with members (project app stage 2)
  #clients: ClientChats; // the client's correspondence of a task (tasks app manager, stage 2)
  constructor(deps: HubDeps) { this.#deps = deps; this.#members = new MemberIndex((user) => deps.space(user), deps.users); this.#clients = new ClientChats((user) => deps.space(user), deps.peopleReply); }

  // Reads every journal once and watches it from now on.
  start(): void { for (const user of this.#deps.users()) this.watch(user); }
  watch(user: string): void {
    const space = this.#watched.has(user) ? null : this.#deps.space(user);
    if (!space) return;
    this.#watched.add(user);
    for (const id of space.store.triage.sharedTaskIds()) this.#index(user, id, this.#task(space, id));
    space.live.onPublish((event) => {
      try { this.#published(user, space, event); } catch (error) { console.error('Share hub', error instanceof Error ? error.message : error); }
    });
  }

  // Someone came in, left or took another name: everyone's list of people is asked for again.
  peopleChanged(): void { this.#signal(this.#deps.users()); }

  #task(space: Space, id: string, without?: string): Any | null {
    return (foldTasks(space.store.triage.taskEvents(id).filter((event) => event.id !== without)) as Any[])[0] ?? null;
  }
  #types(space: Space): Any[] { return foldWorkTypes(space.store.triage.dictionaryEvents(), worksConfig.types); }
  #index(keeper: string, id: string, task: Any | null): string[] {
    const users = task && !task.trashed ? (sharedWith(task) as Any[]).map((item) => item.user as string) : [];
    if (users.length) this.#given.set(`${keeper}|${id}`, { keeper, id, users }); else this.#given.delete(`${keeper}|${id}`);
    return users;
  }
  // One's own task wins over a given one with the same id: nobody can lay a task over mine.
  #owns(space: Space, id: string): boolean { return space.store.triage.taskEvents(id).some((event) => dataOf(event, 'task')?.op === 'create'); }
  #givenTo(user: string): Given[] { return [...this.#given.values()].filter((given) => given.users.includes(user)); }
  #find(user: string, id: string): Given | undefined { return this.#givenTo(user).find((given) => given.id === id); }
  #signal(users: string[]): void { for (const user of new Set(users)) this.#deps.space(user)?.live.signal('shared'); }
  #tell(notices: Notice[]): void { for (const notice of notices) this.#deps.tell?.(notice); }
  // A comment in a journal whose keeper gets people's comments as chats (the owner, project app stage 3) is not told to the keeper twice.
  #notChats(notices: Notice[], keeper: string): Notice[] { return notices.filter((notice) => notice.to !== keeper || !this.#deps.ringsChats?.(keeper)); }

  #published(keeper: string, space: Space, event: JournalEvent): void {
    const actor = event.author === 'me' ? keeper : AUTHOR.exec(event.author)?.[1] ?? null;
    const { nameOf } = this.#deps;
    // A client's new message: told to the executors of their open tasks; their conversation kept up.
    const client = this.#clients.published(keeper, event, (task) => ((task.roles?.executors ?? []) as string[]).filter((party) => party.startsWith('user:')).map((party) => party.slice(5)));
    if (client.signal.length) this.#signal(client.signal);
    this.#tell(client.notices);
    if (['task_change', 'project_change', 'counterparty_change', 'task_kind_change', 'work_type_change', 'correction'].includes(event.kind) || dataOf(event, 'comment')) this.#members.forget(keeper);
    if (event.kind === 'project_change') {
      // Members came or left: they are told, and everyone concerned asks for their projects again.
      const all = space.store.triage.projectEvents();
      const before = foldProjects(all.filter((item) => item.id !== event.id)) as Any[];
      const after = this.#members.projects(keeper);
      const users = new Set([...before, ...after].flatMap((project) => ((project.members ?? []) as Any[]).map((member) => member.user as string)));
      if (users.size) { this.#signal([...users]); this.#tell(projectNotices({ before, after, keeper, nameOf })); }
      return;
    }
    if (event.kind === 'task_change') {
      const id = event.payload.ref!.id;
      const next = this.#task(space, id), prior = this.#task(space, id, event.id);
      if (next?.remote && (next.remote.status !== prior?.remote?.status || next.remote.running_since !== prior?.remote?.running_since)) {
        const parties: string[] = [...new Set([...(prior?.roles?.executors ?? []), ...(next.roles?.executors ?? [])])];
        for (const party of parties) {
          const to = party === 'me' ? keeper : party.startsWith('user:') ? party.slice(5) : null;
          if (to) this.#tell([{ to, title: 'Текущая работа', body: ({ accepted: 'В работе', paused: 'На паузе', done: 'Работа завершена', cancelled: 'Заявка отменена' } as Record<string, string>)[next.remote.status] ?? 'Состояние работы изменилось',
            task: id, tag: `executor-${id}`, urgent: true }]);
        }
      }
      if (this.#members.membersOf(keeper).size) this.#memberTask(keeper, space, id, event, actor);
      const before = this.#given.get(`${keeper}|${id}`)?.users ?? [];
      if (!before.length && !dataOf(event, 'task')?.share_set) return;
      const task = this.#task(space, id);
      this.#signal([...before, ...this.#index(keeper, id, task)]);
      if (task) this.#tell(taskNotices({ before: this.#task(space, id, event.id), after: task, actor, keeper, nameOf, zoneOf: this.#deps.zoneOf }));
      return;
    }
    const comment = dataOf(event, 'comment') ?? (event.kind === 'correction' ? dataOf(space.store.getEvent(event.payload.ref!.id), 'comment') : undefined);
    const given = comment && this.#given.get(`${keeper}|${comment.task}`);
    if (!given) { if (comment) this.#memberComment(keeper, space, comment.task, event, actor); return; }
    this.#signal(given.users);
    const task = event.kind === 'correction' ? null : this.#task(space, given.id);
    if (task && actor) this.#tell(this.#notChats(commentNotices({ text: event.payload.text ?? '', media: Boolean(event.payload.media?.length), task, actor, keeper, nameOf }), keeper));
  }

  // A task of a project with members changed: its people ask again; one it is newly given to is told.
  #memberTask(keeper: string, space: Space, id: string, event: JournalEvent, actor: string | null): void {
    const task = this.#task(space, id);
    const was = this.#task(space, id, event.id);
    const users = task ? this.#members.usersOf(keeper, task.project) : [];
    const concerned = [...new Set([...users, ...(was ? this.#members.usersOf(keeper, was.project) : [])])];
    if (!concerned.length) return;
    this.#signal(concerned);
    if (task) this.#tell(memberTaskNotices({ before: was, after: task, actor, keeper, nameOf: this.#deps.nameOf, users }));
  }
  #memberComment(keeper: string, space: Space, taskId: string, event: JournalEvent, actor: string | null): void {
    const task = this.#task(space, taskId);
    const users = task ? this.#members.usersOf(keeper, task.project) : [];
    if (!users.length) return;
    this.#signal(users);
    if (task && actor && event.kind !== 'correction') this.#tell(this.#notChats(memberCommentNotices({ text: event.payload.text ?? '', media: Boolean(event.payload.media?.length), task, actor, keeper, nameOf: this.#deps.nameOf, users }), keeper));
  }

  // Everything given to a user, whole: what is no longer there is gone from their device too.
  snapshot(user: string): { me: string; name: string; people: Acquaintance[]; tasks: Any[]; projects: Any[]; kinds: Any[] } {
    const own = this.#deps.space(user);
    const names = new Map(this.#deps.acquaintances(user).map((item) => [item.id, item]));
    const tasks: Any[] = [];
    for (const given of this.#givenTo(user)) {
      const view = own && this.#owns(own, given.id) ? null : this.#view(given, user);
      if (!view) continue;
      tasks.push(view);
      if (!names.has(given.keeper)) names.set(given.keeper, { id: given.keeper, name: this.#deps.nameOf(given.keeper) });
    }
    // As a member of projects (project app stage 2): their tasks, the projects themselves, the people in them and the kinds of their tasks.
    const seen = new Set(tasks.map((task) => task.id));
    for (const reach of this.#members.visible(user)) {
      if (seen.has(reach.task.id) || (own && this.#owns(own, reach.task.id))) continue;
      const view = this.#memberView(reach, user);
      if (view) { tasks.push(view); seen.add(view.id); }
    }
    const open = this.#members.projectsFor(user);
    const ids = new Set(open.map((item) => item.project.id));
    const kinds = new Map<string, Any>();
    const projects = open.map(({ keeper, project, member }) => {
      const people = ((project.members ?? []) as Any[]).map((item) => item.user as string);
      for (const id of [keeper, ...people]) if (id !== user && !names.has(id)) names.set(id, { id, name: this.#deps.nameOf(id) });
      for (const kind of this.#members.kinds(keeper)) if (kind.id === project.task_kind || tasks.some((task) => task.kind_id === kind.id)) kinds.set(kind.id, kind);
      return { id: project.id, title: project.title, parent: ids.has(project.parent) ? project.parent : null, status: project.status, keeper, lead: this.#deps.nameOf(keeper),
        people: people.length + 1, sees: member.sees, money: Boolean(member.money), clients: Boolean(member.clients), can_add: true,
        sections: project.sections ?? [], task_kind: project.task_kind ?? null, executor_mode: Boolean(project.handler), order_queue: Boolean(project.handler && (member.queue || member.sees === 'all')) };
    });
    return { me: user, name: (this.#deps.ownName ?? this.#deps.nameOf)(user), people: [...names.values()], tasks, projects, kinds: [...kinds.values()] };
  }
  #memberView(reach: Reach, user: string): Any | null {
    const space = this.#deps.space(reach.keeper);
    if (!space) return null;
    const comments = space.store.triage.comments(reach.task.id).map((event) => ({ event, corrections: space.store.triage.corrections(event.id) }));
    const client = reach.access.executor || reach.access.clients ? this.#members.client(reach.keeper, reach.task) : null;
    return this.#withClient(viewFor({ task: reach.task, user, keeper: reach.keeper, comments, types: this.#types(space), access: { ...reach.access, client } }), reach.keeper, reach.task, user);
  }
  #view(given: Given, user: string): Any | null {
    const space = this.#deps.space(given.keeper);
    const task = space && this.#task(space, given.id);
    if (!space || !task) return null;
    const comments = space.store.triage.comments(given.id).map((event) => ({ event, corrections: space.store.triage.corrections(event.id) }));
    return this.#withClient(viewFor({ task, user, keeper: given.keeper, comments, types: this.#types(space) }), given.keeper, task, user);
  }
  // The client's correspondence in the window of the task, for its executor (clientindex.ts).
  #withClient(view: Any | null, keeper: string, task: Any, user: string): Any | null {
    const client = view && this.#clients.view(keeper, task, user);
    return client ? { ...view, client } : view;
  }
  // A task as this user has it: their own, or one given to them with their own fields — a day, reminders — over it. null — not theirs (any more).
  taskOf(user: string, id: string): Any | null {
    const own = this.#deps.space(user);
    if (!own) return null;
    if (this.#owns(own, id)) return this.#task(own, id);
    const given = this.#find(user, id);
    const reach = given ? null : this.#members.reach(user, id);
    const view = given ? this.#view(given, user) : reach ? this.#memberView(reach, user) : null;
    return view ? (foldTasks(own.store.triage.taskEvents(id), { given: [view] }) as Any[])[0] ?? null : null;
  }
  workspace(user: string): Any {
    const own = this.#deps.space(user);
    if (!own) throw new HttpError(403, 'Доступ закрыт');
    const shared = this.snapshot(user);
    const tasks: Any[] = foldTasks(own.store.triage.taskEvents());
    const projects = this.#members.projects(user).filter((project) => project.status !== 'archived');
    return { me: user, name: shared.name, projects: [...projects, ...shared.projects],
      tasks: [...tasks.filter((task) => !task.trashed && !task.filed).map((task) => ({ ...task,
        attachments: own.store.triage.comments(task.id).flatMap((event) => event.payload.media ?? []) })),
        ...shared.tasks.map((task) => ({ ...task, attachments: (task.comments ?? []).flatMap((event: JournalEvent) => event.payload.media ?? []) }))],
      incoming: [...projects, ...shared.projects].flatMap((project) => (this.orderQueue(user, project.id) ?? []).map((task) => ({ ...task, project: project.id }))) };
  }
  writeExecution(user: string, id: string, change: Any, eventId: string): void {
    const target = this.actionTarget(user, id);
    if (!target) throw new HttpError(404, 'Задача недоступна');
    if (target.space.store.getEvent(eventId)) return;
    this.#append(target.space, { id: eventId, schema_version: 1, source: 'app',
      author: user === target.keeper ? 'me' : userAuthor(user), ts: new Date(Math.max(Date.now(), Date.parse(target.task.updatedAt) + 1)).toISOString(),
      kind: 'task_change', payload: { ref: { type: 'task', id }, data: { task: { op: 'update', ...change } } } });
  }
  capture(user: string, event: JournalEvent): void {
    const own = this.#deps.space(user);
    if (!own) throw new HttpError(403, 'Доступ закрыт');
    const project = (event.payload.data?.task as Any)?.project;
    if (project && !this.#members.projects(user).some((item) => item.id === project && item.status === 'active') &&
        !this.#members.projectsFor(user).some((item) => item.project.id === project && item.project.status === 'active')) throw new HttpError(403, 'Проект недоступен');
    const place = this.#members.projectsFor(user).find((item) => item.project.id === project);
    const destination = place ? this.#deps.space(place.keeper)! : own;
    if (destination.store.triage.taskEvents(event.payload.ref!.id).length && !destination.store.getEvent(event.id)) throw new HttpError(409, 'Такой идентификатор заявки уже занят');
    if (!this.route(user, event)) this.#append(own, event);
  }
  activeOrders(user: string): Any[] {
    const own = this.#deps.space(user);
    const tasks: Any[] = own ? foldTasks(own.store.triage.taskEvents()) : [];
    const others = this.snapshot(user).tasks;
    return [...tasks, ...others].filter((task) => task.remote && !task.trashed && !task.filed &&
      ['accepted', 'paused'].includes(task.remote.status) &&
      task.roles?.executors?.some((party: string) => party === 'me' || party === `user:${user}`))
      .map(({ id, title, project, remote }) => ({ id, title, project, remote: {
        number: remote.number, status: remote.status, field: remote.field, elapsed_ms: remote.elapsed_ms, running_since: remote.running_since,
      } }));
  }
  orderQueue(user: string, projectId: string): Any[] | null {
    const own = this.#members.projects(user).find((project) => project.id === projectId);
    const shared = this.#members.projectsFor(user).find(({ project, member }) => project.id === projectId && (member.queue || member.sees === 'all'));
    const project = own ?? shared?.project;
    if (!project?.handler || project.status !== 'active') return null;
    const tasks: Any[] = own ? foldTasks(this.#deps.space(user)!.store.triage.taskEvents()) : this.#members.tasks(shared!.keeper);
    return tasks
      .filter((task) => task.project === projectId && !task.trashed && !task.filed && task.remote?.status === 'open' && task.remote.connector === project.handler.connector)
      .map(({ id, title, remote }) => ({ id, title, remote: { number: remote.number, status: remote.status, field: Boolean(remote.field) } }));
  }
  // Internal action authorization: resolves the actual keeper, never returns raw tasks through HTTP.
  actionTarget(user: string, id: string): ActionTarget | null {
    const own = this.#deps.space(user);
    if (!own) return null;
    const target = (keeper: string, task: Any, scope: ActionTarget['scope'], access?: Any): ActionTarget => ({
      keeper, task, scope, access, space: this.#deps.space(keeper)!, project: this.#members.projects(keeper).find((p) => p.id === task.project) ?? null,
    });
    if (this.#owns(own, id)) return target(user, this.#task(own, id)!, 'keeper');
    const given = this.#find(user, id);
    if (given) { const task = this.#task(this.#deps.space(given.keeper)!, id); if (task && !task.trashed) return target(given.keeper, task, 'given'); }
    const reach = this.#members.reach(user, id);
    if (reach) return target(reach.keeper, reach.task, 'project', reach.access);
    for (const place of this.#members.projectsFor(user)) {
      if (!place.member.queue || place.project.status !== 'active') continue;
      const task = this.#members.tasks(place.keeper).find((t) => t.id === id && t.project === place.project.id && !t.trashed && t.remote?.status === 'open');
      if (task) return target(place.keeper, task, 'queue');
    }
    return null;
  }
  // Local commands reuse the same sharing rules and event path as an ordinary permitted edit.
  applyAction(user: string, id: string, change: Any, eventId: string): void {
    const own = this.#deps.space(user);
    if (!own) throw new HttpError(403, 'Доступ закрыт');
    const target = this.actionTarget(user, id);
    if (!target) throw new HttpError(404, 'Задача недоступна');
    if (target.space.store.getEvent(eventId)) return;
    const event: JournalEvent = { id: eventId, schema_version: 1, source: 'app', author: 'me', ts: new Date(Math.max(Date.now(), Date.parse(target.task.updatedAt ?? target.task.updated_at) + 1)).toISOString(), kind: 'task_change', payload: { ref: { type: 'task', id }, data: { task: { op: 'update', ...change } } } };
    if (!this.route(user, event)) this.#append(own, event);
  }
  // The journal holding a file of a shared comment the user can see.
  media(user: string, id: string): JournalStore | null {
    const given = this.#givenTo(user).find((item) => this.#view(item, user)?.comments.some((comment: JournalEvent) => comment.payload.media?.some((media) => media.media_id === id)));
    if (given) return this.#deps.space(given.keeper)!.store;
    const reach = this.#members.visible(user).find((item) => this.#memberView(item, user)?.comments.some((comment: JournalEvent) => comment.payload.media?.some((media) => media.media_id === id)));
    return reach ? this.#deps.space(reach.keeper)!.store : null;
  }

  // Where a user's event goes. null — into their own journal as usual (after the check of a giving); else it is written here, and
  // `event` is what the device keeps: the personal part, or null.
  route(user: string, event: JournalEvent): { event: JournalEvent | null } | null {
    const own = this.#deps.space(user)!;
    if (event.kind === 'task_change') {
      const change = dataOf(event, 'task')!;
      const id = event.payload.ref!.id;
      const managed = this.actionTarget(user, id)?.task.remote;
      if (managed && actionConfig.managed_fields.some((key) => Object.hasOwn(change, key))) throw new HttpError(409, 'Для заявки обработчика используйте действие задачи');
      if (change.op === 'create' && change.project && !this.#owns(own, id)) {
        const place = this.#members.projectOf(user, change.project); // a new task in a project the person is a member of
        if (place) return this.#createInProject(user, place, event, change);
      }
      if (change.op === 'create' || this.#owns(own, id)) { this.#checkGiving(user, own, id, change); return null; }
      const given = this.#find(user, id);
      if (given) return this.#change(user, own, given, event, change);
      const reach = this.#members.reach(user, id);
      if (reach) return this.#memberChange(user, own, reach, event, change);
      const written = own.store.getEvent(event.id);
      if (written) return { event: written }; // a retry after the task was taken back
      if (this.#wasGiven(user, id) || this.#members.known(user, id)) throw new HttpError(410, 'Задача больше не у вас');
      if (change.share || change.share_set) throw new HttpError(404, 'Задача не найдена');
      return null; // an unknown task: as before, the fold passes it over
    }
    const comment = dataOf(event, 'comment');
    if (comment) {
      if (this.#owns(own, comment.task)) return null;
      const given = this.#find(user, comment.task);
      const reach = given ? null : this.#members.reach(user, comment.task);
      if (!given && !reach) throw new HttpError(410, 'Задача больше не у вас: комментарий не отправлен');
      const place = given ?? { keeper: reach!.keeper, id: comment.task, users: [] };
      if (comment.client) return this.#clientReply(user, place, event);
      return this.#comment(user, own, place, event);
    }
    if (event.kind === 'correction' && COMMENT_OPS.has(String(event.payload.data?.op)) && !own.store.getEvent(event.payload.ref!.id)) return this.#correct(user, event);
    return null;
  }
  #wasGiven(user: string, id: string): boolean {
    return this.#deps.users().some((keeper) => {
      const space = keeper === user ? null : this.#deps.space(keeper);
      return Boolean(space && this.#task(space, id)?.share?.people.some((item: Any) => item.user === user));
    });
  }
  // The keeper gives a task only to whom they know and speaks only for themselves.
  #checkGiving(user: string, own: Space, id: string, change: Any): void {
    if (!change.share_set) return;
    const known = new Set(this.#deps.acquaintances(user).map((item) => item.id));
    const had = new Set(((this.#task(own, id)?.share?.people ?? []) as Any[]).map((item) => item.user));
    for (const { user: to, state } of change.share_set as Any[]) {
      const ok = state === 'offered' ? known.has(to) : state === 'revoked' && had.has(to);
      if (to === user || !ok) throw new HttpError(403, 'Поручить можно только тому, кто есть в приложении');
    }
  }

  #append(space: Space, event: JournalEvent): JournalEvent {
    const result = space.store.appendEvent(event);
    if (result.created) space.live.publish(result.event);
    if (result.related) space.live.publish(result.related);
    for (const item of result.kids ?? []) space.live.publish(item);
    return result.event;
  }
  #change(user: string, own: Space, given: Given, event: JournalEvent, change: Any): { event: JournalEvent | null } {
    const keeper = this.#deps.space(given.keeper)!;
    const kept = own.store.getEvent(event.id) ?? null;
    if (keeper.store.getEvent(event.id)) return { event: kept }; // a retry: the answer was lost, the change was not
    const task = this.#task(keeper, given.id)!;
    const { shared, personal } = splitChange({ change, task, user, types: this.#types(keeper), own: this.#types(own) });
    if (shared) this.#firstTakes(user, task, shared);
    const { received_at: _at, ...base } = event;
    const part = (author: string, task: Any): JournalEvent => ({ ...base, author, reply_to: null, topic_hint: null, payload: { ref: event.payload.ref!, data: { task: { op: 'update', ...task } } } });
    // The personal part first: if the second write fails, the retry finds no shared part and writes it.
    const saved = personal ? kept ?? this.#append(own, part('me', personal)) : null;
    if (shared) this.#append(keeper, part(userAuthor(user), shared));
    return { event: saved };
  }
  // A member's change of a task of the project (project app stage 2): by the project's table of fields (split.ts).
  #memberChange(user: string, own: Space, reach: Reach, event: JournalEvent, change: Any): { event: JournalEvent | null } {
    const keeper = this.#deps.space(reach.keeper)!;
    const kept = own.store.getEvent(event.id) ?? null;
    if (keeper.store.getEvent(event.id)) return { event: kept };
    const members = this.#members.usersOf(reach.keeper, reach.task.project);
    const { shared, personal } = splitProjectChange({ change, task: reach.task, user, keeper: reach.keeper, access: reach.access, members, types: this.#types(keeper), own: this.#types(own) });
    const { received_at: _at, ...base } = event;
    const part = (author: string, task: Any): JournalEvent => ({ ...base, author, reply_to: null, topic_hint: null, payload: { ref: event.payload.ref!, data: { task: { op: 'update', ...task } } } });
    const saved = personal ? kept ?? this.#append(own, part('me', personal)) : null;
    if (shared) this.#append(keeper, part(userAuthor(user), shared));
    return { event: saved };
  }
  // A new task a member adds to the project: it is the keeper's task from the start, made by the member; «Только свои» — they do it themselves.
  #createInProject(user: string, place: { keeper: string; member: Any }, event: JournalEvent, change: Any): { event: null } {
    const keeper = this.#deps.space(place.keeper)!;
    if (keeper.store.getEvent(event.id)) return { event: null };
    const mine = userParty(user);
    const members = this.#members.usersOf(place.keeper, change.project).map(userParty);
    const asked = ((change.roles?.executors as string[] | undefined) ?? ['me']).map((party) => (party === 'me' ? mine : party === userParty(place.keeper) ? 'me' : party));
    if (place.member.sees !== 'all' && !(asked.length === 1 && asked[0] === mine)) throw new HttpError(403, 'Поручить другому может участник со всеми задачами');
    if (asked.some((party) => party !== 'me' && !members.includes(party))) throw new HttpError(403, 'Исполнителем может быть только участник проекта');
    const task: Any = { op: 'create', title: change.title, status: PERSON_STATUSES.includes(change.status) ? change.status : 'todo', project: change.project, roles: { author: mine, responsible: 'me', executors: asked } };
    for (const key of ['note', 'due', 'section', 'kind_id', 'stage', 'start']) if (change[key] !== undefined) task[key] = change[key];
    const { received_at: _at, ...base } = event;
    this.#append(keeper, { ...base, author: userAuthor(user), reply_to: null, topic_hint: null, payload: { ref: event.payload.ref!, data: { task } } });
    return { event: null };
  }
  // «Кто первый» (tasks app design, stage 3): the first who accepts takes the task, in this same write — the journal is one process, so a
  // second acceptance finds the first and gets 409; the others lose it with «взял <name>».
  #firstTakes(user: string, task: Any, shared: Any): void {
    if (task.share?.mode !== 'first' || !(shared.share_set as Any[] | undefined)?.some((item) => item.user === user && item.state === 'accepted')) return;
    const people = task.share.people as Any[];
    const taken = people.find((item) => item.user !== user && item.state === 'accepted');
    if (taken) throw new HttpError(409, `Уже взял ${this.#deps.nameOf(taken.user)}`);
    const reason = `взял ${this.#deps.nameOf(user)}`.slice(0, 500);
    shared.share_set = [...shared.share_set, ...people.filter((item) => item.user !== user && item.state === 'offered').map((item) => ({ user: item.user, state: 'revoked', reason }))];
    shared.roles = { ...shared.roles, executors: [userParty(user)] };
  }
  #comment(user: string, own: Space, given: Given, event: JournalEvent): { event: null } {
    const keeper = this.#deps.space(given.keeper)!;
    if (keeper.store.getEvent(event.id)) return { event: null };
    for (const reference of event.payload.media ?? []) {
      const file = own.store.readMedia(reference.media_id);
      if (!file) throw new HttpError(422, 'Сначала загрузите все медиа');
      keeper.store.putMedia(reference.media_id, file.media.mime, file.bytes);
    }
    const { received_at: _at, ...base } = event;
    const { text, media, data } = event.payload;
    this.#append(keeper, { ...base, source: 'app', author: userAuthor(user), reply_to: null, topic_hint: null,
      payload: { ...(text !== undefined ? { text } : {}), ...(media ? { media } : {}),
        data: { ...(data?.rich_text ? { rich_text: data.rich_text } : {}), comment: { task: given.id, shared: true, name: this.#deps.nameOf(user).slice(0, 80) } } } });
    return { event: null };
  }
  // An answer to the task's client: the owner's reply through the channel, in the person's name (clientindex.ts checks who, where, whether).
  #clientReply(user: string, given: Given, event: JournalEvent): { event: null } {
    const keeper = this.#deps.space(given.keeper)!;
    if (keeper.store.getEvent(event.id)) return { event: null };
    const task = this.#task(keeper, given.id);
    if (!task) throw new HttpError(410, 'Задача больше не у вас');
    this.#append(keeper, this.#clients.reply(given.keeper, task, user, event, this.#deps.nameOf(user)));
    return { event: null };
  }
  #correct(user: string, event: JournalEvent): { event: null } | null {
    const places: Given[] = [...this.#givenTo(user), ...this.#members.visible(user).map((reach) => ({ keeper: reach.keeper, id: reach.task.id, users: [] }))];
    for (const given of places) {
      const keeper = this.#deps.space(given.keeper)!;
      const comment = keeper.store.getEvent(event.payload.ref!.id);
      if (dataOf(comment, 'comment')?.task !== given.id) continue;
      if (comment!.author !== userAuthor(user)) throw new HttpError(403, 'Изменить можно только свой комментарий');
      const { received_at: _at, ...base } = event;
      if (!keeper.store.getEvent(event.id)) this.#append(keeper, { ...base, author: userAuthor(user) });
      return { event: null };
    }
    return null;
  }

  // A person deletes their data: what they held goes back to its keepers, what they kept is gone for the others.
  forget(user: string): void {
    for (const given of [...this.#given.values()]) {
      if (given.keeper === user) { this.#given.delete(`${user}|${given.id}`); this.#signal(given.users); continue; }
      if (!given.users.includes(user)) continue;
      this.#append(this.#deps.space(given.keeper)!, { id: crypto.randomUUID(), schema_version: 1, source: 'system', author: 'system', ts: new Date().toISOString(), kind: 'task_change',
        payload: { ref: { type: 'task', id: given.id }, data: { task: { op: 'update', share_set: [{ user, state: 'declined', reason: 'больше не пользуется приложением' }], roles: { executors: ['me'], controller: null }, status: 'inbox' } } } });
    }
    this.#watched.delete(user);
  }
}
