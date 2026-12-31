// «Запланировано» as a feed (task views design §6, stage 4): the days in a row from today (owner 2026-12-31: everything
// dated is planned; before, from the day after tomorrow). Two weeks stand whole — a free day is one line «Свободно»; after them only the days
// that have something, with the months' heads. In a day: its load (the estimates), Google's events, the tasks with a time,
// then the rest of the day. «+» and «Свободно» add a task on the day; a task is carried onto another day (its start).
// The list of «Запланировано» is short instead: «Эта неделя · Следующая неделя · Этот месяц · Позже» (`periodGroups`).
import { localDay, addDays, planDay, startDay } from './boxes.js';
import { dueDay } from './taskfold.js';
import { element } from './dom.js';

export const AGENDA_WEEKS = 2;
const month = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const dayName = new Intl.DateTimeFormat('ru', { weekday: 'short', day: 'numeric', month: 'short' });
const at = (day) => new Date(`${day}T12:00:00`);
export const dayHead = (day) => dayName.format(at(day));
const monthHead = (day) => { const text = month.format(at(day)).replace(/\s*г\.$/, ''); return text.charAt(0).toUpperCase() + text.slice(1); };

// A day's tasks: those with a time first (by it), then the day's others in their order.
const timeOf = (task) => (task.start?.time && startDay(task) ? task.start.time : '');
const dayOrder = (tasks) => [...tasks].map((task, index) => ({ task, index }))
  .sort((a, b) => Number(!timeOf(a.task)) - Number(!timeOf(b.task)) || timeOf(a.task).localeCompare(timeOf(b.task)) || a.index - b.index)
  .map(({ task }) => task);

// The feed, pure (tested in node): [{ kind: 'month', title } | { kind: 'day', day, title, tasks, events, free }].
// `events` — Map(day → [{ event, time }]) of boxevents.js for «Запланировано».
// `from` — days after today the feed begins: «Запланировано» from the day after tomorrow, a project's calendar (projectapp.js) from today.
export function agendaDays(tasks, events = new Map(), { now = new Date(), weeks = AGENDA_WEEKS, from = 2 } = {}) {
  const first = addDays(localDay(now), from);
  const whole = addDays(first, weeks * 7 - 1);
  const byDay = new Map();
  for (const task of tasks) {
    const day = planDay(task);
    if (!day) continue;
    const key = day < first ? first : day; // a start already passed stays on the first day, not lost
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(task);
  }
  const later = [...new Set([...byDay.keys(), ...events.keys()])].filter((day) => day > whole).sort();
  const days = [];
  for (let day = first; day <= whole; day = addDays(day, 1)) days.push(day);
  days.push(...later);
  const out = [];
  let shownMonth = '';
  for (const day of days) {
    const head = monthHead(day);
    if (head !== shownMonth) { out.push({ kind: 'month', title: head }); shownMonth = head; }
    const list = dayOrder(byDay.get(day) ?? []);
    const dayEvents = events.get(day) ?? [];
    out.push({ kind: 'day', day, title: dayHead(day), tasks: list, events: dayEvents, free: !list.length && !dayEvents.length });
  }
  return out;
}

// The list of «Запланировано» (design §6; owner 2026-12-31 — everything dated): late, today, tomorrow, the rest of this week
// (to Sunday), the next, the rest of this month, later. Pure.
export function periodGroups(tasks, now = new Date()) {
  const today = localDay(now);
  const tomorrow = addDays(today, 1);
  const sunday = addDays(today, (7 - now.getDay()) % 7);
  const nextSunday = addDays(sunday, 7);
  const monthEnd = localDay(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const late = (task) => { const start = startDay(task); const due = dueDay(task); return Boolean((start && start < today) || (due && due < today)); };
  const groups = [['period:late', 'Просрочено', null], ['period:today', 'Сегодня', (day) => day <= today], ['period:tomorrow', 'Завтра', (day) => day <= tomorrow],
    ['period:week', 'Эта неделя', (day) => day <= sunday], ['period:next', 'Следующая неделя', (day) => day <= nextSunday],
    ['period:month', 'Этот месяц', (day) => day <= monthEnd], ['period:later', 'Позже', () => true]].map(([id, title, test]) => ({ id, title, test, tasks: [] }));
  for (const task of [...tasks].sort((a, b) => (planDay(a) ?? '').localeCompare(planDay(b) ?? ''))) {
    const day = planDay(task) ?? '';
    (late(task) ? groups[0] : groups.find((group) => group.test?.(day))).tasks.push(task);
  }
  return groups.filter((group) => group.tasks.length).map(({ id, title, tasks: list }) => ({ id, title, tasks: list }));
}

// The quick-add line for a task on `day`: «^23.12.2026» (quickparse.js).
export const dayPrefix = (day) => { const [year, mon, date] = day.split('-').map(Number); return `^${date}.${mon}.${year}`; };

// The feed's nodes. ctx: { items (agendaDays), row(task, key) — a task row in the group `key`, keep(key, list) — the
// rows as shown (a drop orders among them), eventNodes(events), load(tasks) — the day's load in words or '', onAdd(day) }.
export function agendaNodes(ctx) {
  const nodes = [];
  for (const item of ctx.items) {
    if (item.kind === 'month') { nodes.push(element('div', 'agenda-month', item.title)); continue; }
    const key = `view:box:${item.day}`;
    const box = element('section', `agenda-day${item.free ? ' free' : ''}`);
    box.dataset.dropGroup = key; // a free day takes a task too (taskdrag.js)
    const head = element('div', 'agenda-head');
    const today = item.day === localDay(new Date());
    head.append(element('span', `agenda-date${today ? ' today' : ''}`, item.title));
    const load = item.tasks.length ? ctx.load(item.tasks) : '';
    if (load) head.append(element('span', 'details-meta agenda-load', load));
    if (ctx.onAdd) {
      const add = element('button', 'icon-button agenda-add', '+');
      add.type = 'button';
      add.title = `Задача на ${item.title}`;
      add.setAttribute('aria-label', add.title);
      add.onclick = () => ctx.onAdd(item.day);
      head.append(add);
    }
    box.append(head);
    if (item.free) {
      const free = element('button', 'agenda-free', 'Свободно');
      free.type = 'button';
      if (ctx.onAdd) { free.title = 'Добавить задачу на этот день'; free.onclick = () => ctx.onAdd(item.day); } else free.disabled = true;
      box.append(free);
    } else {
      box.append(...ctx.eventNodes(item.events));
      ctx.keep(key, item.tasks);
      box.append(...item.tasks.map((task) => ctx.row(task, key)));
    }
    nodes.push(box);
  }
  return nodes;
}
