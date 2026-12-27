// Members of a project (project app design docs/plans/2026-12-25-project-app-design.md, stage 2): which task of the keeper's projects a
// person of the tasks app sees, and with what rights. «Все задачи» — every task of the project; «Только свои» — the ones they do or made;
// a subproject only with «И вложенные» (the rule itself — web/projectaccess.js). Pure.
// @ts-expect-error One rule for the server and the app.
import { memberOver, sightOf } from '../../web/projectaccess.js';

type Any = Record<string, any>;
export interface Member { user: string; sees: 'all' | 'own'; money: boolean; clients?: boolean; nested?: boolean; queue?: boolean }
export interface Access { project: string; since: string; sees: 'all' | 'own'; money: boolean; clients: boolean; executor: boolean; member: Member }

export function accessOf(task: Any, byId: Map<string, Any>, user: string): Access | null {
  const sight = sightOf(task, byId, user) as { holder: Any; member: Member; executor: boolean } | null;
  if (!sight) return null;
  const { holder, member, executor } = sight;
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
