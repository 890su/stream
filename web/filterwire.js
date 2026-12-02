// The owner's own filters in the app (CONCEPT.md §2.12, stage 4): the editor with its live count, saving and archiving as
// `filter_change` events, a change of grouping or order of an open filter, a view of the device made a filter («Перенести»),
// and «Сохранить как фильтр» for the view on the screen. The data lives in the journal (userfilters.js), so every device
// sees the same filters.
import { makeFilterChange } from './shared.js';
import { applyView } from './viewstate.js';
import { contextList } from './contexts.js';
import { goalList } from './goals.js';
import { openFilterEditor } from './filtereditor.js';
import { filterOfSavedView, uuidFrom, filterView, filterList } from './userfilters.js';

// deps: { feed, queue(entry) → Promise, notify, store (viewstore.js), open(view) — shows a filter's list }.
export function setupFilters({ feed, queue, notify, store, open = () => {} }) {
  const fail = (error) => notify(error.message);
  const env = () => ({ projects: feed.projects(), contexts: contextList(feed.contexts()), goals: goalList(feed.goals()),
    counterparties: feed.counterparties(), people: feed.people(), tags: feed.knownTags() });
  const countOf = (data) => {
    const now = new Date();
    const filter = { id: 'draft', ...data };
    return applyView(feed.tasks(), { filter: 'draft' }, { now, filters: [filter], projects: feed.projects(), people: feed.people(), contexts: feed.contexts(), goals: feed.goals() }).length;
  };
  const write = (id, change) => queue(makeFilterChange(id, change)).catch(fail);

  return {
    // The editor of a filter; null — a new one, shown in the list when saved.
    edit(filter = null) {
      const id = filter?.id ?? crypto.randomUUID();
      openFilterEditor(filter, {
        env, count: countOf,
        save: (change) => write(id, change).then(() => { if (!filter) open(filterView({ id })); }),
        archive: filter ? () => write(id, { op: 'update', status: 'archived' }).then(() => { if (store.get().filter === id) store.reset(); notify(`Фильтр «${filter.title}» в архиве`); }) : null,
      });
    },
    // A change of an open filter's own grouping or order («···» of its list).
    patch: (id, change) => write(id, { op: 'update', ...change }),
    // The view on the screen kept under a name as a filter (it was «Мои виды» on the device).
    saveView(title, view) {
      const base = { when: view.when ?? 'all', whose: view.whose ?? 'all', box: view.box ?? null, where: Object.fromEntries(Object.entries(view.where ?? {}).filter(([, value]) => value)) };
      return write(crypto.randomUUID(), { op: 'create', title: String(title).trim().slice(0, 60) || 'Мой фильтр', status: 'active', base });
    },
    // The views kept on this device move into the journal once: the same view always gets the same id, so a second tap or a
    // second device writes the same filter, not another (rule 8).
    pending: () => store.saved().length,
    async migrate() {
      const saved = store.saved();
      const known = new Set(feed.filters().map((item) => item.id));
      for (const item of saved) {
        const { id, data } = filterOfSavedView(item);
        if (known.has(id)) continue;
        await queue(makeFilterChange(id, data, { id: uuidFrom(`event:${item.id}`) })).catch(fail);
      }
      store.clearSaved();
      notify(saved.length ? `Фильтров перенесено в журнал: ${saved.length}` : 'Переносить нечего');
    },
    list: () => filterList(feed.filters()),
  };
}
