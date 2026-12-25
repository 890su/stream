// Members of a project (project app design docs/plans/2026-12-25-project-app-design.md, stage 2): which task of the keeper's projects a
// person of the tasks app sees, and with what rights. «Все задачи» — every task of the project; «Только свои» — the ones they do or made;
// a subproject only with «И вложенные». Pure.
import { userAuthor, userParty } from './view.ts';

type Any = Record<string, any>;
export interface Member { user: string; sees: 'all' | 'own'; money: boolean; clients?: boolean; nested?: boolean }
export interface Access { project: string; since: string; sees: 'all' | 'own'; money: boolean; clients: boolean; executor: boolean; member: Member }

// The project of a task or an ancestor whose member has «nested»: the member's place, from the task's own project up.
function memberOver(projectId: string | null | undefined, byId: Map<string, Any>, user: string): { holder: Any; member: Member } | null {
  const seen = new Set<string>();
  let id = projectId ?? null;
  let first = true;
  while (id && byId.has(id) && !seen.has(id)) {
    seen.add(id);
    const holder = byId.get(id)!;
    const member = ((holder.members ?? []) as Member[]).find((item) => item.user === user);
    if (member && (first || member.nested)) return { holder, member };
    first = false;
    id = holder.parent ?? null;
  }
  return null;
}

export function accessOf(task: Any, byId: Map<string, Any>, user: string): Access | null {
  if (!task || task.trashed || !task.project) return null;
  const found = memberOver(task.project, byId, user);
  if (!found) return null;
  const { holder, member } = found;
  const executor = ((task.roles?.executors ?? []) as string[]).includes(userParty(user));
  if (member.sees === 'own' && !executor && task.createdBy !== userAuthor(user)) return null;
  return { project: task.project, since: holder.memberSince?.[user] ?? holder.createdAt, sees: member.sees, money: Boolean(member.money), clients: Boolean(member.clients), executor, member };
}

// The projects open to a person: their own place and, with «nested», the ones inside it (archived ones too: their tasks are still there).
export function memberProjects(projects: Any[], user: string): { project: Any; member: Member; since: string }[] {
  const byId = new Map(projects.map((item) => [item.id, item]));
  const out: { project: Any; member: Member; since: string }[] = [];
  for (const project of projects) {
    const found = memberOver(project.id, byId, user);
    if (found) out.push({ project, member: found.member, since: found.holder.memberSince?.[user] ?? found.holder.createdAt });
  }
  return out;
}
