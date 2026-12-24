// The filter over a board (board design 2026-12-15, stage 3, after Trello): mine, who does it, a tag, a due, a word.
// Cards that do not match are hidden; heads keep the real counts (a limit is about all the tasks). The filter lasts
// while the app is open, per project: it is a look for a moment, not the board's view.
import { keyOf } from './boardgroups.js';
import { partyName } from './parties.js';

const filters = new Map(); // project id → { mine, who, tag, due, text }
export const EMPTY_FILTER = { mine: false, who: null, tag: null, due: null, text: '' };
export const DUE_FILTERS = { overdue: 'Просрочено', today: 'Сегодня', week: 'До конца недели', none: 'Без срока' };

export const filterOf = (projectId) => ({ ...EMPTY_FILTER, ...filters.get(projectId) });
// The bar shows when the top bar's filter is pressed (projecthead.js) or something is chosen; how many things are chosen — its badge.
const shownFor = new Set();
export const filterShown = (projectId) => shownFor.has(projectId) || !isEmpty(filterOf(projectId));
export function toggleFilter(projectId) {
  if (filterShown(projectId)) { shownFor.delete(projectId); filters.delete(projectId); } else shownFor.add(projectId);
}
export const filterCount = (filter) => [filter.mine, filter.who, filter.tag, filter.due, String(filter.text ?? '').trim()].filter(Boolean).length;
export function setFilter(projectId, change) {
  const next = { ...filterOf(projectId), ...change };
  if (isEmpty(next)) filters.delete(projectId); else filters.set(projectId, next);
}
export const isEmpty = (filter) => !filter.mine && !filter.who && !filter.tag && !filter.due && !String(filter.text ?? '').trim();

// Does a task pass the filter. Pure (tested in node).
export function passes(task, filter, now = new Date()) {
  const doer = keyOf(task, 'people', now);
  if (filter.mine && doer !== 'me') return false;
  if (filter.who && doer !== filter.who) return false;
  if (filter.tag && !(task.tags ?? []).includes(filter.tag)) return false;
  if (filter.due) {
    const due = keyOf(task, 'due', now);
    const fits = filter.due === 'week' ? ['overdue', 'today', 'tomorrow', 'week'].includes(due) : due === filter.due;
    if (!fits) return false;
  }
  const text = String(filter.text ?? '').trim().toLocaleLowerCase('ru');
  if (text && ![task.title, task.note, task.counterpartyTitle, ...(task.tags ?? []), ...(task.items ?? []).map((item) => item.text)]
    .some((part) => String(part ?? '').toLocaleLowerCase('ru').includes(text))) return false;
  return true;
}

// The choices the tasks offer: people who do something (but me) and tags, by count. Pure.
export function filterChoices(tasks, viewsOf = () => []) {
  const count = (keys) => { const map = new Map(); for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1); return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru')).map(([key]) => key); };
  const people = count(tasks.map((task) => keyOf(task, 'people')).filter((key) => key !== 'me'))
    .map((key) => ({ key, title: partyName(key, viewsOf(tasks.find((task) => keyOf(task, 'people') === key))) }));
  const tags = count(tasks.flatMap((task) => task.tags ?? []));
  return { people, tags };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chip(text, on, onClick, label) {
  const node = element('button', `chip board-filter-chip${on ? ' on' : ''}`, text);
  node.type = 'button';
  node.setAttribute('aria-pressed', String(on));
  if (label) node.setAttribute('aria-label', label);
  node.onclick = onClick;
  return node;
}

// The bar: a search field and chips; `shown`/`total` — cards after the filter. onChange(change) redraws.
export function filterBar(filter, choices, { shown, total, onChange }) {
  const bar = element('div', 'board-filter');
  bar.setAttribute('role', 'search');
  const search = Object.assign(document.createElement('input'), { type: 'search', value: filter.text ?? '', placeholder: 'Найти на доске', enterKeyHint: 'search' });
  search.className = 'board-filter-search';
  search.setAttribute('aria-label', 'Найти на доске');
  let timer = 0;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => onChange({ text: search.value }), 250); });
  search.addEventListener('keydown', (event) => { if (event.key === 'Escape' && search.value) { event.stopPropagation(); search.value = ''; onChange({ text: '' }); } });
  const chips = element('div', 'board-filter-chips');
  chips.append(chip('Мои', filter.mine, () => onChange({ mine: !filter.mine, who: null })));
  for (const person of choices.people.slice(0, 6)) chips.append(chip(person.title, filter.who === person.key, () => onChange({ who: filter.who === person.key ? null : person.key, mine: false }), `Делает: ${person.title}`));
  for (const [key, title] of Object.entries(DUE_FILTERS)) chips.append(chip(title, filter.due === key, () => onChange({ due: filter.due === key ? null : key })));
  for (const tag of choices.tags.slice(0, 8)) chips.append(chip(`#${tag}`, filter.tag === tag, () => onChange({ tag: filter.tag === tag ? null : tag })));
  bar.append(search, chips);
  if (!isEmpty(filter)) {
    const line = element('div', 'board-filter-line');
    const reset = element('button', 'link-button', 'Сбросить');
    reset.type = 'button';
    reset.onclick = () => onChange({ ...EMPTY_FILTER });
    line.append(element('span', 'details-meta', `Показано ${shown} из ${total}`), reset);
    bar.append(line);
  }
  return bar;
}
