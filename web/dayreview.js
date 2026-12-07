// The evening review of a day (owner, 2026-12-06, Doit.im «Daily Review»): what got done today, the time in work
// against the estimate, what to do with what is left of «Сегодня» (tomorrow, a day, someday, keep), a rating 1–5 and a
// note. Saved as a `day_review` event (the newest of a day wins); after `review.evening_at` without one, a tile on
// top of «Чат» reminds (queuehome.js). The data parts are pure (tested in node); `reviewSheet` builds the window.
import { isOpen } from './taskfold.js';
import { boxOf, localDay } from './boxes.js';
import { isMineToDo, workedMinutes } from './focus.js';
import { minutesLabel } from './dayload.js';
import { whenWindow } from './whenpicker.js';
import { boxChange } from './boxes.js';

// The day's reviews: day -> the newest review ({ day, rating, note, … , at }).
export function foldReviews(events) {
  const reviews = new Map();
  for (const event of events) {
    const review = event?.kind === 'day_review' ? event.payload?.data?.review : null;
    if (!review?.day || review.part) continue; // the morning and weekly reviews are not the evening one (reviews.js)
    const known = reviews.get(review.day);
    if (!known || known.at < event.ts) reviews.set(review.day, { ...review, at: event.ts });
  }
  return reviews;
}

// The review is due: past the evening time today, and today has none yet. `eveningAt` — 'HH:MM'.
export function reviewDue(reviews, now = new Date(), eveningAt = '20:00') {
  const [hours, minutes] = String(eveningAt).split(':').map(Number);
  if (!Number.isFinite(hours)) return false;
  const evening = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes || 0);
  return now >= evening && !reviews.has(localDay(now));
}

// What the window shows: done — my tasks closed as done today; left — my open tasks of «Сегодня»; each with its time
// in work and estimate; totals for the record.
export function reviewData(tasks, now = new Date()) {
  const today = localDay(now);
  const mine = tasks.filter((task) => !task.unconfirmed && !task.filed && isMineToDo(task));
  const done = mine.filter((task) => task.status === 'done' && task.doneAt && localDay(new Date(task.doneAt)) === today);
  const left = mine.filter((task) => isOpen(task) && boxOf(task, now) === 'today');
  const line = (task) => ({ task, worked: workedMinutes(task, now), estimate: task.estimate_min > 0 ? task.estimate_min : 0 });
  const rows = { done: done.map(line), left: left.map(line) };
  const all = [...rows.done, ...rows.left];
  return { day: today, ...rows, worked: all.reduce((sum, row) => sum + row.worked, 0), estimate: all.reduce((sum, row) => sum + row.estimate, 0) };
}

// The event data of a saved review.
export const reviewRecord = (data, { rating, note }) => ({
  day: data.day, rating, ...(note?.trim() ? { note: note.trim().slice(0, 1000) } : {}),
  done: data.done.length, left: data.left.length, worked_min: Math.round(data.worked), estimate_min: Math.round(data.estimate),
});

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

const timeOf = ({ worked, estimate }) => [worked ? `в работе ${minutesLabel(worked)}` : '', estimate ? `оценка ${minutesLabel(estimate)}` : ''].filter(Boolean).join(' · ');

// The window. ctx: { tasks, review (today's saved one or null), now, onChange(task, change, label) — a move of a task
// left over (taskquick.js act), onOpenTask(id), onSave(record) → Promise (false — not saved) }.
export function reviewSheet({ tasks, review = null, now = new Date(), onChange, onOpenTask, onSave }) {
  const onMove = (task, box) => onChange(task, boxChange(task, box, { now }), `${box === 'tomorrow' ? 'На завтра' : 'Когда-нибудь'}: «${task.title}»`);
  const data = reviewData(tasks, now);
  const dialog = element('dialog', 'sheet day-review');
  dialog.setAttribute('aria-label', 'Обзор дня');
  const head = element('div', 'sheet-head');
  head.append(element('h2', 'sheet-title', 'Обзор дня'), button('icon-button sheet-close', '✕', () => dialog.close(), 'Закрыть'));
  const body = element('div', 'sheet-body');
  dialog.append(head, body);
  const summary = [`Сделано ${data.done.length}`, data.left.length ? `осталось ${data.left.length}` : 'всё из «Сегодня» закрыто',
    data.worked ? `в работе ${minutesLabel(data.worked)}` : '', data.estimate ? `оценка ${minutesLabel(data.estimate)}` : ''].filter(Boolean).join(' · ');
  body.append(element('p', 'details-meta day-review-summary', summary));
  const taskLine = (row) => {
    const node = element('div', 'day-review-row');
    node.append(button('link-button day-review-title', row.task.title, () => onOpenTask(row.task.id)), element('span', 'details-meta', timeOf(row)));
    return node;
  };
  if (data.done.length) body.append(element('p', 'picker-section', 'Сделано сегодня'), ...data.done.map(taskLine));
  if (data.left.length) {
    body.append(element('p', 'picker-section', 'Не сделано — куда'));
    for (const row of data.left) {
      const node = taskLine(row);
      const acts = element('div', 'chips day-review-acts');
      acts.append(
        button('chip suggest', 'Завтра', () => { onMove(row.task, 'tomorrow'); node.remove(); }),
        button('chip suggest', 'Дата…', () => {
          node.querySelector('.when-window')?.remove();
          node.append(whenWindow(row.task, { now, onBox: (change, label) => { if (Object.keys(change).length) onChange(row.task, change, `${label}: «${row.task.title}»`); node.remove(); },
            onDue: (due, label) => { onChange(row.task, { due }, `${label}: «${row.task.title}»`); node.remove(); }, onClose: () => node.querySelector('.when-window')?.remove() }));
        }),
        button('chip suggest', 'Когда-нибудь', () => { onMove(row.task, 'someday'); node.remove(); }),
        button('chip suggest', 'Оставить', () => node.remove()));
      node.append(acts);
      body.append(node);
    }
  }
  body.append(element('p', 'picker-section', 'Как прошёл день'));
  let rating = review?.rating ?? 0;
  const stars = element('div', 'chips day-review-rating');
  stars.setAttribute('role', 'radiogroup');
  stars.setAttribute('aria-label', 'Оценка дня от 1 до 5');
  const paint = () => [...stars.children].forEach((chip, index) => { chip.className = `chip ${index + 1 === rating ? 'on' : 'suggest'}`; chip.setAttribute('aria-checked', String(index + 1 === rating)); });
  for (let value = 1; value <= 5; value += 1) {
    const chip = button('chip suggest', String(value), () => { rating = value; paint(); save.disabled = false; });
    chip.setAttribute('role', 'radio');
    stars.append(chip);
  }
  paint();
  const note = Object.assign(document.createElement('textarea'), { className: 'day-review-note', rows: 3, maxLength: 1000, placeholder: 'Что получилось, что мешало' });
  note.setAttribute('aria-label', 'Заметка к обзору дня');
  note.value = review?.note ?? '';
  const save = button('primary', review ? 'Сохранить снова' : 'Сохранить обзор', async () => {
    save.disabled = true;
    if (await onSave(reviewRecord(data, { rating, note: note.value })) !== false) dialog.close();
    else save.disabled = false;
  });
  save.disabled = !rating;
  body.append(stars, note, save);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

// The tile on top of «Чат» while a review is due: the evening one, or the morning planning and the weekly review
// (reviews.js) with their own title and line.
export function reviewTile({ onOpen, title: name = 'Обзор дня', snippet = 'Что сделано, что перенести, оценка дня' }) {
  const row = element('div', 'conv-tile note-due unread day-review-tile');
  const body = button('conv-body', '', () => onOpen(), `${name}: открыть`);
  const main = element('div', 'conv-main');
  const title = element('div', 'conv-head');
  title.append(element('span', 'conv-title', name));
  main.append(title, element('div', 'conv-snippet', snippet));
  body.append(main);
  row.append(body);
  return row;
}
