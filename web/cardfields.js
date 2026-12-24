// The fields of a task on its page as chips (CONCEPT.md §5, owner 2026-12-24): what is set stands with its value, what is not —
// only its icon; a tap opens that field alone (fieldsheet.js) and saves at once. `fieldChips` is pure — tested in node.
import { boxOf, boxTitle, startDay, localDay, addDays } from './boxes.js';
import { isOpen, dueDay, PRIORITIES } from './taskfold.js';
import { workedMinutes } from './focus.js';
import { repeatWords } from './repeats.js';
import { reminderWords } from './reminders.js';
import { icon } from './icons.js';

const pad = (value) => String(value).padStart(2, '0');
const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short' });

// A day in words: «сегодня», «завтра», a weekday this week, else «4.12».
export function dayWord(day, now) {
  const today = localDay(now);
  if (day === today) return 'сегодня';
  if (day === addDays(today, 1)) return 'завтра';
  if (day === addDays(today, -1)) return 'вчера';
  const days = Math.round((new Date(`${day}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86_400_000);
  const short = `${Number(day.slice(8))}.${day.slice(5, 7)}`;
  return days > 0 && days < 7 ? `${weekday.format(new Date(`${day}T00:00:00`))} ${short}` : short;
}
const clock = (at) => `${pad(at.getHours())}:${pad(at.getMinutes())}`;
export const minutesWords = (min) => (min < 60 ? `${min} мин` : `${Math.floor(min / 60)} ч${min % 60 ? ` ${min % 60} мин` : ''}`);
const TITLES = { start: 'Когда', due: 'Срок', who: 'Исполнитель', people: 'Участники и роли', remind: 'Напоминания', repeat: 'Повтор', estimate: 'Оценка', priority: 'Приоритет', project: 'Проект', kind: 'Вид задачи', context: 'Контекст', tags: 'Метки', client: 'Контрагент', note: 'Описание' };
export const fieldTitle = (key) => TITLES[key];

// → [{ key, icon, title, text, late, empty, fixed }], what is set first. ctx: { now, projectTitle, sectionTitle, contextTitle, clientTitle,
// nameOf(party), others — who takes part besides me and the one who does it, has — which fields this app has (a set of keys) or null }.
export function fieldChips(task, { now = new Date(), projectTitle = null, sectionTitle = null, contextTitle = null, clientTitle = null, nameOf = (party) => party, others = [], without = [] } = {}) {
  const today = localDay(now);
  const given = Boolean(task.given); // the title, the term and who does it are its keeper's (CONCEPT.md §2.16)
  const chips = [];
  const put = (key, name, text, more = {}) => { if (!without.includes(key)) chips.push({ key, icon: name, title: TITLES[key], text: text || '', late: false, empty: !text, fixed: false, ...more }); };
  if (isOpen(task)) {
    const day = startDay(task);
    const box = boxOf(task, now);
    const plan = task.plan?.start && !task.start ? clock(new Date(task.plan.start)) : null;
    if (task.afterTask) put('start', 'hourglass', `После: ${task.afterTask.title}`);
    else if (day) put('start', 'date', `${dayWord(day, now)}${task.start?.time ?? plan ? ` ${task.start?.time ?? plan}` : ''}`, { late: day < today });
    else if (box === 'waiting' && task.waitingFor?.party) put('start', 'hourglass', `Жду: ${nameOf(task.waitingFor.party)}`);
    else put('start', { someday: 'cloud', waiting: 'hourglass', inbox: 'inbox', next: 'next' }[box] ?? 'date', box && !['today', 'tomorrow', 'scheduled', 'nested', 'parked'].includes(box) ? boxTitle(box) : '');
  } else {
    const at = task.doneAt ? new Date(task.doneAt) : null;
    put('start', task.status === 'done' ? 'check' : 'cross', `${task.status === 'done' ? 'Готово' : 'Отменено'}${at ? ` ${dayWord(localDay(at), now)} ${clock(at)}` : ''}`, { fixed: true });
  }
  const due = task.due ? dueDay(task) : null;
  put('due', 'flag', due ? `срок ${dayWord(due, now)}${String(task.due).includes('T') ? ` ${clock(new Date(task.due))}` : ''}` : '', { late: Boolean(due) && isOpen(task) && due < today, fixed: given });
  if (!given) {
    const doing = (task.roles?.executors ?? []).filter((party) => party !== 'me');
    put('who', 'person', doing.length ? doing.map(nameOf).join(', ') : '');
    put('people', 'group', others.length ? `${nameOf(others[0])}${others.length > 1 ? ` +${others.length - 1}` : ''}` : '');
  }
  const reminders = task.reminders ?? [];
  put('remind', 'bell', reminders.length ? `${reminderWords(reminders[0]).replace(/^За/, 'за').replace(/^В /, 'в ')}${reminders.length > 1 ? ` +${reminders.length - 1}` : ''}` : '');
  put('repeat', 'repeat', repeatWords(task.repeat));
  const worked = workedMinutes(task, now);
  put('estimate', 'clock', [task.estimate_min ? minutesWords(task.estimate_min) : '', worked ? `в работе ${minutesWords(worked)}` : ''].filter(Boolean).join(' · '));
  put('priority', 'up', task.priority ? PRIORITIES[task.priority] : '', { level: task.priority ?? 0 });
  put('project', 'folder', projectTitle ? `${projectTitle}${sectionTitle ? ` · ${sectionTitle}` : ''}` : !task.project && task.project_options?.length ? 'Проект?' : '');
  if (!given && task.kindNow?.stages?.length) put('kind', 'sort', task.kindNow.title);
  put('context', 'pin', contextTitle ? `@${contextTitle}` : '');
  put('tags', 'tag', (task.tags ?? []).join(', '));
  if (!given) put('client', 'home', clientTitle ?? ((task.counterparty_options?.length || task.counterparty_hint) ? 'Контрагент?' : ''));
  if (!given && !task.note) put('note', 'note', '');
  const shown = isOpen(task) ? chips.filter((chip) => !(chip.fixed && chip.empty)) : chips.filter((chip) => !chip.empty);
  return [...shown.filter((chip) => !chip.empty), ...shown.filter((chip) => chip.empty)];
}

// What stands in the row (owner, 2026-12-24, as in the mock-up): every field with a value and the empty ones of every day; the other empty
// ones wait behind «Ещё поля». Pure → { shown, rest }.
const DAILY = new Set(['start', 'due', 'who', 'people', 'remind', 'priority', 'project']);
export function splitChips(chips, all = false) {
  const daily = (chip) => all || !chip.empty || DAILY.has(chip.key);
  return { shown: chips.filter(daily), rest: chips.filter((chip) => !daily(chip)) };
}
const unfolded = new Set(); // ids of the tasks whose every field is shown

// The row of chips; `onOpen(key)`; `id` — the task's.
export function fieldRow(chips, onOpen, id = null) {
  const { shown, rest } = splitChips(chips, unfolded.has(id));
  const row = document.createElement('div');
  row.className = 'task-fields';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Поля задачи');
  for (const chip of shown) {
    const node = document.createElement(chip.fixed ? 'span' : 'button');
    node.className = `task-field${chip.empty ? ' blank' : ''}${chip.late ? ' late' : ''}`;
    node.dataset.field = chip.key;
    if (!chip.fixed) { node.type = 'button'; node.onclick = () => onOpen(chip.key); }
    node.title = chip.title;
    node.setAttribute('aria-label', chip.empty ? chip.title : `${chip.title}: ${chip.text}`);
    const mark = icon(chip.icon, 'ui-icon');
    if (chip.level) mark.classList.add(`level-${chip.level}`);
    node.append(mark);
    if (!chip.empty) { const text = document.createElement('span'); text.className = 'task-field-text'; text.textContent = chip.text; node.append(text); }
    row.append(node);
  }
  if (rest.length) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'task-field blank';
    more.title = `Ещё поля: ${rest.map((chip) => chip.title.toLowerCase()).join(', ')}`;
    more.setAttribute('aria-label', more.title);
    more.setAttribute('aria-expanded', 'false');
    more.append(icon('more', 'ui-icon'));
    more.onclick = () => { unfolded.add(id); const all = fieldRow(chips, onOpen, id); row.replaceWith(all); all.querySelector(`[data-field="${rest[0].key}"]`)?.focus({ preventScroll: true }); };
    row.append(more);
  }
  return row;
}
