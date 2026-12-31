// The weekly review (GTD spec §6.6, owner 2026-12-07): goal projects without a next step, «Жду» longer than
// `review.waiting_days`, «Когда-нибудь» to leaf through, active goals with nothing moving them. Every choice is a usual
// task, project or goal change; the review itself is a `day_review` with `part: week` on the week's Monday. The data
// parts are pure (tested in node); `weekSheet` builds the window.
import { isOpen } from './taskfold.js';
import { boxOf, boxChange, boxTitle, localDay } from './boxes.js';
import { isInactive } from './projects.js';
import { mondayOf } from './reviews.js';
import { reviewDialog, section, itemLine, choices } from './reviewparts.js';
import { yearKey } from './horizons.js';
import { element, button } from './dom.js';

const DAY_MS = 86_400_000;
const live = (task) => isOpen(task) && !task.filed && !task.trashed && !task.unconfirmed;

// A goal project (active, begun) whose «next» section has no open task — as a goal's page says (goals.js).
export function lacksNext(project, tasks, today) {
  if (project.kind !== 'goal' || project.status !== 'active' || isInactive(project, today)) return false;
  const next = project.sections?.find((item) => item.role === 'next');
  return Boolean(next) && !tasks.some((task) => task.project === project.id && task.section === next.id && live(task));
}

// When a task began to wait: its last change to «ждёт» or to other executors, else its making.
export function waitingSince(task) {
  for (let index = (task.history?.length ?? 0) - 1; index >= 0; index -= 1) {
    const { ts, change } = task.history[index];
    if (change?.status === 'waiting' || change?.roles?.executors) return ts;
  }
  return task.createdAt;
}

// What the review goes through: `waitingDays` — how long a wait is long.
export function weekData({ tasks, projects = [], goals = [], now = new Date(), waitingDays = 7 }) {
  const today = localDay(now);
  const stale = projects.filter((project) => lacksNext(project, tasks, today)).sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  const waiting = tasks.filter((task) => live(task) && ['waiting', 'control'].includes(boxOf(task, now)))
    .map((task) => ({ task, days: Math.floor((now.getTime() - Date.parse(waitingSince(task))) / DAY_MS) }))
    .filter((row) => row.days >= waitingDays)
    .sort((a, b) => b.days - a.days);
  const someday = tasks.filter((task) => live(task) && task.someday && !task.idea && boxOf(task, now) === 'someday')
    // Those meant for this year (and the years gone) first: the review is where a year is acted on (task views §4).
    .sort((a, b) => Number(yearKey(b, now.getFullYear()) === 'this') - Number(yearKey(a, now.getFullYear()) === 'this') || String(a.createdAt).localeCompare(String(b.createdAt)));
  const moving = (project) => project.status === 'active' && !isInactive(project, today);
  const idle = goals.filter((goal) => goal.status === 'active'
    && !projects.some((project) => project.goal === goal.id && moving(project))
    && !tasks.some((task) => task.goal === goal.id && live(task)));
  return { week: mondayOf(now), stale, waiting, someday, idle };
}

// The event data of a saved weekly review.
export const weekRecord = (data, note) => ({
  day: data.week, part: 'week', projects: data.stale.length, waiting: data.waiting.length, someday: data.someday.length,
  goals: data.idle.length, ...(note?.trim() ? { note: note.trim().slice(0, 1000) } : {}),
});

const SOMEDAY_SHOWN = 30;

// The window. ctx: { tasks, projects, goals, now, waitingDays, review (this week's saved one or null),
// onChange(task, change, label), trashChange(), onProject(project, change, label), onGoal(goal, change, label),
// onOpenTask(id), onOpenProject(id), onOpenGoal(id), onSave(record) → Promise (false — not saved) }.
export function weekSheet(ctx) {
  const { now = new Date(), onChange, onProject, onGoal, onSave } = ctx;
  const data = weekData({ tasks: ctx.tasks, projects: ctx.projects, goals: ctx.goals, now, waitingDays: ctx.waitingDays });
  const { dialog, body } = reviewDialog('Обзор недели', 'week-review');
  const counts = [`проектов без шага ${data.stale.length}`, `жду долго ${data.waiting.length}`, `когда-нибудь ${data.someday.length}`, `целей без движения ${data.idle.length}`];
  body.append(element('p', 'details-meta day-review-summary', counts.join(' · ')));
  const keep = { label: 'Оставить' };
  const move = (task, box) => ({ label: boxTitle(box), run: () => onChange(task, boxChange(task, box, { now }), `${boxTitle(box)}: «${task.title}»`) });

  if (data.stale.length) {
    body.append(section('Проекты без следующего шага'));
    for (const project of data.stale) {
      const line = itemLine(project.title, '', () => { dialog.close(); ctx.onOpenProject(project.id); });
      choices(line, [
        { label: 'Открыть', run: () => { dialog.close(); ctx.onOpenProject(project.id); } },
        { label: 'На паузу', run: () => onProject(project, { status: 'paused' }, `Проект на паузе: «${project.title}»`) },
        { label: 'Готов', run: () => onProject(project, { status: 'done' }, `Проект готов: «${project.title}»`) },
        keep]);
      body.append(line);
    }
  }
  if (data.waiting.length) {
    body.append(section(`Жду дольше ${ctx.waitingDays ?? 7} дней`));
    for (const { task, days } of data.waiting) {
      const line = itemLine(task.title, [`ждёт ${days} дн.`, task.waitingFor].filter(Boolean).join(' · '), () => ctx.onOpenTask(task.id));
      choices(line, [move(task, 'next'), { label: 'Готово', run: () => onChange(task, { status: 'done' }, `Готово: «${task.title}»`) }, keep]);
      body.append(line);
    }
  }
  if (data.someday.length) {
    body.append(section(`Когда-нибудь · ${data.someday.length}`));
    for (const task of data.someday.slice(0, SOMEDAY_SHOWN)) {
      const due = yearKey(task, now.getFullYear()) === 'this';
      const line = itemLine(task.title, due ? 'в этом году' : '', () => ctx.onOpenTask(task.id));
      const later = { label: 'На другой год', run: () => onChange(task, { someday_year: now.getFullYear() + 1 }, `На ${now.getFullYear() + 1}: «${task.title}»`) };
      choices(line, [move(task, 'next'), move(task, 'today'), ...(due ? [later] : []),
        { label: 'В корзину', run: () => onChange(task, ctx.trashChange(), `В корзину: «${task.title}»`) }, keep]);
      body.append(line);
    }
    if (data.someday.length > SOMEDAY_SHOWN) body.append(element('p', 'details-meta', `Ещё ${data.someday.length - SOMEDAY_SHOWN} — в списке «Когда-нибудь»`));
  }
  if (data.idle.length) {
    body.append(section('Цели без активных проектов'));
    for (const goal of data.idle) {
      const line = itemLine(goal.title, '', () => { dialog.close(); ctx.onOpenGoal(goal.id); });
      choices(line, [
        { label: 'Открыть', run: () => { dialog.close(); ctx.onOpenGoal(goal.id); } },
        { label: 'Достигнута', run: () => onGoal(goal, { status: 'done' }, `Цель достигнута: «${goal.title}»`) },
        { label: 'В архив', run: () => onGoal(goal, { status: 'archived' }, `Цель в архиве: «${goal.title}»`) },
        keep]);
      body.append(line);
    }
  }
  if (!data.stale.length && !data.waiting.length && !data.someday.length && !data.idle.length) {
    body.append(element('p', 'details-meta', 'Всё в порядке: у проектов есть шаги, ожидания свежие, целей без движения нет.'));
  }
  body.append(section('Итог недели'));
  const note = Object.assign(document.createElement('textarea'), { className: 'day-review-note', rows: 3, maxLength: 1000, placeholder: 'Что получилось за неделю, что на следующую' });
  note.setAttribute('aria-label', 'Заметка к обзору недели');
  note.value = ctx.review?.note ?? '';
  const save = button('primary', ctx.review ? 'Сохранить снова' : 'Сохранить обзор', async () => {
    save.disabled = true;
    if (await onSave(weekRecord(data, note.value)) !== false) dialog.close();
    else save.disabled = false;
  });
  body.append(note, save);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
