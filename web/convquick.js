// Actions on a «Беседы» queue tile (CONCEPT.md §5, docs/plans/2026-11-20-queue-and-task-screen-design.md):
// swipe right-to-left — to the archive at once (`answered` on the latest message: a new message or the task day
// brings it back), unless the AI waits for a decision there — then «Перед архивом — решить» first (owner, 2026-12-01);
// a long press, a right click or the bell — tiles in its place to put it off or to the archive (snoozetiles.js); swipe
// left-to-right — the task: confirms the one the AI chose for what waits (the owner's link takes it out of the queue),
// opens the owner's own, or makes one from what waits. An archive tile swiped either way comes back to the end of the
// queue (`requeue`, queue.js; owner, 2026-11-22). The acts of the open conversation's head — ⏱ `snooze`, «В конец
// очереди» `requeue`, and its task line (chattasks.js): `newTask`, `link`, `unlink`, `unlinkTask`, `done` — are here too.
// Each with «Вернуть» in the toast where it can be undone. swipePlan and the
// message choices are pure.
import { actionParts } from './personthreads.js';
import { swipe, hold } from './swipe.js';
import { makeCorrection, makeTaskChange, ownTask } from './shared.js';
import { snippet } from './projection.js';
import { directionOf } from './conversations.js';
import { pickTask, tileTask } from './convlist.js';
import { snoozeTiles } from './snoozetiles.js';
import { archiveDecisions, decisionActs, openArchiveSheet } from './archivesheet.js';
import { openTaskLink } from './tasklink.js';
import { chatTasks, linkPartyChange, unlinkPartyChange, restoreChange } from './chatlinks.js';
import { conversationParty } from './cardtalk.js';
import { signsInByLink } from './features.js';
import { incomingMessage, readChat, position, later, boundaries, readByBoundary } from './readchat.js';

export { pickTask };

const live = (conversation) => conversation.views.filter((view) => !view.deleted);

// The message the queue marks go on: the latest one of the conversation.
export const anchorOf = (conversation) => live(conversation).at(-1) ?? null;

// The message a new task starts from: the latest incoming one, else the latest.
export const sourceOf = (conversation) => live(conversation).filter((view) => directionOf(view.event) === 'in').at(-1) ?? anchorOf(conversation);

// The message a `read` mark goes on when I open the conversation: the latest incoming one — only while something is
// unread (queue.js), else null. Seeing a tile's text never calls it.
export const readMark = (conversation) => ((conversation.queue?.unread ?? 0) > 0 ? sourceOf(conversation)?.id ?? null : null);
// Reading is independent of task handling (CONCEPT.md §2.5): one `read_up_to` per native chat (readchat.js) — on its
// newest drawn incoming message in the history window, when that is past the chat's boundary. Everything above it in
// that chat is read with it, as in the messengers; another channel of the same person keeps its own boundary.
export function readMarks(conversation, shown = conversation.queue?.pending ?? [], since) {
  const visible = new Set(shown.map(view => view.id));
  const newest = new Map();
  for (const view of conversation.views ?? []) {
    const event = view.event;
    if (!visible.has(view.id) || view.deleted || !incomingMessage(event) || (since && Date.parse(event.ts) < Date.parse(since))) continue;
    const chat = readChat(event);
    if (chat && later(position(event), newest.has(chat) ? position(newest.get(chat).event) : null)) newest.set(chat, view);
  }
  const marks = boundaries(conversation.views ?? []);
  return [...newest.values()].filter(view => !readByBoundary(view, marks)).map(view => view.id);
}

// One memory for every surface (the chat and the chat inside a task): a message is marked once, not by each of them.
const marked = new Set();
// Never treat a background or folded-away chat as read.
export function createReadTracker({ queue, notify, since }) {
  return (conversation, shown) => {
    if (!conversation || !shown?.length || document.hidden) return;
    const invited = signsInByLink();
    const legacy = invited ? readMark(conversation) : null;
    const ids = invited ? [legacy].filter(id => id && shown.some(view => view.id === id)) : readMarks(conversation, shown, since?.());
    for (const id of ids) {
      if (marked.has(id)) continue;
      marked.add(id);
      queue(makeCorrection(id, invited ? 'read' : 'read_up_to')).catch(error => { marked.delete(id); notify(error.message); });
    }
  };
}

const pendingIds = (conversation) => (conversation.queue?.pending ?? []).map((view) => view.id);

// What a swipe right does: { type: 'confirm', task, add } | { type: 'open', task } | { type: 'create', source, add }.
export function swipePlan(conversation, now = new Date()) {
  const chosen = tileTask(conversation, now);
  if (chosen?.guessed) return { type: 'confirm', task: chosen.task, add: pendingIds(conversation) };
  if (chosen) return { type: 'open', task: chosen.task };
  const add = pendingIds(conversation);
  return { type: 'create', source: sourceOf(conversation), add: add.length ? add : [sourceOf(conversation)?.id].filter(Boolean) };
}

// What linking a conversation to `task` writes (owner, 2026-12-02): the messages that go into it — those the tile's task
// holds now (the link is moved), else what waits, else the latest incoming one — and `from`, the task they leave:
// { add, from: { task, ids } | null }. Null when `task` already is the tile's task or nothing can be linked.
export function relinkPlan(conversation, task, now = new Date()) {
  const current = tileTask({ ...conversation, tasks: conversation.tasks.filter((item) => !item.unconfirmed) }, now)?.task ?? null;
  if (current?.id === task.id) return null;
  const held = current ? unlinkIds(conversation, current) : [];
  const add = held.length ? held : swipePlan({ ...conversation, tasks: [] }).add;
  return add.length ? { add, from: held.length ? { task: current, ids: held } : null } : null;
}

// The messages of this conversation that `task` holds: what unlinking takes out of it.
export const unlinkIds = (conversation, task) => {
  const mine = new Set(live(conversation).map((view) => view.id));
  return (task.messages ?? []).filter((id) => mine.has(id));
};

// `config()` — the queue settings (registry/conversations.json); `ai()` — { questions, proposals, tasksById }, the AI's
// open decisions that 🗄 asks about first (archivesheet.js); `tasks()` — all folded tasks for the link window.
export function createConvQuick({ queue, notify, openTask, done = () => {}, config = () => ({ queue: {} }), ai = () => ({}), tasks = () => [] }) {
  const fail = (error) => notify(error.message);
  const mark = async (conversation, op, undo, text, options = {}) => {
    const anchors = actionParts(conversation).map(anchorOf).filter(Boolean);
    if (!anchors.length) return false;
    const saved = [];
    const revert = async () => {
      for (const id of saved) await queue(makeCorrection(id, undo)).catch(fail);
    };
    try {
      for (const anchor of anchors) {
        await queue(makeCorrection(anchor.id, op, options));
        saved.push(anchor.id);
      }
    } catch (error) {
      await revert();
      fail(error);
      return false;
    }
    notify(text, { label: 'Вернуть', run: revert });
    return true;
  };

  const archiveNow = (conversation) => mark(conversation, 'answered', 'unanswered', `В архиве: «${conversation.title}»`);
  // 🗄: with open AI decisions the sheet comes first. Resolves to true once archived, false when cancelled.
  const archive = (conversation) => {
    const decisions = archiveDecisions(conversation, ai());
    if (!decisions.length) return archiveNow(conversation);
    return new Promise((resolve) => openArchiveSheet(decisions, { ...decisionActs({ queue, notify }),
      done: () => archiveNow(conversation).then(resolve), cancel: () => resolve(false) }));
  };
  const snooze = (conversation, until) => mark(conversation, 'snooze', 'unsnooze', `Отложено до ${new Date(until).toLocaleString('ru', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}: «${conversation.title}»`, { until });
  const requeue = (conversation) => mark(conversation, 'requeue', 'unrequeue', `В конце очереди: «${conversation.title}»`);
  const reopen = (conversation) => mark(conversation, 'requeue', 'unrequeue', `Снова в очереди: «${conversation.title}»`);

  // A task of mine titled by the owner, with everything that waits; `note` — its description. → its id once queued, else false.
  async function newTask(conversation, title, note = '') {
    const plan = swipePlan({ ...conversation, tasks: [] });
    if (!plan.add.length) return false;
    const id = crypto.randomUUID();
    const change = { ...ownTask(title, plan.add[0]), add: plan.add, ...(note ? { note } : {}) };
    try { await queue(makeTaskChange(id, change)); } catch (error) { fail(error); return false; }
    // «Вернуть» cancels the task and takes the messages out of it: the conversation is back in its place.
    notify(`Задача: «${title}»`, { label: 'Вернуть', run: () => queue(makeTaskChange(id, { op: 'update', status: 'cancelled', remove: plan.add })).catch(fail) });
    return id;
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
    notify(`Задача из чата «${conversation.title}»`, { label: 'Вернуть', run: () => queue(makeTaskChange(id, { op: 'update', status: 'cancelled', remove: plan.add })).catch(fail) });
  }

  // The link icon of a chat's head (tasklink.js; owner, 2026-12-06 — by contact): a pick puts the chat's party into the
  // task's roles as «Участник»; «Убрать связь» (or a long press) takes it out of every role and the chat's messages out
  // of the task (chatlinks.js). A chat with no party links by its messages, as before. «Вернуть» undoes either.
  const writeUndoable = async (task, change, text) => {
    try { await queue(makeTaskChange(task.id, change)); } catch (error) { fail(error); return; }
    const back = restoreChange(task, change);
    notify(text, { label: 'Вернуть', run: () => queue(makeTaskChange(task.id, back)).catch(fail) });
  };
  async function link(conversation, target) {
    const party = conversationParty(conversation);
    if (party) {
      const change = linkPartyChange(target, party);
      if (!change) { notify(`Чат уже связан с задачей «${target.title}»`); return; }
      await writeUndoable(target, change, `Связано с задачей «${target.title}»`);
      return;
    }
    const plan = relinkPlan(conversation, target);
    if (!plan) return;
    try {
      await queue(makeTaskChange(target.id, { op: 'update', add: plan.add }));
      if (plan.from) await queue(makeTaskChange(plan.from.task.id, { op: 'update', remove: plan.from.ids }));
    } catch (error) { fail(error); return; }
    notify(`Связано с задачей «${target.title}»`, { label: 'Вернуть', run: async () => {
      try {
        await queue(makeTaskChange(target.id, { op: 'update', remove: plan.add }));
        if (plan.from) await queue(makeTaskChange(plan.from.task.id, { op: 'update', add: plan.from.ids }));
      } catch (error) { fail(error); }
    } });
  }
  // One task of the chat (the head's first by default, or one of the spread list): the chat comes out of it.
  async function unlinkTask(conversation, target) {
    const change = target && unlinkPartyChange(target, conversation);
    if (!change) { if (target) notify(`Чат не связан с «${target.title}»`); return; }
    await writeUndoable(target, change, `Связь с задачей «${target.title}» снята`);
  }
  const headTask = (conversation) => chatTasks(conversation, tasks())[0] ?? null;
  const unlink = (conversation) => unlinkTask(conversation, headTask(conversation));
  const chooseLink = (conversation) => {
    const current = headTask(conversation);
    openTaskLink({ conversation, tasks, current: current && { id: current.id, title: current.title },
      pick: (target) => link(conversation, target), unlink: () => unlink(conversation) });
  };

  // The tiles in place of the swiped one.
  const choose = (row, conversation) => snoozeTiles(row, { config: config(), on: {
    snooze: (until) => snooze(conversation, until), archive: () => archive(conversation) } });

  // Adds both swipes and the long press to a tile; the tiles that replace it do neither.
  const decorate = (row, conversation) => {
    const choosing = (event) => Boolean(event.target.closest?.('.conv-choices, .conv-remind, .conv-tasks') || row.classList.contains('choosing'));
    swipe(row, { right: 'task', left: 'archive', skip: choosing,
      labels: { right: { icon: 'task', text: 'Задача' }, left: { icon: 'archive', text: 'В архив' } }, onRight: () => task(conversation), onLeft: () => archive(conversation) });
    hold(row, () => choose(row, conversation), { skip: choosing });
  };

  // An archive tile: either swipe brings it back to the queue.
  const back = { icon: '↩', text: 'В очередь' };
  const decorateArchived = (row, conversation) => swipe(row, { right: 'back', left: 'back', labels: { right: back, left: back },
    skip: (event) => Boolean(event.target.closest?.('.conv-tasks')),
    onRight: () => reopen(conversation), onLeft: () => reopen(conversation) });

  // The acts of the AI's open decisions (archivesheet.js), for «Ждут решения ИИ» in Задачи too.
  const acts = decisionActs({ queue, notify });
  return { decorate, decorateArchived, archive, snooze, requeue, newTask, link, unlink, unlinkTask, chooseLink, remind: choose, acts, openTask, done };
}
