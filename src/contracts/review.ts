import { HttpError } from '../server/errors.ts';
import type { JournalEvent } from './validate.ts';

// The evening review of a day (CONCEPT.md §2.12, 2026-12-06): the JSON Schema checks the shape of payload.data.review;
// this checks where it may appear — only on a `day_review` the owner wrote, with nothing of a message.
export function checkReview(event: JournalEvent): void {
  const review = event.payload.data?.review as { part?: string; rating?: number } | undefined;
  if (event.kind !== 'day_review') {
    if (review) throw new HttpError(400, 'payload.data.review бывает только у day_review');
    return;
  }
  if (!review) throw new HttpError(400, 'У обзора дня нет payload.data.review');
  if (event.author !== 'me') throw new HttpError(400, 'Обзор дня пишет только владелец');
  if (event.payload.text || event.payload.media?.length || event.payload.ref || event.reply_to) throw new HttpError(400, 'Обзор дня — не сообщение: без текста, файлов и ссылок');
  // The evening review is rated; the morning planning and the weekly review (2026-12-07, `part`) are not.
  if (!review.part && !review.rating) throw new HttpError(400, 'У вечернего обзора нужна оценка 1–5');
}
