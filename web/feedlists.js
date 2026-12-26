// What the owner chose for the task list in the centre (feed.js): each list's view, grouping and order (listviews.js:
// `view_change` in the journal; a list without an id of its own — a person, a counterparty, tags — keeps the choice for
// this session), the tags it is filtered by, the saved filter (registry/filters.json) and the sections unfolded. A part of
// feed.js: `render` redraws it.
import { GROUPINGS } from './tasklist.js';
import { SORTS } from './grouping.js';
import { has } from './features.js';
import { listView, listIdOf } from './listviews.js';
import { viewStore } from './viewstore.js';
import { isProjectApp } from './projectapp.js';

export function listChoices({ limits, onViewChange, quick, render }) {
  let listViewsAll = new Map(); // the journal's, set by each render
  const sessionViews = new Map();
  const shownList = () => {
    const id = listIdOf(viewStore.get());
    return listView(id ? listViewsAll : sessionViews, id ?? 'session', { groups: Object.keys(GROUPINGS), orders: Object.keys(SORTS), projectApp: isProjectApp(limits), calendar: has('calendar') });
  };
  const setListView = async (fields) => {
    const id = listIdOf(viewStore.get());
    if (id && onViewChange) await onViewChange(id, fields);
    else sessionViews.set('session', { ...sessionViews.get('session'), ...fields });
    return render({ top: true, quiet: true });
  };
  const setSort = (next) => setListView({ order: Object.hasOwn(SORTS, next) && next !== 'manual' ? next : null });
  const setGrouping = (next) => setListView({ group: Object.hasOwn(GROUPINGS, next) && next !== 'due' ? next : null });
  // The tags the list is filtered by («···» → «Метка»); a list change drops those it does not use (taskview.js).
  const taskTags = new Set();
  const toggleTaskTag = (tag) => { if (taskTags.has(tag)) taskTags.delete(tag); else taskTags.add(tag); return render({ top: true, quiet: true }); };
  const clearTaskTags = () => { taskTags.clear(); return render({ top: true, quiet: true }); };
  const taskFilters = limits.filters?.length ? limits.filters : [{ id: 'all', title: 'Все', all: [] }]; // saved filters (registry/filters.json)
  let taskFilterId = (() => { try { return localStorage.getItem('stream.taskFilter.v3'); } catch { return null; } })();
  const taskFilter = () => taskFilters.find((item) => item.id === taskFilterId) ?? taskFilters[0]; // the first one is the default
  function setTaskFilter(id) {
    quick?.reset?.();
    taskFilterId = id;
    try { localStorage.setItem('stream.taskFilter.v3', id); } catch { /* storage may be blocked */ }
    return render({ top: true });
  }
  const openSections = new Set(); // Задачи: folded sections («Дальше») the owner unfolded
  return { views: () => listViewsAll, setViews: (next) => { listViewsAll = next; }, shownList, setListView, setSort, setGrouping, taskTags, toggleTaskTag, clearTaskTags,
    taskFilters, taskFilter, setTaskFilter, openSections };
}
