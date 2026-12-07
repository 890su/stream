// Where the calendar stands and how gestures move it (calendar design 2026-12-07, after the owner's aCalendar+ habits):
// the day by hours — a vertical swipe to the next or previous day, a swipe to the right to its week; the week of
// 8 cells — a vertical swipe to the next or previous week, a swipe to the left (or a tap on a day) to that day;
// «Сегодня» — today in the same view. Pure — tested in node (test/calnav.test.ts). Weeks start on Monday.
//
// Contracts:
/** @typedef {{ view: 'day' | 'week', day: string }} CalState */  // in a week, `day` is the chosen day in it
/** @typedef {'up' | 'down' | 'toWeek' | 'toDay' | 'today' | { pick: string }} Gesture */
// 'up' — the finger moves up: what comes after (the next day or week); 'down' — what comes before.
import { addDays } from './boxes.js';

const parse = (day) => { const [year, month, date] = day.split('-').map(Number); return new Date(year, month - 1, date); };

// The Monday of the week of `day`.
export const mondayOf = (day) => addDays(day, -((parse(day).getDay() + 6) % 7));

// The seven days (Monday to Sunday) of the week of `day`.
export const weekDays = (day) => { const monday = mondayOf(day); return Array.from({ length: 7 }, (_, index) => addDays(monday, index)); };

// The state after a gesture. Unknown gestures and ones that do not apply to the view leave it as it is.
export function move(state, gesture, today) {
  if (gesture === 'today') return { ...state, day: today };
  if (gesture && typeof gesture === 'object' && gesture.pick) return { view: 'day', day: gesture.pick };
  const step = state.view === 'week' ? 7 : 1;
  if (gesture === 'up') return { ...state, day: addDays(state.day, step) };
  if (gesture === 'down') return { ...state, day: addDays(state.day, -step) };
  if (gesture === 'toWeek' && state.view === 'day') return { view: 'week', day: state.day };
  if (gesture === 'toDay' && state.view === 'week') return { view: 'day', day: state.day };
  return state;
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

// The top bar's title of a day: «Вт, 8 дек».
export const dayHead = (day) => { const date = parse(day); return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]}`; };

// The top bar's title of a week: «7–13 дек», across months «29 дек – 4 янв».
export function weekHead(day) {
  const [first, last] = [weekDays(day)[0], weekDays(day)[6]].map(parse);
  return first.getMonth() === last.getMonth()
    ? `${first.getDate()}–${last.getDate()} ${MONTHS[last.getMonth()]}`
    : `${first.getDate()} ${MONTHS[first.getMonth()]} – ${last.getDate()} ${MONTHS[last.getMonth()]}`;
}
