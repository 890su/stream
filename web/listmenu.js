// The list menu «···» of a task list (owner, 2026-12-02, after Doit.im's «···»: Group by · Tag filter): the grouping to
// choose from (a check on the current one) and, when the list's tasks carry tags, the tags to filter by (all chosen
// ones must be on a task). `items` is pure (tested in node); `openListMenu` shows it under the button.
import { GROUPINGS } from './tasklist.js';
import { popMenu } from './popmenu.js';

// [{ icon, label, hint?, run }] — `current` the grouping id, `tags` the tags used in the list, `active` the chosen ones.
export function listMenuItems({ current = 'due', tags = [], active = new Set(), onGroup, onTag, onClearTags, onEdit = null }) {
  const items = (onEdit ? [{ icon: 'list', label: 'Изменить', hint: 'выбрать несколько', run: onEdit }] : []).concat(Object.entries(GROUPINGS).map(([id, label]) => ({ icon: id === current ? 'check' : '', label, hint: id === 'due' ? 'как у списка' : undefined, run: () => onGroup(id) })));
  for (const tag of tags) items.push({ icon: active.has(tag) ? 'check' : 'tag', label: `Метка &${tag}`, run: () => onTag(tag) });
  if (active.size) items.push({ icon: 'cross', label: 'Снять фильтр по меткам', run: onClearTags });
  return items;
}

export const openListMenu = (anchor, options) => popMenu(anchor, listMenuItems(options));
