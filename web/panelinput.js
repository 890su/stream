// The input of a task's view on a computer (owner, 2026-12-24, docs/plans/2026-12-24-desktop-task-tabs-prototype): «Подробности» and
// «Ход работы» write a subtask, work done or a note (quickwrite.js); «Чаты» — to the person shown, through their chat, added to the
// task; with their tile switched off — a note in that chat and in the task (CONCEPT.md §5, §2.13 `written_in: chat`).
import { writeRow } from './quickwrite.js';
import { sideChatInput } from './sidetabs.js';
import { draftOf, noteEntries } from './notes.js';
import { isOpen } from './taskfold.js';
import { accountTitle } from './tgbubble.js';
import { cutOpen, setCut } from './taskcut.js';

// deps: { feed, composer, notify, writer() }; → (redraw) → (task, tab, talk) → the input's node or null.
export function panelInputs({ feed, composer, notify, writer }) {
  async function send(task, talk, text) {
    const last = talk.conversation?.views?.filter((view) => !view.deleted).at(-1) ?? null;
    try {
      if (talk.off || !talk.chat) {
        const chat = talk.conversation && last ? { key: talk.conversation.key, last: last.id } : null;
        for (const entry of await noteEntries({ ...draftOf(null), text, chat, tasks: [task.id] }, null, undefined, { comment: 'chat' })) await composer.queue(entry);
        return true;
      }
      return await composer.sendTo(talk.chat, text, { continuation: last ? { target: last.id, on: true } : undefined, taskId: task.id });
    } catch (error) { notify(`Не сохранено. ${error.message}`); return false; }
  }
  return (redraw) => (task, tab, talk) => {
    // The field taken folds the details up (taskcut.js): the conversation or «Ход работы» is what is written to.
    const fold = () => { if (cutOpen(task.id)) { setCut(task.id, false); redraw(); } };
    if (tab === 'chats') {
      if (!talk) return null;
      return sideChatInput(task, { off: talk.off || !talk.chat, name: talk.name, channel: talk.chat ? accountTitle(talk.chat.account) : '' }, (text) => send(task, talk, text),
        { writer: task.filed ? null : writer(), onFocus: fold });
    }
    if (!isOpen(task) || task.filed || !writer()) return null;
    const row = writeRow(() => feed.task(task.id) ?? task, writer(), { onWriting: () => {}, onSaved: () => redraw() });
    row.input.addEventListener('focus', fold);
    row.input.addEventListener('input', fold);
    row.node.classList.add('side-input');
    queueMicrotask(row.shape); // the icons only once there are words
    return row.node;
  };
}
