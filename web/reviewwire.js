// Opens the three reviews (CONCEPT.md §2.12): the evening review of a day (dayreview.js, owner 2026-12-06), the
// morning planning and the weekly review (morningreview.js, weekreview.js, 2026-12-07). Every move inside them is a
// usual change — of a task through its actions, of a project or a goal through the queue; the reviews themselves are
// `day_review` events. `feed` and `details` are getters: the app makes them after this.
import { reviewSheet } from './dayreview.js';
import { morningSheet } from './morningreview.js';
import { weekSheet } from './weekreview.js';
import { mondayOf } from './reviews.js';
import { localDay } from './boxes.js';
import { trashChange } from './taskactions.js';
import { taskMoves } from './taskmoves.js';
import { makeDayReview, makeProjectChange, makeGoalChange } from './shared.js';

export function setupReviews({ config, feed, details, act, queue, notify, openGoal }) {
  const settings = () => config.tasks?.review ?? {};
  const save = (record, done) => queue(makeDayReview(record)).then(() => notify(done)).catch((error) => { notify(error.message); return false; });
  const change = (entry, label) => queue(entry).then(() => notify(label)).catch((error) => notify(error.message));
  const openTask = (id) => details().openTask(id);

  const evening = () => reviewSheet({ tasks: feed().tasks(), review: feed().review(localDay(new Date())), onOpenTask: openTask,
    onChange: act, onSave: (record) => save(record, 'Обзор дня сохранён') });

  const morning = async () => morningSheet({ tasks: feed().tasks(), events: await details().planEvents(), workDay: settings().work_day,
    onChange: act, trashChange, onProject: (task) => taskMoves.move?.([task]), onOpenTask: openTask,
    onSave: (record) => save(record, 'План на день сохранён') });

  const week = () => weekSheet({ tasks: feed().tasks(), projects: feed().projects(), goals: feed().goals(), waitingDays: settings().waiting_days,
    review: feed().partReview('week', mondayOf(new Date())), trashChange, onChange: act,
    onProject: (project, update, label) => change(makeProjectChange(project.id, { op: 'update', ...update }), label),
    onGoal: (goal, update, label) => change(makeGoalChange(goal.id, { op: 'update', ...update }), label),
    onOpenTask: openTask, onOpenProject: (id) => feed().setProject(id), onOpenGoal: openGoal,
    onSave: (record) => save(record, 'Обзор недели сохранён') });

  return { evening, morning, week };
}
