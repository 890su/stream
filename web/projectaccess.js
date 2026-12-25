// Who of the tasks app sees a task of a project (project app design docs/plans/2026-12-25-project-app-design.md, stage 2): «Все задачи» —
// every task of the project; «Только свои» — the ones they do or made; a subproject only with «И вложенные». One rule for the server
// (src/share/members.ts) and Stream (whose comments in a task its people read, stage 3). Pure.

// The project of a task or an ancestor whose member has «nested»: the member's place, from the task's own project up.
export function memberOver(projectId, byId, user) {
  const seen = new Set();
  let id = projectId ?? null;
  let first = true;
  while (id && byId.has(id) && !seen.has(id)) {
    seen.add(id);
    const holder = byId.get(id);
    const member = (holder.members ?? []).find((item) => item.user === user);
    if (member && (first || member.nested)) return { holder, member };
    first = false;
    id = holder.parent ?? null;
  }
  return null;
}

// { holder, member, executor } when the person sees the task, else null.
export function sightOf(task, byId, user) {
  if (!task || task.trashed || !task.project) return null;
  const found = memberOver(task.project, byId, user);
  if (!found) return null;
  const executor = (task.roles?.executors ?? []).includes(`user:${user}`);
  if (found.member.sees === 'own' && !executor && task.createdBy !== `contact:user:${user}`) return null;
  return { ...found, executor };
}

// The people of the tasks app the task's project shows it to, from its own project up.
export function projectReaders(task, byId) {
  const users = new Set();
  const seen = new Set();
  for (let id = task?.project ?? null; id && byId.has(id) && !seen.has(id); id = byId.get(id).parent ?? null) {
    seen.add(id);
    for (const member of byId.get(id).members ?? []) if (sightOf(task, byId, member.user)) users.add(member.user);
  }
  return [...users];
}
