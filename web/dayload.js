// The load of a day (Doit.im «Daily Plan», owner 2026-12-06): the sum of the estimates of its open tasks, the time
// already in work and how many have no estimate. Shown in «Сегодня» and on each day of the plan (dayplan.js). Pure.
import { isOpen } from './taskfold.js';
import { workedMinutes } from './focus.js';

export function dayLoad(tasks, now = new Date()) {
  let estimate = 0;
  let worked = 0;
  let unestimated = 0;
  for (const task of tasks) {
    if (!task || !isOpen(task)) continue;
    if (task.estimate_min > 0) estimate += task.estimate_min; else unestimated += 1;
    worked += workedMinutes(task, now);
  }
  return { estimate, worked: Math.round(worked), unestimated };
}

// «3 ч 20 мин», «45 мин», «2 ч».
export function minutesLabel(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return hours ? `${hours} ч${rest ? ` ${rest} мин` : ''}` : `${rest} мин`;
}

// One quiet line, or '' when there is nothing to say: «Оценка 3 ч 20 мин · в работе 45 мин · без оценки 2».
export function loadLine({ estimate, worked, unestimated }) {
  return [estimate ? `Оценка ${minutesLabel(estimate)}` : '', worked ? `в работе ${minutesLabel(worked)}` : '', unestimated ? `без оценки ${unestimated}` : '']
    .filter(Boolean).join(' · ');
}
