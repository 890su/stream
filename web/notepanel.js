// Builds notebook facets from explicit note links and renders independent note filters in the left panel.
import { NOTE_FILTERS, filterNotes, linkItems, liveNotes } from './notes.js';
import { icon } from './icons.js';

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// Every count is a count of distinct loaded live notes, never the number of duplicate links.
export function noteFacetGroups(views, context, groups) {
  const notes = liveNotes(views);
  return groups.map((group) => {
    const uses = new Map();
    for (const view of notes) {
      const items = group.field === 'tags' ? [...new Set(view.tags)].map((tag) => ({ id: tag, title: tag }))
        : linkItems(view, context).filter((item) => item.kind === group.kind);
      for (const item of items) {
        if (!uses.has(item.id)) uses.set(item.id, { id: item.id, title: item.title, count: 0 });
        uses.get(item.id).count++;
      }
    }
    return { ...group, items: [...uses.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, 'ru')) };
  });
}

export function notePanelNodes({ views, context, groups, state, expanded, pageSize, onPick, onSearch }) {
  const search = element('input', 'view-search notes-search');
  search.type = 'search';
  search.placeholder = 'Найти заметку';
  search.setAttribute('aria-label', 'Найти заметку по тексту');
  search.value = state.query;
  search.oninput = () => onSearch(search.value);
  search.onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); onPick({ query: search.value }); } };
  const list = element('div', 'view-panel note-navigation');
  const row = (title, count, on, pick, iconName = null) => {
    const button = element('button', `drawer-contact view-row${on ? ' on' : ''}`);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(on));
    if (iconName) button.append(icon(iconName, 'row-icon'));
    button.append(element('span', 'drawer-title', title), element('span', 'drawer-count', String(count)));
    button.onclick = pick;
    return button;
  };
  for (const { id, title } of NOTE_FILTERS) {
    const count = filterNotes(views, { ...context, ...state, filter: id }).length;
    if (id === 'fired' && !count) continue;
    const plain = state.filter === 'all' && !state.tags.length && !state.facet && !state.query;
    const on = id === 'all' ? plain : state.filter === id;
    list.append(row(title, id === 'all' ? liveNotes(views).length : count, on,
      () => onPick(id === 'all' ? 'all' : { filter: id })));
  }
  if (state.tags.length || state.facet || state.query) {
    const clear = element('button', 'link-button note-clear', 'Сбросить фильтры');
    clear.type = 'button';
    clear.onclick = () => onPick('all');
    list.append(clear);
  }
  for (const group of noteFacetGroups(views, context, groups)) {
    const details = element('details', 'drawer-disclosure note-facet');
    const key = `notes:${group.field}`;
    details.open = expanded.get(key) ?? false;
    const summary = element('summary', 'drawer-summary');
    summary.append(icon(group.icon, 'row-icon'), element('span', 'drawer-title', group.title), element('span', 'drawer-count', String(group.items.length)));
    const content = element('div', 'note-facet-items');
    let shown = pageSize;
    const draw = () => {
      content.replaceChildren(...group.items.slice(0, shown).map((item) => {
        const tagged = group.field === 'tags';
        const on = tagged ? state.tags.includes(item.id) : state.facet?.field === group.field && state.facet.id === item.id;
        return row(item.title, item.count, on, () => onPick(tagged
          ? { tags: on ? state.tags.filter((tag) => tag !== item.id) : [...state.tags, item.id] }
          : { facet: on ? null : { field: group.field, id: item.id, title: item.title } }));
      }));
      if (!group.items.length) content.append(element('p', 'drawer-empty', 'Нет связанных заметок'));
      if (group.items.length > shown) {
        const more = element('button', 'link-button contacts-more', `Ещё ${group.items.length - shown}`);
        more.type = 'button';
        more.onclick = () => { shown += pageSize; draw(); };
        content.append(more);
      }
    };
    details.addEventListener('toggle', () => { expanded.set(key, details.open); if (details.open) draw(); });
    if (details.open) draw();
    details.append(summary, content);
    list.append(details);
  }
  return [search, list];
}
