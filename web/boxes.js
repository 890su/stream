// GTD boxes of a task (CONCEPT.md §2.12, after Doit.im): when to take it on. A box is computed, never stored. `boxOf` —
// the task's own box, the first rule that matches wins (the «Когда?» window marks it, a task moves from «Запланировано»
// to «Завтра» and «Сегодня» by itself). Since 2026-12-31 (owner) a task also stands in other boxes (`inBox`): «Завтра» —
// the next SOON_DAYS days, «Запланировано» — everything with a start or a due, «Контроль» — what I gave and check,
// «Следующие» — one task of each project. Pure: no DOM, no storage — tested in node.
import { dueDay, isOpen } from './taskfold.js';

export const BOXES = [
  { id: 'inbox', title: 'Входящие', icon: 'inbox', group: 'collect' },
  { id: 'today', title: 'Сегодня', icon: 'star', group: 'focus' },
  { id: 'next', title: 'Следующие', icon: 'next', group: 'focus' },
  { id: 'tomorrow', title: 'Завтра', icon: 'sunrise', group: 'focus' },
  { id: 'scheduled', title: 'Запланировано', icon: 'calendar', group: 'focus' },
  { id: 'someday', title: 'Когда-нибудь', icon: 'cloud', group: 'focus' },
  { id: 'waiting', title: 'Жду', icon: 'hourglass', group: 'focus' },
  // Computed only: no change puts a task here — it needs someone to do it (the «Когда?» window and a drop leave it out).
  { id: 'control', title: 'Контроль', icon: 'eye', group: 'focus', computed: true },
];
// The boxes a task can be put into (the «Когда?» window, a drop onto a box, «Переместить»).
export const PICK_BOXES = BOXES.filter((box) => !box.computed);
// «Завтра»: tomorrow and the days after it, so many days (owner 2026-12-31: «несколько дней наперёд»).
export const SOON_DAYS = 3;
// «Следующие» of projects that are not active now (boxOf): not a box of the panel, a line at the foot of «Следующие» opens it.
export const PARKED = { id: 'parked', title: 'Неактивные', icon: 'pause' };
export const boxTitle = (id) => (id === PARKED.id ? PARKED.title : BOXES.find((box) => box.id === id)?.title ?? '');

const pad = (value) => String(value).padStart(2, '0');
export const localDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const addDays = (day, days) => {
  const [year, month, date] = day.split('-').map(Number);
  return localDay(new Date(year, month - 1, date + days));
};

// Someone else does it and I check: delegated work is under my control (owner 2026-12-31, «Контроль»).
const delegated = (task) => task.roles?.controller === 'me' && (task.roles.executors?.length ?? 0) > 0 && !task.roles.executors.includes('me');
// Done by the one I gave it to: my check is the next step.
const toCheck = (task) => task.status === 'review' && Boolean(task.share) && task.roles?.controller === 'me';

// The day to take the task on: its start; an old deferred task — the day of its reminder (2026-11-30, no events
// written); a block in the calendar — its day. null — no start.
export function startDay(task) {
  if (task.start?.date) return task.start.date;
  if (task.status === 'deferred' && task.remindAt) return localDay(new Date(task.remindAt));
  if (task.plan?.start) return localDay(new Date(task.plan.start));
  return null;
}

// The day a task is planned for: its start, else its due (owner 2026-12-07: a task «на завтра» with only a due date
// is in «Завтра», a later one in «Запланировано»). null — no date.
export const planDay = (task) => startDay(task) ?? dueDay(task);

// The box of an open task, or null for a closed one.
export function boxOf(task, now = new Date()) {
  if (!isOpen(task)) return null;
  if (task.unconfirmed === true || task.status === 'inbox') return 'inbox';
  // Done by the one I gave it to: my check is the next step, so it stands with today's work.
  if (toCheck(task)) return 'today';
  // Shown to the one who checks it (a task given to me, CONCEPT.md §2.16): now it is their turn.
  const checked = task.status === 'review' && Boolean(task.given);
  if (task.status === 'waiting' || checked || task.afterTask) return 'waiting'; // afterTask — another task goes first (family.js)
  if (delegated(task)) return 'control';
  if (task.someday || task.idea) return 'someday';
  const today = localDay(now);
  if (task.status === 'doing') return 'today';
  const start = startDay(task);
  const due = dueDay(task);
  if ((start && start <= today) || (due && due <= today)) return 'today';
  const day = start ?? due; // no start: the due's day stands for it
  if (day === addDays(today, 1)) return 'tomorrow';
  if (day) return 'scheduled';
  // A project on pause, not begun, put off or closed has no next actions: its undated tasks wait in the project (Doit.im).
  if (task.nested) return 'nested'; // an undated part of a task waits inside it (family.js)
  return task.parked ? 'parked' : 'next';
}

// Late: a start or a due before today.
export const isLate = (task, now = new Date()) => {
  const today = localDay(now);
  const start = startDay(task);
  const due = dueDay(task);
  return Boolean((start && start < today) || (due && due < today));
};

// A task I gave that is not late: only «Контроль» shows it — not the other boxes, the day plan or the calendar (owner 2026-12-31).
export const givenQuiet = (task, now = new Date()) => boxOf(task, now) === 'control' && !isLate(task, now);

// Does a task stand in `box` (owner 2026-12-31: a task may stand in several boxes). Open tasks only. A task I gave stands in the
// other lists only when it is late (owner 2026-12-31: «появляется только если просрочено»): «Сегодня» and «Запланировано».
export function inBox(task, box, now = new Date()) {
  const own = boxOf(task, now);
  if (!own) return false;
  const givenLate = own === 'control' && isLate(task, now);
  switch (box) {
    case 'today': return own === 'today' || givenLate;
    case 'tomorrow': {
      if (own !== 'tomorrow' && own !== 'scheduled') return false;
      const day = planDay(task);
      return Boolean(day) && day <= addDays(localDay(now), SOON_DAYS);
    }
    case 'scheduled': return own !== 'inbox' && own !== 'someday' && (own !== 'control' || givenLate) && Boolean(planDay(task));
    case 'control': return own !== 'inbox' && (delegated(task) || toCheck(task));
    case 'next': return own === 'next' && !task.laterInProject; // the first of its project (projects.js markNext)
    default: return own === box;
  }
}

// The change that puts a task into a box (the «Когда?» window): a day for Сегодня, Завтра, Запланировано; the rest
// clear the start. The status leaves `deferred`, `inbox` and `waiting` when the box says otherwise. `time` not given
// keeps the task's time (Сегодня → Завтра at the same hour); null clears it.
export function boxChange(task, box, { now = new Date(), date = null, time = task.start?.time ?? null } = {}) {
  if (box === 'control') return {}; // computed: who does it decides, not a change
  const today = localDay(now);
  const change = {};
  const status = (next) => { if (task.status !== next) change.status = next; };
  const dated = { today, tomorrow: addDays(today, 1), scheduled: date ?? addDays(today, 2) }[box];
  if (dated) {
    change.start = { date: dated, time: time ?? null }; // a day picked in the window decides only «Запланировано»
    if (task.someday) change.someday = false;
    if (['deferred', 'inbox', 'waiting'].includes(task.status) || (task.status === 'doing' && dated > today)) status('todo'); // ⚡ goes out on another day
    return dropYear(task, change);
  }
  if (task.start) change.start = null;
  if (box === 'someday') { change.someday = true; if (['deferred', 'inbox', 'doing'].includes(task.status)) status('todo'); }
  if (box === 'next') { if (task.someday) change.someday = false; if (['deferred', 'inbox', 'waiting', 'doing'].includes(task.status)) status('todo'); }
  if (box === 'waiting') { if (task.someday) change.someday = false; status('waiting'); }
  if (box === 'inbox') { if (task.someday) change.someday = false; status('inbox'); }
  return dropYear(task, change);
}

// Out of «Когда-нибудь» the year of a someday task goes with it (task views §4).
const dropYear = (task, change) => (change.someday === false && task.someday_year ? { ...change, someday_year: null } : change);

const dayName = new Intl.DateTimeFormat('ru', { weekday: 'short', day: 'numeric', month: 'short' });
// A day's head in «Запланировано»: «пн, 14 дек.».
export const dayTitle = (day) => (day ? dayName.format(new Date(`${day}T00:00:00`)) : 'Без даты');

// A day's head in a box: «Сегодня», «Завтра», else «пн, 14 дек.».
const dayHead = (day, today) => (day === today ? 'Сегодня' : day === addDays(today, 1) ? 'Завтра' : dayTitle(day));

// Tasks by a day (`dayOf`), in the order of the days: [{ id, title, tasks }].
function byDays(tasks, dayOf, today) {
  const byDay = new Map();
  for (const task of [...tasks].sort((a, b) => (dayOf(a) ?? '').localeCompare(dayOf(b) ?? ''))) {
    const day = dayOf(task) ?? '';
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(task);
  }
  return [...byDay.entries()].map(([day, list]) => ({ id: `box:${day}`, title: day ? dayHead(day, today) : 'Без срока', tasks: list }));
}

// The groups of a box's list: «Сегодня» — ⚡ in work now, to check, what is late (a start or a due before today) and today;
// «Завтра» — by day; «Запланировано» — late, then by the start day (else the due's) from today; «Контроль» — to check, late,
// by the due (else the start), without one; other boxes — null (the list keeps its usual grouping). Empty groups left out.
export function boxGroups(tasks, box, now = new Date()) {
  const today = localDay(now);
  const late = (task) => isLate(task, now);
  if (box === 'today') {
    // ⚡ — what is in work now goes on top (Doit Now), then my checks, then what is late, then today as in Doit.im's «Today»:
    // all day, before noon, after noon (owner, 2026-12-02). A task's time of day is its start time.
    const doing = (task) => task.status === 'doing';
    const first = (task) => doing(task) || toCheck(task);
    const rest = tasks.filter((task) => !first(task) && !late(task));
    const timeOf = (task) => (startDay(task) === today ? task.start?.time ?? '' : '');
    const groups = [{ id: 'box:now', title: '⚡ Сейчас', tasks: tasks.filter(doing) }, { id: 'box:check', title: 'На проверке', tasks: tasks.filter((task) => !doing(task) && toCheck(task)) },
      { id: 'box:late', title: 'Просрочено', tasks: tasks.filter((task) => !first(task) && late(task)) },
      { id: 'box:today', title: 'Весь день', tasks: rest.filter((task) => !timeOf(task)) },
      { id: 'box:am', title: 'До полудня', tasks: rest.filter((task) => timeOf(task) && timeOf(task) < '12:00') },
      { id: 'box:pm', title: 'После полудня', tasks: rest.filter((task) => timeOf(task) >= '12:00') }];
    return groups.filter((group) => group.tasks.length);
  }
  if (box === 'tomorrow') return byDays(tasks, planDay, today);
  if (box === 'scheduled') {
    const groups = [{ id: 'box:late', title: 'Просрочено', tasks: tasks.filter(late) }, ...byDays(tasks.filter((task) => !late(task)), planDay, today)];
    return groups.filter((group) => group.tasks.length);
  }
  if (box === 'control') {
    const rest = tasks.filter((task) => !toCheck(task) && !late(task));
    const groups = [{ id: 'box:check', title: 'На проверке', tasks: tasks.filter(toCheck) }, { id: 'box:late', title: 'Просрочено', tasks: tasks.filter((task) => !toCheck(task) && late(task)) },
      ...byDays(rest, (task) => dueDay(task) ?? startDay(task), today)];
    return groups.filter((group) => group.tasks.length);
  }
  return null;
}

// Taken on later: a start after today (the old «отложено» is read the same way) — out of «Сегодня» until its day.
export const startsLater = (task, now = new Date()) => { const day = startDay(task); return Boolean(day) && day > localDay(now); };
// A start that has come: today or before.
export const startsBy = (task, now = new Date()) => { const day = startDay(task); return Boolean(day) && day <= localDay(now); };
