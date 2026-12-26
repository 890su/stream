// The morning planning (GTD spec §6.6, owner 2026-12-07): «Входящие» one at a time — each to Сегодня, Завтра,
// Следующие, Когда-нибудь, Жду, a project or the bin; then «Сегодня»: the estimates against the time left free in the
// calendar (`review.work_day` minus the timed Google events), with what to move off. Saved as a `day_review` with
// `part: morning`. The data parts are pure (tested in node); `morningSheet` builds the window.
import { isOpen } from './taskfold.js';
import { boxOf, boxChange, boxTitle, localDay } from './boxes.js';
import { isMineToDo } from './focus.js';
import { dayLoad, minutesLabel } from './dayload.js';
import { at } from './reviews.js';
import { reviewDialog, section, itemLine, choices } from './reviewparts.js';
import { element, button } from './dom.js';

// What waits to be sorted: open tasks in «Входящие», the oldest first.
export const inboxTasks = (tasks, now = new Date()) => tasks
  .filter((task) => isOpen(task) && !task.filed && !task.trashed && boxOf(task, now) === 'inbox')
  .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

// My tasks of «Сегодня» (as the evening review counts them).
export const todayTasks = (tasks, now = new Date()) => tasks
  .filter((task) => !task.unconfirmed && !task.filed && isMineToDo(task) && isOpen(task) && boxOf(task, now) === 'today');

// The minutes left free today: the working day (['HH:MM', 'HH:MM']) from now on, minus the timed events in it (the
// overlaps counted once). All-day events take no time.
export function freeMinutes(events, now = new Date(), workDay = ['09:00', '18:00']) {
  const start = at(now, workDay[0]);
  const end = at(now, workDay[1]);
  if (!start || !end) return 0;
  const from = Math.max(start.getTime(), now.getTime());
  const to = end.getTime();
  if (from >= to) return 0;
  const busy = events
    .filter((event) => event && !event.allDay)
    .map((event) => [Math.max(from, Date.parse(event.start)), Math.min(to, Date.parse(event.end))])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  let taken = 0;
  let reach = from;
  for (const [a, b] of busy) {
    const begin = Math.max(a, reach);
    if (b > begin) { taken += b - begin; reach = b; }
  }
  return Math.round((to - from - taken) / 60_000);
}

// «Оценка 5 ч · свободно 3 ч 30 мин · больше свободного на 1 ч 30 мин · без оценки 2».
export function fitLine({ estimate, unestimated }, free) {
  const parts = [estimate ? `Оценка ${minutesLabel(estimate)}` : 'Без оценок', `свободно ${minutesLabel(free)}`];
  if (estimate > free) parts.push(`больше свободного на ${minutesLabel(estimate - free)}`);
  if (unestimated) parts.push(`без оценки ${unestimated}`);
  return parts.join(' · ');
}

// The event data of a saved morning planning.
export const morningRecord = ({ day, sorted, today, estimate, free }) => ({
  day, part: 'morning', sorted, today, estimate_min: Math.round(estimate), free_min: Math.round(free),
});

// The change of a sort: the box's change; an AI task not confirmed yet becomes confirmed by it.
const sortChange = (task, change) => (task.unconfirmed ? { ...change, unconfirmed: false } : change);

// The window. ctx: { tasks, events (Google, /api/calendar), now, workDay, onChange(task, change, label),
// trashChange() — the bin's change (taskactions.js), onProject(task) — «Переместить…», onOpenTask(id),
// onSave(record) → Promise (false — not saved) }.
export function morningSheet({ tasks, events = [], now = new Date(), workDay, onChange, trashChange, onProject, onOpenTask, onSave }) {
  const { dialog, body } = reviewDialog('План на день', 'morning-review');
  const inbox = inboxTasks(tasks, now);
  const today = todayTasks(tasks, now);
  const free = freeMinutes(events, now, workDay);
  let sorted = 0;
  const open = (task) => () => onOpenTask(task.id);

  // «Входящие» one at a time.
  const inboxHost = element('div', 'morning-inbox');
  let index = 0;
  const drawInbox = () => {
    inboxHost.replaceChildren();
    if (!inbox.length) return;
    if (index >= inbox.length) { inboxHost.append(section('Входящие разобраны')); return; }
    const task = inbox[index];
    inboxHost.append(section(`Входящие · ${index + 1} из ${inbox.length}`));
    const created = task.createdAt ? new Date(task.createdAt).toLocaleDateString('ru', { day: 'numeric', month: 'short' }) : '';
    const line = itemLine(task.title, created ? `с ${created}` : '', open(task));
    const next = () => { index += 1; drawInbox(); };
    const to = (box) => ({ label: boxTitle(box), run: () => {
      onChange(task, sortChange(task, boxChange(task, box, { now })), `${boxTitle(box)}: «${task.title}»`);
      sorted += 1;
      if (box === 'today') { today.push(task); drawToday(); }
    } });
    choices(line, [
      to('today'), to('tomorrow'), to('next'), to('someday'), to('waiting'),
      { label: 'Проект…', run: () => { onChange(task, sortChange(task, boxChange(task, 'next', { now })), `Следующие: «${task.title}»`); sorted += 1; onProject(task); } },
      { label: 'В корзину', run: () => { onChange(task, trashChange(), `В корзину: «${task.title}»`); sorted += 1; } },
      { label: 'Пропустить', run: () => {} },
    ], next);
    inboxHost.append(line);
  };

  // «Сегодня» against the free time.
  const todayHost = element('div', 'morning-today');
  const drawToday = () => {
    todayHost.replaceChildren(section('Сегодня'));
    if (!today.length) { todayHost.append(element('p', 'details-meta', `На сегодня ничего нет · свободно ${minutesLabel(free)}`)); return; }
    todayHost.append(element('p', 'details-meta day-review-summary', fitLine(dayLoad(today, now), free)));
    for (const task of today) {
      const line = itemLine(task.title, task.estimate_min > 0 ? `оценка ${minutesLabel(task.estimate_min)}` : '', open(task));
      const off = (box) => ({ label: boxTitle(box), run: () => {
        onChange(task, boxChange(task, box, { now }), `${boxTitle(box)}: «${task.title}»`);
        today.splice(today.indexOf(task), 1);
      } });
      choices(line, [off('tomorrow'), off('someday')], drawToday);
      todayHost.append(line);
    }
  };

  drawInbox();
  drawToday();
  const save = button('primary', 'Готово — за работу', async () => {
    save.disabled = true;
    const record = morningRecord({ day: localDay(now), sorted, today: today.length, estimate: dayLoad(today, now).estimate, free });
    if (await onSave(record) !== false) dialog.close();
    else save.disabled = false;
  });
  body.append(inboxHost, todayHost, save);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
