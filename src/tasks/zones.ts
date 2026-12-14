// Wall time of a person (CONCEPT.md §2.12): a moment as a local day and time in their time zone, and back. A step of a repeat keeps the hour
// on the wall when the clocks change. Pure.
export const DEFAULT_ZONE = 'Europe/Warsaw';

// An instant → [day `YYYY-MM-DD`, time `HH:MM`].
export function wallOf(instant: string | number | Date, zone = DEFAULT_ZONE): [string, string] {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
  return [`${parts.year}-${parts.month}-${parts.day}`, `${parts.hour}:${parts.minute}`];
}

// A local day and time → the instant. An hour the clocks skip in spring is read an hour later.
export function instantOf(day: string, time: string, zone = DEFAULT_ZONE): number {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  const offset = (at: number) => { const [d, t] = wallOf(at, zone); return Date.parse(`${d}T${t}:00Z`) - Math.floor(at / 60_000) * 60_000; };
  const first = wanted - offset(wanted);
  const second = wanted - offset(first);
  return wallOf(second, zone).join('T') === `${day}T${time}` ? second : Math.max(first, second);
}

// The day of a due: a bare day is itself, a moment — its day on the wall. null — no date in it.
export function dueDayOf(due: unknown, zone = DEFAULT_ZONE): string | null {
  if (typeof due !== 'string' || !due) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(due)) return due;
  return Number.isFinite(Date.parse(due)) ? wallOf(due, zone)[0] : null;
}
