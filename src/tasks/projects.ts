import type { JournalEvent } from '../contracts/validate.ts';

// Projects as the fold of `project_change` events (CONCEPT.md §2.11), server side for the triage; the client folds
// the same way (web/projects.js).

export interface ProjectSection { id: string; title: string; role?: 'next' | 'ideas'; color?: string }
export interface Project { id: string; title: string; parent: string | null; kind: string; status: string; sections: ProjectSection[]; sources: string[]; scope: string; goal: string | null; start: string | null; due: string | null; someday: boolean; context: string | null; task_kind?: string | null; handler?: ProjectHandler | null; handler_since?: string }
// Where the project's tasks go (CONCEPT.md §2.15): an order bot; take — its orders become tasks here, works — the work log goes to
// its table, costs — with what the works cost me.
export interface ProjectHandler { connector: string; take: boolean; works: boolean; costs: boolean }

export function foldProjects(events: JournalEvent[]): Project[] {
  const projects = new Map<string, Project>();
  const ordered = events.filter((event) => event.kind === 'project_change')
    .sort((a, b) => a.ts.localeCompare(b.ts) || (a.received_at ?? '').localeCompare(b.received_at ?? ''));
  for (const event of ordered) {
    const id = event.payload.ref!.id;
    const change = event.payload.data!.project as Record<string, any>;
    let project = projects.get(id);
    if (!project) {
      if (change.op !== 'create') continue;
      project = { id, title: change.title, parent: null, kind: 'stream', status: 'active', sections: [], sources: [], scope: '', goal: null, start: null, due: null, someday: false, context: null };
      projects.set(id, project);
    }
    if (change.handler !== undefined && change.handler?.connector !== project.handler?.connector) project.handler_since = event.ts; // orders closed before are history
    for (const key of ['handler', 'title', 'parent', 'kind', 'status', 'sections', 'sources', 'scope', 'goal', 'start', 'due', 'someday', 'context', 'task_kind'] as const) if (change[key] !== undefined) (project as any)[key] = change[key];
  }
  return [...projects.values()];
}

// The source key of a triage stream (`tg|by|<chat>`, `phone`, `me`) as projects name it: `tg:by`, `phone`, `me`.
export const sourceKeyOf = (stream: string): string => (stream.startsWith('tg|') ? `tg:${stream.split('|')[1]}` : stream);

// The default project of a stream: the first active project (by title) that takes its source.
export function defaultProject(projects: Project[], stream: string): Project | null {
  const key = sourceKeyOf(stream);
  return projects.filter((project) => project.status === 'active' && project.sources.includes(key))
    .sort((a, b) => a.title.localeCompare(b.title, 'ru'))[0] ?? null;
}
