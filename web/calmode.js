// The calendar of the boxes Сегодня, Завтра, Запланировано (calendar design 2026-12-07); the calendar opens on the box's
// day. Whether a box shows it is the box's own view (listviews.js, since 2026-12-15). Pure.
import { localDay, addDays } from './boxes.js';

export const CALENDAR_BOXES = ['today', 'tomorrow', 'scheduled'];

// Does `box` have a calendar view.
export const hasCalendar = (box) => CALENDAR_BOXES.includes(box);

// The day a box's calendar opens on: Сегодня and Запланировано — today (owner 2026-12-31: everything dated is planned), Завтра — tomorrow.
export const boxStartDay = (box, now = new Date()) => addDays(localDay(now), { tomorrow: 1 }[box] ?? 0);
