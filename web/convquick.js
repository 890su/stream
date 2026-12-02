// Actions on a «Беседы» queue tile (CONCEPT.md §5, docs/plans/2026-11-20-queue-and-task-screen-design.md):
// swipe right-to-left — to the archive at once (`answered` on the latest message: a new message or the task day
// brings it back), unless the AI waits for a decision there — then «Перед архивом — решить» first (owner, 2026-12-01);
// a long press (or a right click) — tiles in its place to put it off, to the end of the queue or to the archive
// (snoozetiles.js); swipe
// left-to-right — the task: confirms the one the AI chose for what waits (the owner's link takes it out of the queue),
// opens the owner's own, or makes one from what waits; «⏱» — `snooze`, «↧» — `requeue`, «+ задача…» — a new task
// of mine with everything that waits. An archive tile swiped either way comes back to the end of the queue (`requeue`,
// queue.js; owner, 2026-11-22). Each with «Вернуть» in the toast where it can be undone. swipePlan and the
// message choices are pure.
import { swipe, hold } from './swipe.js';
import { makeCorrection, makeTaskChange, ownTask } from './shared.js';
import { snippet } from './projection.js';
import { directionOf } from './conversations.js';
import { pickTask, tileTask } from './convlist.js';
import { snoozeTiles } from './snoozetiles.js';
import { archiveDecisions, decisionActs, openArchiveSheet } from './archivesheet.js';

export { pickTask };

const live = (conversation) => conversation.views.filter((view) => !view.deleted);

// The message the queue marks go on: the latest one of the conversation.
export const anchorOf = (conversation) => live(conversation).at(-1) ?? null;

// The message a new task starts from: the latest incoming one, else the latest.
export const sourceOf = (conversation) => live(conversation).filter((view) => directionOf(view.event) === 'in').at(-1) ?? anchorOf(conversation);

// The message a `read` mark goes on when I open the conversation: the latest incoming one — only while something is
// unread (queue.js), else null. Seeing a tile's text never calls it.
export const readMark = (conversation) => ((conversation.queue?.unread ?? 0) > 0 ? sourceOf(conversation)?.id ?? null : null);

const pendingIds = (conversation) => (conversation.queue?.pending ?? []).map((view) => view.id);

// What a swipe right does: { type: 'confirm', task, add } | { type: 'open', task } | { type: 'create', source, add }.
export function swipePlan(conversation, now = new Date()) {
  const chosen = tileTask(conversation, now);
  if (chosen?.guessed) return { type: 'confirm', task: chosen.task, add: pendingIds(conversation) };
  if (chosen) return { type: 'open', task: chosen.task };
  const add = pendingIds(conversation);
  return { type: 'create', source: sourceOf(conversation), add: add.length ? add : [sourceOf(conversation)?.id].filter(Boolean) };
}

// `config()` — the queue settings (registry/conversations.json); `ai()` — { questions, proposals, tasksById }, the AI's
// open decisions that 🗄 asks about first (archivesheet.js).
export function createConvQuick({ queue, notify, openTask, config = () => ({ queue: {} }), ai = () => ({}) }) {
  const fail = (error) => notify(error.message);
  const mark = (conversation, op, undo, text, options = {}) => {
    const anchor = anchorOf(conversation);
    if (!anchor) return Promise.resolve();
    return queue(makeCorrection(anchor.id, op, options))
      .then(() => notify(text, { label: 'Вернуть', run: () => queue(makeCorrection(anchor.id, undo)).catch(fail) }))
      .catch(fail);
  };

  const archiveNow = (conversation) => mark(conversation, 'answered', 'unanswered', `В архиве: «${conversation.title}»`);
  // 🗄: with open AI decisions the sheet comes first. Resolves to true once archived, false when cancelled.
  const archive = (conversation) => {
    const decisions = archiveDecisions(conversation, ai());
    if (!decisions.length) return archiveNow(conversation).then(() => true);
    return new Promise((resolve) => openArchiveSheet(decisions, { ...decisionActs({ queue, notify }),
      done: () => archiveNow(conversation).then(() => resolve(true)), cancel: () => resolve(false) }));
  };
  const snooze = (conversation, until) => mark(conversation, 'snooze', 'unsnooze', `Отложено до ${new Date(until).toLocaleString('ru', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}: «${conversation.title}»`, { until });
  const requeue = (conversation) => mark(conversation, 'requeue', 'unrequeue', `В конце очереди: «${conversation.title}»`);
  const reopen = (conversation) => mark(conversation, 'requeue', 'unrequeue', `Снова в очереди: «${conversation.title}»`);

  // A task of mine titled by the owner, with everything that waits.
  async function newTask(conversation, title) {
    const plan = swipePlan({ ...conversation, tasks: [] });
    if (!plan.add.length) return;
    const id = crypto.randomUUID();
    const change = { ...ownTask(title, plan.add[0]), add: plan.add };
    try { await queue(makeTaskChange(id, change)); } catch (error) { fail(error); return; }
    // «Вернуть» cancels the task and takes the messages out of it: the conversation is back in its place.
    notify(`Задача: «${title}»`, { label: 'Вернуть', run: () => queue(makeTaskChange(id, { op: 'update', status: 'cancelled', remove: plan.add })).catch(fail) });
  }

  async function task(conversation) {
    const plan = swipePlan(conversation);
    if (plan.type === 'open') { openTask(plan.task.id); return; }
    if (plan.type === 'confirm') {
      try { await queue(makeTaskChange(plan.task.id, { op: 'update', add: plan.add })); } catch (error) { fail(error); return; }
      notify(`В задаче «${plan.task.title}»`);
      return;
    }
    if (!plan.source) return;
    const id = crypto.randomUUID();
    try { await queue(makeTaskChange(id, { ...ownTask(snippet(plan.source).slice(0, 120), plan.source.id), add: plan.add })); } catch (error) { fail(error); return; }
    openTask(id);
    notify(`Задача из беседы «${conversation.title}»`, { label: 'Вернуть', run: () => queue(makeTaskChange(id, { op: 'update', status: 'cancelled', remove: plan.add })).catch(fail) });
  }

  // The tiles in place of the swiped one.
  const choose = (row, conversation) => snoozeTiles(row, { config: config(), on: {
    snooze: (until) => snooze(conversation, until), requeue: () => requeue(conversation), archive: () => archive(conversation) } });

  // Adds both swipes and the long press to a tile; the tiles that replace it do neither.
  const decorate = (row, conversation) => {
    const choosing = (event) => Boolean(event.target.closest?.('.conv-choices, .conv-newtask') || row.classList.contains('choosing'));
    swipe(row, { right: 'task', left: 'archive', peek: true, skip: choosing,
      labels: { right: { icon: 'task', text: 'Задача' }, left: { icon: 'archive', text: 'В архив' } }, onRight: () => task(conversation), onLeft: () => archive(conversation) });
    hold(row, () => choose(row, conversation), { skip: choosing });
  };

  // An archive tile: either swipe brings it back to the queue.
  const back = { icon: '↩', text: 'В очередь' };
  const decorateArchived = (row, conversation) => swipe(row, { right: 'back', left: 'back', peek: true, labels: { right: back, left: back },
    onRight: () => reopen(conversation), onLeft: () => reopen(conversation) });

  // The acts of the AI's open decisions (archivesheet.js), for «Ждут решения ИИ» in Задачи too.
  const acts = decisionActs({ queue, notify });
  return { decorate, decorateArchived, archive, snooze, requeue, newTask, acts };
}
