// What the share hub knows of the projects with members (project app design docs/plans/2026-12-25-project-app-design.md, stage 2): each
// keeper's projects, tasks, counterparties and kinds folded once and kept until that journal changes; which task a person reaches as a
// member and with what rights (members.ts). The tasks stay in the keeper's journal; this only reads them.
import type { JournalStore } from '../store/store.ts';
import { kindsConfig } from '../config.ts';
import { accessOf, memberProjects, type Access } from './members.ts';
// @ts-expect-error The same buildless folds run on both sides.
import { foldTasks } from '../../web/taskfold.js';
// @ts-expect-error The same buildless folds run on both sides.
import { foldProjects } from '../../web/projects.js';
// @ts-expect-error The same buildless folds run on both sides.
import { foldCounterparties } from '../../web/contacts.js';
// @ts-expect-error The same buildless folds run on both sides.
import { foldKinds } from '../../web/kinds.js';

type Any = Record<string, any>;
interface Folded { projects?: Any[]; tasks?: Any[]; byId?: Map<string, Any>; counterparties?: Any[]; kinds?: Any[] }
export interface Reach { keeper: string; task: Any; access: Access }

export class MemberIndex {
  #space: (user: string) => { store: JournalStore } | null;
  #users: () => string[];
  #cache = new Map<string, Folded>();
  constructor(space: (user: string) => { store: JournalStore } | null, users: () => string[]) { this.#space = space; this.#users = users; }

  // That journal changed: what was folded of it is folded again when asked.
  forget(keeper: string): void { this.#cache.delete(keeper); }
  #of(keeper: string): Folded { let folded = this.#cache.get(keeper); if (!folded) { folded = {}; this.#cache.set(keeper, folded); } return folded; }

  projects(keeper: string): Any[] {
    const folded = this.#of(keeper);
    folded.projects ??= foldProjects(this.#space(keeper)?.store.triage.projectEvents() ?? []);
    return folded.projects!;
  }
  #byId(keeper: string): Map<string, Any> { const folded = this.#of(keeper); folded.byId ??= new Map(this.projects(keeper).map((project) => [project.id, project])); return folded.byId!; }
  // Only the journals that open a project to somebody fold their tasks.
  tasks(keeper: string): Any[] {
    const folded = this.#of(keeper);
    folded.tasks ??= this.membersOf(keeper).size ? foldTasks(this.#space(keeper)?.store.triage.taskEvents() ?? []) : [];
    return folded.tasks!;
  }
  kinds(keeper: string): Any[] {
    const folded = this.#of(keeper);
    folded.kinds ??= foldKinds(this.#space(keeper)?.store.triage.kindEvents() ?? [], kindsConfig.kinds);
    return folded.kinds!;
  }
  // Everybody who is a member of some project of this keeper.
  membersOf(keeper: string): Set<string> { return new Set(this.projects(keeper).flatMap((project) => (project.members ?? []).map((member: Any) => member.user as string))); }
  #keepers(user: string): string[] { return this.#users().filter((keeper) => keeper !== user && this.membersOf(keeper).has(user)); }

  // A task of someone else's project the person reaches as a member; null — not theirs.
  reach(user: string, id: string): Reach | null {
    for (const keeper of this.#keepers(user)) {
      const task = this.tasks(keeper).find((item) => item.id === id);
      const access = task && accessOf(task, this.#byId(keeper), user);
      if (access) return { keeper, task, access };
    }
    return null;
  }
  // A task of someone else's project with members, whether the person reaches it now or not (a removed member gets 410).
  known(user: string, id: string): boolean { return this.#users().some((keeper) => keeper !== user && this.tasks(keeper).some((item) => item.id === id)); }
  // Every task the person reaches as a member.
  visible(user: string): Reach[] {
    const out: Reach[] = [];
    for (const keeper of this.#keepers(user)) {
      const byId = this.#byId(keeper);
      for (const task of this.tasks(keeper)) { const access = accessOf(task, byId, user); if (access) out.push({ keeper, task, access }); }
    }
    return out;
  }
  // The projects open to the person, with their keeper.
  projectsFor(user: string): { keeper: string; project: Any; member: Any; since: string }[] {
    return this.#keepers(user).flatMap((keeper) => memberProjects(this.projects(keeper), user).map((item) => ({ keeper, ...item })));
  }
  // Whether a project of a keeper is open to the person (a new task goes into it).
  projectOf(user: string, projectId: string): { keeper: string; project: Any; member: Any } | null {
    return this.projectsFor(user).find((item) => item.project.id === projectId) ?? null;
  }
  // The users of the project a task stands in, with the ones of the projects above that open their insides.
  usersOf(keeper: string, projectId: string | null | undefined): string[] {
    const byId = this.#byId(keeper);
    const users = new Set<string>();
    const seen = new Set<string>();
    let id = projectId ?? null;
    let first = true;
    while (id && byId.has(id) && !seen.has(id)) {
      seen.add(id);
      for (const member of byId.get(id)!.members ?? []) if (first || member.nested) users.add(member.user);
      first = false;
      id = byId.get(id)!.parent ?? null;
    }
    return [...users];
  }
  // The client of a task as the executor (or a member with «Видит клиентов») sees it: the name and the address of the counterparty.
  client(keeper: string, task: Any): Any | null {
    if (!task.counterparty) return null;
    const folded = this.#of(keeper);
    folded.counterparties ??= foldCounterparties(this.#space(keeper)?.store.triage.contactEvents() ?? []);
    const found = folded.counterparties!.find((item) => item.id === task.counterparty);
    if (!found) return null;
    return { ...(found.title ? { name: found.title } : {}), ...(found.address ? { address: found.address } : {}) };
  }
}
