// Reminders of a task (CONCEPT.md §2.12): up to five, each at a moment of its own or so many minutes before the start or the due. A day
// without a time counts from 09:00. One module for the server (src/push/reminders.ts rings them) and both apps (the words, the choices). Pure.
//   reminder: { id, at: ISO } | { id, before_min, of: 'start' | 'due' }
export const MAX_REMINDERS = 5;
export const DAY_TIME = '09:00';
const PRESETS = [0, 5, 15, 60, 1440];
const BEFORE = { 0: 'В момент', 5: 'За 5 минут до', 15: 'За 15 минут до', 60: 'За час до', 1440: 'За день до' };
const OF = { start: 'начала', due: 'срока' };
const pad = (value) => String(value).padStart(2, '0');
const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value));

// The moment the start or the due stands for, ms; null — the task has none. `instant(day, time)` → ms in the person's time zone.
export function anchorOf(task, of, instant) {
  if (of === 'due') {
    if (!task.due) return null;
    const at = isDay(task.due) ? instant(task.due, DAY_TIME) : Date.parse(task.due);
    return Number.isFinite(at) ? at : null;
  }
  return task.start?.date ? instant(task.start.date, task.start.time ?? DAY_TIME) : null;
}

// When each reminder rings: [{ id, at: ms }], soonest first. One that hangs on a date the task no longer has is silent.
export function ringTimes(task, instant) {
  return (task.reminders ?? []).map((item) => {
    if (item.at) return { id: item.id, at: Date.parse(item.at) };
    const anchor = anchorOf(task, item.of ?? 'start', instant);
    return { id: item.id, at: anchor === null ? NaN : anchor - (item.before_min ?? 0) * 60_000 };
  }).filter((item) => Number.isFinite(item.at)).sort((a, b) => a.at - b.at);
}

const localInstant = (day, time) => new Date(`${day}T${time}:00`).getTime();
const clock = (ms) => { const at = new Date(ms); return `${pad(at.getDate())}.${pad(at.getMonth() + 1)} ${pad(at.getHours())}:${pad(at.getMinutes())}`; };

export function reminderWords(item) {
  if (item.at) return clock(Date.parse(item.at));
  const of = OF[item.of ?? 'start'];
  if (BEFORE[item.before_min]) return `${BEFORE[item.before_min]} ${of}`;
  return `За ${item.before_min} мин до ${of}`;
}

// What «Напоминания» offers for the task as it is being edited: [{ id, title, sub, value }]; taken ones are left out.
export function reminderOptions(task, instant = localInstant) {
  const taken = new Set((task.reminders ?? []).map((item) => `${item.of ?? 'start'}|${item.before_min}`));
  return ['start', 'due'].flatMap((of) => {
    const anchor = anchorOf(task, of, instant);
    if (anchor === null) return [];
    return PRESETS.filter((min) => !taken.has(`${of}|${min}`)).map((min) => ({ id: `${of}|${min}`, title: reminderWords({ before_min: min, of }), sub: clock(anchor - min * 60_000), value: { before_min: min, of } }));
  });
}

// Reminders whose date was taken away never ring: the window says so.
export const isSilent = (task, item) => !item.at && anchorOf(task, item.of ?? 'start', localInstant) === null;
