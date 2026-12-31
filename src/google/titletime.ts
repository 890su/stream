// A time of day written in a Google task's title (owner 2026-12-31: Google keeps only the date of a task, its own time field
// is not readable). «14:00 Позвонить», «Позвонить в 14:00», «Встреча 10:00–11:30»: the time at the start or the end, with a
// colon, an optional range giving the length. Pure; the round (taskssync.ts) gives the task the time and takes it off the title.

export type TitleTime = { title: string; time: string; minutes?: number };

const CLOCK = '([01]?\\d|2[0-3]):([0-5]\\d)';
const SPAN = `${CLOCK}(?:\\s*[-–—]\\s*${CLOCK})?`;
const AT_START = new RegExp(`^${SPAN}\\s+(.+)$`, 'u');
const AT_END = new RegExp(`^(.+?)\\s+(?:в\\s+|at\\s+|@\\s*)?${SPAN}$`, 'iu');

const pad = (hour: string, minute: string) => `${hour.padStart(2, '0')}:${minute}`;

// The time in a title and the title without it, or null.
export function titleTime(raw: string): TitleTime | null {
  const text = String(raw ?? '').trim();
  let hit = AT_START.exec(text);
  let parts: (string | undefined)[];
  let title: string;
  if (hit) { parts = hit.slice(1, 5); title = hit[5]!; }
  else if ((hit = AT_END.exec(text))) { parts = hit.slice(2, 6); title = hit[1]!; }
  else return null;
  title = title.trim();
  if (!title) return null;
  const [h1, m1, h2, m2] = parts;
  const time = pad(h1!, m1!);
  if (h2 === undefined) return { title, time };
  const minutes = (Number(h2) * 60 + Number(m2)) - (Number(h1) * 60 + Number(m1));
  return minutes > 0 ? { title, time, minutes } : { title, time };
}
