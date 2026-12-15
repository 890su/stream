// «Вид» of a board (board design 2026-12-15, stage 2, after Linear and Planfix): one button over the board opens a
// panel right under it — columns by (sections, statuses, who does it, priority, due), lanes by (none, who does it,
// counterparty, priority), what a card shows, how far «Готово» goes. Each choice is a `view_change` of the list
// (listviews.js), the same on every device; the panel stays open over the redraw a choice brings.
import { COLUMN_BYS, LANE_BYS, CARD_FIELDS, DONE_DAYS_CHOICES } from './boardgroups.js';
import { icon } from './icons.js';
import { KEYS_HINT } from './boardkeys.js';

export const STALE_CHOICES = [[0, 'Нет'], [7, '7 дн.'], [14, '14 дн.'], [30, '30 дн.']];

let openFor = null; // the list whose panel is open, while the app is open

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chip(text, on, onClick, role = 'radio') {
  const node = element('button', `chip board-view-chip${on ? ' on' : ''}`, text);
  node.type = 'button';
  node.setAttribute('role', role);
  node.setAttribute('aria-checked', String(on));
  node.onclick = onClick;
  return node;
}

// The summary on the button: «Разделы проекта · дорожки: Исполнители».
export function viewSummary(shown) {
  const parts = [COLUMN_BYS[shown.columns] ?? COLUMN_BYS.sections];
  if (shown.lanes && shown.lanes !== 'none') parts.push(`дорожки: ${LANE_BYS[shown.lanes]}`);
  return parts.join(' · ');
}

// The card's fields after one is switched; all of them back is stored as all.
export function toggledFields(fields, field) {
  return fields.includes(field) ? fields.filter((item) => item !== field) : Object.keys(CARD_FIELDS).filter((item) => item === field || fields.includes(item));
}

// shown: listView (listviews.js); onChange(fields of view_change); hasSections — the project has sections (else
// «Разделы» starts them).
export function boardViewBar(shown, { onChange, redraw }) {
  const bar = element('div', 'board-view-bar');
  const open = openFor === shown.id;
  const toggle = element('button', `chip board-view-toggle${open ? ' on' : ''}`);
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', String(open));
  toggle.append(icon('sort'), element('span', 'board-view-label', 'Вид'), element('span', 'board-view-summary', viewSummary(shown)));
  toggle.onclick = () => { openFor = open ? null : shown.id; redraw?.(); };
  bar.append(toggle);
  if (!open) return bar;

  const panel = element('div', 'board-view-panel');
  const group = (title, nodes, role = 'radiogroup') => {
    const box = element('div', 'board-view-group');
    const list = element('div', 'board-view-chips');
    list.setAttribute('role', role);
    list.setAttribute('aria-label', title);
    list.append(...nodes);
    box.append(element('div', 'picker-section', title), list);
    return box;
  };
  panel.append(
    group('Колонки', Object.entries(COLUMN_BYS).map(([id, title]) => chip(title, shown.columns === id, () => onChange({ columns: id })))),
    group('Дорожки', Object.entries(LANE_BYS).map(([id, title]) => chip(title, shown.lanes === id, () => onChange({ lanes: id })))),
    group('На карточке', Object.entries(CARD_FIELDS).map(([id, title]) => chip(title, shown.fields.includes(id), () => onChange({ fields: toggledFields(shown.fields, id) }), 'checkbox')), 'group'),
    group('«Готово» за', DONE_DAYS_CHOICES.map((days) => chip(`${days} дн.`, shown.doneDays === days, () => onChange({ done_days: days })))),
    group('Бледнеет без движения', STALE_CHOICES.map(([days, title]) => chip(title, (shown.staleDays ?? 14) === days, () => onChange({ stale_days: days })))),
  );
  if (typeof matchMedia !== 'function' || matchMedia('(hover: hover)').matches) panel.append(element('p', 'details-meta board-view-keys', KEYS_HINT));
  const close = element('button', 'link-button board-view-close', 'Готово');
  close.type = 'button';
  close.onclick = () => { openFor = null; redraw?.(); };
  panel.append(close);
  bar.append(panel);
  return bar;
}
