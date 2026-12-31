// The calendar's hours (owner 2026-12-31): working hours by default, 8 to 22 on every day, weekends too; a day that
// has something earlier or later is stretched to it. «Все часы» shows the whole day. The choice stays on the device.
// hourRange is pure — tested in node (test/calhours.test.ts).
export const WORK_HOURS = { from: 8, to: 22 };
const KEY = 'stream.calendar.hours';

// The hours a day's grid shows: `timed` — its CalItems with a time (start, end in minutes); `work` — working hours only.
export function hourRange(timed, { work = true } = {}) {
  if (!work) return { from: 0, to: 24 };
  let { from, to } = WORK_HOURS;
  for (const item of timed) {
    if (item.start === null) continue;
    from = Math.min(from, Math.floor(item.start / 60));
    to = Math.max(to, Math.ceil(Math.max(item.end ?? item.start, item.start + 1) / 60));
  }
  return { from: Math.max(0, from), to: Math.min(24, to) };
}

// The device's choice: working hours (true) unless «Все часы» was picked.
export const workHours = () => { try { return localStorage.getItem(KEY) !== 'all'; } catch { return true; } };
export const setWorkHours = (work) => { try { localStorage.setItem(KEY, work ? 'work' : 'all'); } catch { /* private mode: this session only */ } };
