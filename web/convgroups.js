// «Беседы» in the left panel (owner, 2026-12-02): not the conversations but their groups — Все · Непрочитанные · Ждут
// решения · С задачами · Прочитанные · Архив — each with its count; a tap shows the group in the centre (convfilter.js).
import { CONV_FILTERS, filterCounts } from './convfilter.js';
import { icon } from './icons.js';
import { dueReminders } from './notes.js';

// `conversations` — all of them (conversations.js), narrowed by the tag filter like the centre; `views` — all messages,
// for the tile of fired reminders; `active` — the chosen group; `onPick(id)`.
export function convGroupNodes({ conversations, views = [], tags = [], active, onPick }) {
  const tagged = (view) => tags.every((tag) => view.tags.includes(tag));
  const counts = filterCounts(conversations.filter((item) => item.views.some(tagged)), { reminders: Boolean(dueReminders(views, { tags })) });
  const box = document.createElement('div');
  box.className = 'view-panel conv-groups';
  for (const { id, title, icon: iconName } of CONV_FILTERS) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `drawer-contact view-row conv-group${id === active ? ' on' : ''}`;
    row.dataset.convGroup = id;
    row.setAttribute('aria-pressed', String(id === active));
    const name = document.createElement('span');
    name.className = 'drawer-title';
    name.textContent = title;
    row.append(icon(iconName, 'row-icon'), name);
    if (counts[id]) {
      const count = document.createElement('span');
      count.className = 'drawer-count';
      count.textContent = String(counts[id]);
      row.append(count);
    }
    row.onclick = () => onPick(id);
    box.append(row);
  }
  return [box];
}
