// «Список ↔ Календарь» of the boxes Сегодня, Завтра, Запланировано (calendar design 2026-12-07): one switch for the
// three, kept on the device; the calendar opens on the box's day. `CALENDAR_BOXES` and `boxStartDay` are pure.
import { localDay, addDays } from './boxes.js';

export const CALENDAR_BOXES = ['today', 'tomorrow', 'scheduled'];
const KEY = 'stream.calendarMode';

// Is the calendar on (instead of the list) on this device.
export const calendarMode = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const setCalendarMode = (on) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage may be blocked */ } };

// Does `box` have a calendar view.
export const hasCalendar = (box) => CALENDAR_BOXES.includes(box);

// The day a box's calendar opens on: Сегодня — today, Завтра — tomorrow, Запланировано — the day after tomorrow.
export const boxStartDay = (box, now = new Date()) => addDays(localDay(now), { tomorrow: 1, scheduled: 2 }[box] ?? 0);
