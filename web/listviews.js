// How each list of tasks is shown (task views design §2, 2026-12-14): every box, project, goal and context keeps its
// own view, grouping and order, the same on every device of the person — `view_change` events in their journal, the
// last one winning field by field. A value the list does not have reads as its default. Pure: the feed model folds
// the events, feed.js reads a list's view, taskview.js draws it.

// The views of a list, the first one by default; a project is a list or a board (stage 3). Agenda (stage 4) joins later.
export const LIST_VIEWS = {
  'box:today': ['list', 'calendar'],
  'box:tomorrow': ['list', 'calendar'],
  'box:scheduled': ['calendar', 'agenda', 'list'], // the calendar first (owner, 2026-12-15), the feed (stage 4)
  'box:next': ['matrix', 'list'],
  'box:someday': ['years', 'goals', 'list'],
};
export const VIEW_TITLES = { list: 'Список', calendar: 'Календарь', matrix: 'Матрица', agenda: 'Лента', years: 'По годам', goals: 'По целям', board: 'Канбан' };
export const COLUMNS = ['sections', 'status', 'stage', 'people', 'priority', 'due'];
export const LANES = ['none', 'people', 'party', 'priority'];
export const FIELDS = ['tags', 'due', 'state', 'items', 'comments', 'party', 'doer'];

// `projectApp` — the app of shared projects (projectapp.js): a project is a list, a board or a calendar of its tasks; Stream has the
// calendar as a section of its own (owner, 2026-12-24).
export const viewsOfList = (id, { projectApp = false } = {}) => LIST_VIEWS[id] ?? (String(id).startsWith('project:') ? (projectApp ? ['list', 'board', 'calendar'] : ['list', 'board']) : ['list']);

// The list a view of viewstate.js is: box:<box>, project:<id>, goal:<id>, context:<id>, when:<list>; null — an own
// filter (it keeps its grouping in itself) or a narrowed list (a person, a counterparty, tags), whose choice lasts
// this session only.
export function listIdOf(view) {
  if (!view || view.filter) return null;
  if (view.box) return `box:${view.box}`;
  const where = Object.entries(view.where ?? {}).filter(([, value]) => value);
  const whose = view.whose ?? 'all';
  if (view.when === 'all' && whose === 'all' && where.length === 1 && ['project', 'goal', 'context'].includes(where[0][0])) return `${where[0][0]}:${where[0][1]}`;
  if (!where.length && whose === 'all' && /^[\w-]{1,40}$/.test(view.when ?? '')) return `when:${view.when}`;
  return null;
}

// The views as the journal says: Map id → { view?, group?, order?, columns?, lanes?, fields?, done_days?, seen? } (seen — notices.js).
// What a person of the tasks app switched off (design 2026-12-25-tasks-app-manager): the view `when:app` of their journal.
export const APP_VIEW = 'when:app';
export const featuresOff = (views) => views.get(APP_VIEW)?.features_off ?? [];

export function foldViews(events) {
  const views = new Map();
  const changes = events.filter((event) => event.kind === 'view_change' && event.payload?.ref?.type === 'view' && event.payload.data?.view)
    .sort((a, b) => String(a.ts).localeCompare(String(b.ts)) || String(a.received_at ?? '').localeCompare(String(b.received_at ?? '')));
  for (const event of changes) {
    const id = event.payload.ref.id;
    const next = { ...views.get(id) };
    for (const key of ['view', 'group', 'order', 'columns', 'lanes', 'fields', 'done_days', 'limits', 'stale_days', 'seen', 'features_off']) if (Object.hasOwn(event.payload.data.view, key)) next[key] = event.payload.data.view[key];
    views.set(id, next);
  }
  return views;
}

// One list's view with its defaults. `groups`, `orders` — the known ids (tasklist.js GROUPINGS, grouping.js SORTS);
// group and order null — the list's own (by due, the manual order).
// `projectApp` — its project has no sections of its own: the board goes by status unless chosen otherwise.
// `calendar: false` — a person of the tasks app switched «Календарь» off: a box is not shown as one (a project's calendar is the project's).
export function listView(views, id, { groups = null, orders = null, projectApp = false, calendar = true } = {}) {
  const stored = (id && views?.get(id)) || {};
  const allowed = viewsOfList(id, { projectApp }).filter((view) => calendar || view !== 'calendar' || String(id).startsWith('project:'));
  const known = (value, list) => (typeof value === 'string' && (!list || list.includes(value)) ? value : null);
  return {
    id,
    views: allowed,
    view: allowed.includes(stored.view) ? stored.view : allowed[0],
    group: known(stored.group, groups),
    order: known(stored.order, orders),
    columns: COLUMNS.includes(stored.columns) ? stored.columns : projectApp && String(id).startsWith('project:') ? 'status' : COLUMNS[0],
    // The board's lanes, the card's marks and how far «Готово» goes (board design 2026-12-15, stage 2).
    lanes: LANES.includes(stored.lanes) ? stored.lanes : 'none',
    fields: Array.isArray(stored.fields) ? FIELDS.filter((field) => stored.fields.includes(field)) : [...FIELDS],
    doneDays: [7, 30].includes(stored.done_days) ? stored.done_days : 30,
    // Column limits and when a card fades (stage 3).
    limits: stored.limits && typeof stored.limits === 'object' ? stored.limits : {},
    staleDays: [0, 7, 14, 30].includes(stored.stale_days) ? stored.stale_days : 14,
  };
}
