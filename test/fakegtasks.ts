// A fake Google Tasks API in memory for the Google Tasks round: lists, the default one, tasks listed (deleted ones too),
// added, changed and deleted; `off` answers 403 as when the Tasks API is off in the Cloud project. No network. Made-up titles.
type Raw = Record<string, any>;
const reply = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function fakeTasks() {
  const lists: Raw[] = [{ id: 'L0', title: 'Мои задачи' }, { id: 'L1', title: 'Сайт' }];
  const tasks = new Map<string, Map<string, Raw>>([['L0', new Map()], ['L1', new Map()]]);
  const calls: string[] = [];
  const state = { off: false };
  let counter = 0;
  let clock = Date.parse('2026-12-31T10:00:00Z');
  const stamp = () => new Date(clock += 1000).toISOString();
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const text = String(url).replace('https://tasks.googleapis.com/tasks/v1', '');
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${text}`);
    if (state.off) return reply(403, { error: { errors: [{ reason: 'accessNotConfigured' }] } });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (text.startsWith('/users/@me/lists/@default')) return reply(200, lists[0]);
    if (text.startsWith('/users/@me/lists')) return reply(200, { items: lists });
    const [, listPart, rest = ''] = /^\/lists\/([^/]+)\/tasks\/?([^?]*)/.exec(text)!;
    const list = tasks.get(decodeURIComponent(listPart!))!;
    const id = decodeURIComponent(rest);
    if (method === 'GET') return reply(200, { items: [...list.values()] });
    if (method === 'POST') {
      const parent = new URL(`https://x${text}`).searchParams.get('parent');
      const raw = { id: `t${++counter}`, status: 'needsAction', updated: stamp(), ...body, ...(parent ? { parent } : {}) };
      list.set(raw.id, raw);
      return reply(200, raw);
    }
    const raw = list.get(id);
    if (!raw) return reply(404, {});
    if (method === 'DELETE') { raw.deleted = true; raw.updated = stamp(); return reply(204, null); }
    Object.assign(raw, body, { updated: stamp() });
    return reply(200, raw);
  };
  // What the owner does in Google itself.
  const google = {
    add: (list: string, raw: Raw) => { const task = { id: `g${++counter}`, status: 'needsAction', updated: stamp(), ...raw }; tasks.get(list)!.set(task.id, task); return task; },
    edit: (list: string, id: string, fields: Raw) => Object.assign(tasks.get(list)!.get(id)!, fields, { updated: stamp() }),
    remove: (list: string, id: string) => Object.assign(tasks.get(list)!.get(id)!, { deleted: true, updated: stamp() }),
  };
  return { fetch, calls, lists, tasks, google, state };
}
