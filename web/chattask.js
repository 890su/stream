// The selected task of an open chat (owner, 2026-12-30; docs/plans/2026-12-30-chat-section-design.md): the task the head names,
// the right panel shows and a reply or a note of the chat goes into. By default — the task of the chat's latest message; a task
// the owner chose in the head's list, or came with from another chat of that task, stays chosen while it is open and not filed,
// even when other tasks of this chat have newer messages. Pure (tested in node).
import { isOpen } from './taskfold.js';

// `tasks` — the chat's active tasks (chatlinks.js chatTasks): the one holding the latest shown message, else the first.
export function latestTask(conversation, tasks) {
  const at = new Map((conversation?.views ?? []).filter((view) => !view.deleted).map((view, index) => [view.id, index]));
  let best = null;
  let bestAt = -1;
  for (const task of tasks) {
    const last = Math.max(-1, ...(task.messages ?? []).map((id) => at.get(id) ?? -1));
    if (last > bestAt) { best = task; bestAt = last; }
  }
  return best ?? tasks[0] ?? null;
}

const usable = (task) => Boolean(task && isOpen(task) && !task.filed && !task.trashed);

// The chat's tasks with the selected one first. `chatList` — chatTasks of the chat, `all` — every task, `picked` — the id
// chosen (or brought from another chat), may be null.
export function chosenTasks(conversation, chatList, all, picked) {
  const chosen = picked ? chatList.find((task) => task.id === picked) ?? all.find((task) => task.id === picked) : null;
  const first = usable(chosen) ? chosen : latestTask(conversation, chatList);
  return first ? [first, ...chatList.filter((task) => task.id !== first.id)] : [];
}
