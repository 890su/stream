// The list menu «···» of a task list (owner, 2026-12-02, after Doit.im's «···»: Group by · Tag filter): the grouping to
// choose from (a check on the current one) and, when the list's tasks carry tags, the tags to filter by (all chosen
// ones must be on a task). `items` is pure (tested in node); `openListMenu` shows it under the button.
import { GROUPINGS } from './tasklist.js';
import { SORTS } from './grouping.js';
import { popMenu } from './popmenu.js';

// [{ icon, label, hint?, run }] — `current` the grouping id, `sort` the order id, `tags` the tags used in the list, `active` the chosen ones.
// `onEditFilter` — the list is the owner's own filter: «Изменить фильтр» opens its editor (filtereditor.js).
// `onOrder` — opens the menu of the orders (`orderItems`): one row «Порядок» instead of seven, so the menu fits a phone.
export function listMenuItems({ current = 'due', sort = 'manual', tags = [], active = new Set(), onGroup, onSort = null, onOrder = null, onTag, onClearTags, onEdit = null, onEditFilter = null, onWeek = null, onMorning = null, onReview = null, allNext = false, onAllNext = null }) {
  const items = [...(onEditFilter ? [{ icon: 'edit', label: 'Изменить фильтр', run: onEditFilter }] : []), ...(onEdit ? [{ icon: 'list', label: 'Изменить', hint: 'выбрать несколько', run: onEdit }] : [])]
    .concat(Object.entries(GROUPINGS).map(([id, label]) => ({ icon: id === current ? 'check' : '', label, hint: id === 'due' ? 'как у списка' : undefined, run: () => onGroup(id) })))
    .concat(onSort && onOrder ? [{ icon: 'sort', label: 'Порядок', hint: SORTS[sort] ?? SORTS.manual, run: onOrder }] : []);
  for (const tag of tags) items.push({ icon: active.has(tag) ? 'check' : 'tag', label: `Метка &${tag}`, run: () => onTag(tag) });
  if (active.size) items.push({ icon: 'cross', label: 'Снять фильтр по меткам', run: onClearTags });
  // «Следующие» shows one task of each project (owner 2026-12-31, Doit.im's «по одной»); this shows them all.
  if (onAllNext) items.push({ icon: allNext ? 'check' : '', label: 'Все задачи проектов', hint: allNext ? undefined : 'сейчас — по одной', run: onAllNext });
  if (onMorning) items.push({ icon: 'sunrise', label: 'План на день', run: onMorning }); // morningreview.js
  if (onReview) items.push({ icon: 'check', label: 'Обзор дня', run: onReview }); // dayreview.js
  if (onWeek) items.push({ icon: 'calendar', label: 'Обзор недели', run: onWeek }); // weekreview.js
  return items;
}

// The orders to choose from (a check on the current one).
export const orderItems = ({ sort = 'manual', onSort }) => Object.entries(SORTS).map(([id, label]) => ({ icon: id === sort ? 'check' : '', label, run: () => onSort(id) }));

export const openListMenu = (anchor, options) => popMenu(anchor, listMenuItems({ ...options, onOrder: options.onSort ? () => popMenu(anchor, orderItems(options)) : null }));
