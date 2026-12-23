// The meeting place of the journals (CONCEPT.md §2.16): a given task is stored once, with its keeper. The hub knows which task is given to
// whom (kept in memory, read from the journals at the start), shows it to them (view.ts), takes their changes into the keeper's
// journal (split.ts) and tells both sides. Every event of every journal comes by through LiveFeed.onPublish, whoever wrote it.
import { HttpError } from '../server/errors.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from '../server/live.ts';
import { worksConfig } from '../config.ts';
import { splitChange } from './split.ts';
import { userAuthor, userParty, viewFor } from './view.ts';
import { commentNotices, taskNotices, type Notice } from './notices.ts';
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
  zoneOf?: (user: string) => string;
}
interface Given { keeper: string; id: string; users: string[] }
const AUTHOR = /^contact:user:(.+)$/;
const COMMENT_OPS = new Set(['edit', 'delete', 'restore']);
const dataOf = (event: JournalEvent | undefined, key: string) => event?.payload.data?.[key] as Any | undefined;

export class ShareHub {
  #deps: HubDeps;
  #given = new Map<string, Given>(); // `${keeper}|${task}`
  #watched = new Set<string>();
  constructor(deps: HubDeps) { this.#deps = deps; }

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

  #published(keeper: string, space: Space, event: JournalEvent): void {
    const actor = event.author === 'me' ? keeper : AUTHOR.exec(event.author)?.[1] ?? null;
    const { nameOf } = this.#deps;
    if (event.kind === 'task_change') {
      const id = event.payload.ref!.id;
      const before = this.#given.get(`${keeper}|${id}`)?.users ?? [];
      if (!before.length && !dataOf(event, 'task')?.share_set) return;
      const task = this.#task(space, id);
      this.#signal([...before, ...this.#index(keeper, id, task)]);
      if (task) this.#tell(taskNotices({ before: this.#task(space, id, event.id), after: task, actor, keeper, nameOf, zoneOf: this.#deps.zoneOf }));
      return;
    }
    const comment = dataOf(event, 'comment') ?? (event.kind === 'correction' ? dataOf(space.store.getEvent(event.payload.ref!.id), 'comment') : undefined);
    const given = comment && this.#given.get(`${keeper}|${comment.task}`);
    if (!given) return;
    this.#signal(given.users);
    const task = event.kind === 'correction' ? null : this.#task(space, given.id);
    if (task && actor) this.#tell(commentNotices({ text: event.payload.text ?? '', media: Boolean(event.payload.media?.length), task, actor, keeper, nameOf }));
  }

  // Everything given to a user, whole: what is no longer there is gone from their device too.
  snapshot(user: string): { me: string; name: string; people: Acquaintance[]; tasks: Any[] } {
    const own = this.#deps.space(user);
    const names = new Map(this.#deps.acquaintances(user).map((item) => [item.id, item]));
    const tasks: Any[] = [];
    for (const given of this.#givenTo(user)) {
      const view = own && this.#owns(own, given.id) ? null : this.#view(given, user);
      if (!view) continue;
      tasks.push(view);
      if (!names.has(given.keeper)) names.set(given.keeper, { id: given.keeper, name: this.#deps.nameOf(given.keeper) });
    }
    return { me: user, name: (this.#deps.ownName ?? this.#deps.nameOf)(user), people: [...names.values()], tasks };
  }
  #view(given: Given, user: string): Any | null {
    const space = this.#deps.space(given.keeper);
    const task = space && this.#task(space, given.id);
    if (!space || !task) return null;
    const comments = space.store.triage.comments(given.id).map((event) => ({ event, corrections: space.store.triage.corrections(event.id) }));
    return viewFor({ task, user, keeper: given.keeper, comments, types: this.#types(space) });
  }
  // A task as this user has it: their own, or one given to them with their own fields — a day, reminders — over it. null — not theirs (any more).
  taskOf(user: string, id: string): Any | null {
    const own = this.#deps.space(user);
    if (!own) return null;
    if (this.#owns(own, id)) return this.#task(own, id);
    const given = this.#find(user, id);
    const view = given && this.#view(given, user);
    return view ? (foldTasks(own.store.triage.taskEvents(id), { given: [view] }) as Any[])[0] ?? null : null;
  }
  // The journal holding a file of a shared comment the user can see.
  media(user: string, id: string): JournalStore | null {
    const given = this.#givenTo(user).find((item) => this.#view(item, user)?.comments.some((comment: JournalEvent) => comment.payload.media?.some((media) => media.media_id === id)));
    return given ? this.#deps.space(given.keeper)!.store : null;
  }

  // Where a user's event goes. null — into their own journal as usual (after the check of a giving); else it is written here, and
  // `event` is what the device keeps: the personal part, or null.
  route(user: string, event: JournalEvent): { event: JournalEvent | null } | null {
    const own = this.#deps.space(user)!;
    if (event.kind === 'task_change') {
      const change = dataOf(event, 'task')!;
      const id = event.payload.ref!.id;
      if (change.op === 'create' || this.#owns(own, id)) { this.#checkGiving(user, own, id, change); return null; }
      const given = this.#find(user, id);
      if (given) return this.#change(user, own, given, event, change);
      const written = own.store.getEvent(event.id);
      if (written) return { event: written }; // a retry after the task was taken back
      if (this.#wasGiven(user, id)) throw new HttpError(410, 'Задача больше не у вас');
      if (change.share || change.share_set) throw new HttpError(404, 'Задача не найдена');
      return null; // an unknown task: as before, the fold passes it over
    }
    const comment = dataOf(event, 'comment');
    if (comment) {
      if (this.#owns(own, comment.task)) return null;
      const given = this.#find(user, comment.task);
      if (!given) throw new HttpError(410, 'Задача больше не у вас: комментарий не отправлен');
      return this.#comment(user, own, given, event);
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
  #correct(user: string, event: JournalEvent): { event: null } | null {
    for (const given of this.#givenTo(user)) {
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
