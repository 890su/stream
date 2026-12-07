// When the reviews are due (CONCEPT.md §2.12; owner 2026-12-06 evening, 2026-12-07 morning and week, GTD spec §6.6).
// One `day_review` kind carries all three: no `part` — the evening review of a day, `morning` — the morning planning,
// `week` — the weekly review kept on the week's Monday. The newest of a day and part wins. Pure: tested in node.
import { localDay, addDays } from './boxes.js';

// part|day -> the newest review ({ …review, at }). The evening one's key is `evening|<day>`.
export function foldAllReviews(events) {
  const reviews = new Map();
  for (const event of events) {
    const review = event?.kind === 'day_review' ? event.payload?.data?.review : null;
    if (!review?.day) continue;
    const key = `${review.part ?? 'evening'}|${review.day}`;
    const known = reviews.get(key);
    if (!known || known.at < event.ts) reviews.set(key, { ...review, at: event.ts });
  }
  return reviews;
}

// 'HH:MM' of a day as a Date; null when it is not a time.
export function at(now, time) {
  const [hours, minutes] = String(time ?? '').split(':').map(Number);
  if (!Number.isFinite(hours)) return null;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, Number.isFinite(minutes) ? minutes : 0);
}

// The Monday of a day's week, YYYY-MM-DD.
export function mondayOf(now) {
  const weekday = now.getDay() || 7; // Monday 1 … Sunday 7
  return addDays(localDay(now), 1 - weekday);
}

// The morning planning is due: past the morning time and before the evening one, and today has none yet.
export function morningDue(reviews, now = new Date(), config = {}) {
  const morning = at(now, config.morning_at ?? '08:00');
  const evening = at(now, config.evening_at ?? '20:00');
  if (!morning || now < morning || (evening && now >= evening)) return false;
  return !reviews.has(`morning|${localDay(now)}`);
}

// The weekly review is due: from its day and time (`week_day` 1 Monday … 7 Sunday) to the end of the week, while the
// week has none.
export function weekDue(reviews, now = new Date(), config = {}) {
  const day = Number(config.week_day ?? 5);
  const weekday = now.getDay() || 7;
  if (weekday < day) return false;
  if (weekday === day) { const start = at(now, config.week_at ?? '16:00'); if (!start || now < start) return false; }
  return !reviews.has(`week|${mondayOf(now)}`);
}
