// The schedule of a repeating task (CONCEPT.md §2.12): every N days, weeks, months or years; chosen weekdays; a day of the month, its last day
// or «the second Tuesday»; an end. One module for the server (src/tasks/repeat.ts makes the next task) and both apps (the words, the
// window, a move of one time). Days are local `YYYY-MM-DD`; weekdays are 1–7 from Monday. Pure.
//   repeat: { every: 'day' | 'week' | 'month' | 'year', n, days?: [1–7], nth?: { week: 1–4 | -1, day: 1–7 }, last_day?: true,
//     day?: 1–31 (kept when a short month cut the date), until?: day, from?: the day this time had before it was moved once }
export const MAX_EVERY = 99;
const DAY = 86_400_000;
const pad = (value) => String(value).padStart(2, '0');
const at = (day) => { const [year, month, date] = day.split('-').map(Number); return Date.UTC(year, month - 1, date); };
const dayAt = (time) => new Date(time).toISOString().slice(0, 10);
export const shiftDay = (day, days) => dayAt(at(day) + days * DAY);
export const daysBetween = (a, b) => Math.round((at(b) - at(a)) / DAY);
export const weekdayOf = (day) => ((new Date(at(day)).getUTCDay() + 6) % 7) + 1;
const lastDate = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

// The day of the repeat in a month (0–11).
function inMonth(repeat, year, month, date) {
  const last = lastDate(year, month);
  if (repeat.last_day) return `${year}-${pad(month + 1)}-${pad(last)}`;
  if (repeat.nth) {
    const { week, day } = repeat.nth;
    const first = weekdayOf(`${year}-${pad(month + 1)}-01`);
    const end = weekdayOf(`${year}-${pad(month + 1)}-${pad(last)}`);
    const found = week === -1 ? last - ((end - day + 7) % 7) : 1 + ((day - first + 7) % 7) + (week - 1) * 7;
    return `${year}-${pad(month + 1)}-${pad(found)}`;
  }
  return `${year}-${pad(month + 1)}-${pad(Math.min(date, last))}`;
}

// The first day of the schedule after both `base` (the day this time stands on) and `after`; null — the repeat is over.
export function nextDay(repeat, base, after = base) {
  const n = Math.max(1, Math.min(MAX_EVERY, repeat.n || 1));
  const floor = after > base ? after : base;
  let found = null;
  if (repeat.every === 'day' || (repeat.every === 'week' && !repeat.days?.length)) {
    const step = n * (repeat.every === 'week' ? 7 : 1);
    found = shiftDay(base, (Math.floor(daysBetween(base, floor) / step) + 1) * step);
  } else if (repeat.every === 'week') {
    const monday = shiftDay(base, 1 - weekdayOf(base));
    const days = [...repeat.days].sort((a, b) => a - b);
    for (let week = Math.floor(daysBetween(monday, floor) / (7 * n)) * n; !found; week += n) {
      found = days.map((day) => shiftDay(monday, week * 7 + day - 1)).find((day) => day > floor) ?? null;
    }
  } else {
    const [year, month, date] = base.split('-').map(Number);
    const step = n * (repeat.every === 'year' ? 12 : 1);
    const months = (Number(floor.slice(0, 4)) - year) * 12 + Number(floor.slice(5, 7)) - month;
    const rule = repeat.every === 'year' ? { day: repeat.day } : repeat;
    for (let add = Math.max(0, Math.floor(months / step)) * step; !found; add += step) {
      const index = year * 12 + month - 1 + add;
      const day = inMonth(rule, Math.floor(index / 12), index % 12, rule.day ?? date);
      if (day > floor) found = day;
    }
  }
  return repeat.until && found > repeat.until ? null : found;
}

// The repeat of the next task: the one-time move is over; a date a short month would cut is remembered.
export function carriedRepeat(repeat, base) {
  const { from: _from, ...next } = repeat;
  const date = Number(base.slice(8));
  const plain = ['month', 'year'].includes(repeat.every) && !repeat.nth && !repeat.last_day;
  return plain && !repeat.day && date > 28 ? { ...next, day: date } : next;
}

// Does moving the date move the whole row: plain steps and one weekday hang on the date; the rest, and every single day, do not.
export const followsDate = (repeat) => !(repeat.nth || repeat.last_day || repeat.days?.length > 1 || (repeat.every === 'day' && repeat.n === 1));
// «Только этот раз»: the row keeps its day. «Сдвинуть все следующие»: the row goes by the new day.
export function moveOnce(repeat, oldDay, newDay) {
  const from = repeat.from ?? oldDay;
  const { from: _from, ...rest } = repeat;
  return from && from !== newDay ? { ...rest, from } : rest;
}
export function moveAll(repeat, newDay) {
  const { from: _from, day: _day, ...rest } = repeat;
  return rest.days?.length === 1 ? { ...rest, days: [weekdayOf(newDay)] } : rest;
}

const SHORT = { day: 'дн.', week: 'нед.', month: 'мес.', year: 'г.' };
const PLAIN = { day: 'Ежедневно', week: 'Еженедельно', month: 'Ежемесячно', year: 'Ежегодно' };
export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const NAMES = [['понедельник', 'm'], ['вторник', 'm'], ['среду', 'f'], ['четверг', 'm'], ['пятницу', 'f'], ['субботу', 'f'], ['воскресенье', 'n']];
const ORDINALS = { m: ['первый', 'второй', 'третий', 'четвёртый'], f: ['первую', 'вторую', 'третью', 'четвёртую'], n: ['первое', 'второе', 'третье', 'четвёртое'] };
const LAST = { m: 'последний', f: 'последнюю', n: 'последнее' };
export const nthWords = ({ week, day }) => { const [name, kind] = NAMES[day - 1]; return `${week === -1 ? LAST[kind] : ORDINALS[kind][week - 1]} ${name}`; };
export const WORKDAYS = [1, 2, 3, 4, 5];
const same = (a, b) => a.length === b.length && a.every((item) => b.includes(item));

export function repeatWords(repeat) {
  if (!repeat) return '';
  const every = repeat.n > 1 ? `Каждые ${repeat.n} ${SHORT[repeat.every] ?? ''}`.trim() : PLAIN[repeat.every] ?? 'Повтор';
  const days = repeat.every === 'week' ? [...(repeat.days ?? [])].sort((a, b) => a - b) : [];
  let words = every;
  if (days.length) words = repeat.n === 1 && same(days, WORKDAYS) ? 'По будням' : `${repeat.n > 1 ? `${every}:` : 'По'} ${days.map((day) => WEEKDAYS[day - 1].toLowerCase()).join(', ')}`;
  else if (repeat.every === 'month' && repeat.nth) words = `${every} в ${nthWords(repeat.nth)}`.replace('в второй', 'во второй').replace('в вторую', 'во вторую').replace('в второе', 'во второе');
  else if (repeat.every === 'month' && repeat.last_day) words = `${every} в последний день`;
  return repeat.until ? `${words} до ${repeat.until.split('-').reverse().join('.')}` : words;
}
