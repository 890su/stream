// Sending the composer's draft (composer.js): words into a chosen task (quickwrite.js), a message to the chosen chats
// (outsend.js), an edit of a sent message, a note, a new task, a comment in a task or an answer to its client. A part of
// composer.js: `c` holds what is shared, `state` — what the draft is in.
import { makeEntry, makeCorrection, makeTaskChange } from './shared.js';
import { chatOf } from './projection.js';
import { sendToChats, outgoingChats } from './outsend.js';
import { asComment, asClientReply } from './given.js';
import { clientMode } from './clientplate.js';
import { writeActions } from './quickwrite.js';

export function setupSending(c, state) {
  const { text, rich, config, notify, recipients, draftFiles, tagRow, mailSubject, getViews, queue, sent, freeNote, setMode, resetTags, autosize,
    closePanels, updateAction, continuation, inTask, taskChat, hasDraft, writing, writable, toChat, writeTask, createTask, commentTo, intent,
    contextTags, noteRefs, noteTask, chosenTask } = c;
  // `id` — step, work or note (quickwrite.js); a note goes the way of every record: its formatting and tags stay.
  async function writeInto(id) {
    const task = writable();
    if (!task || state.busy) return;
    if (id === 'client') { await sendDraft({ client: true }); return; } // an answer to the task's client (clientplate.js)
    if (id === 'note' && !toChat()) { await sendDraft({ note: true }); return; } // a person chosen: the comment goes by the writer, not to them
    const words = text.value.trim();
    state.busy = true;
    try {
      if (await writeTask(id, task, words) && text.value.trim() === words) {
        text.value = ''; autosize(); resetTags(); closePanels();
        document.dispatchEvent(new CustomEvent('composer:sent', { detail: { task: id === 'work' ? task.id : null } }));
      }
    } catch (error) { notify(`Не сохранено. ${error.message}`); }
    finally { state.busy = false; updateAction(); }
  }

  // Sending to a recipient is the confirmation (class C, CONCEPT.md §8.2); the checks and entries — outsend.js.
  // Several chosen chats (`chooseMany`) get one entry each, as one broadcast.
  async function sendOutbound(chats) {
    const continued = continuation();
    const target = continued && getViews().find((item) => item.id === continued.target);
    const view = state.mode?.type === 'reply' ? state.mode.view : undefined;
    const entries = await sendToChats(chats, { text: text.value.trim(), files: draftFiles.list().length, tags: tagRow.active(), tagging: tagRow.tagging(),
      continuation: continued, continuedChat: target ? chatOf(target.event)?.key : null, replyView: view, config, recipients, notify, queue, sendAt: state.sendAt, richText: rich.document(), subject: mailSubject.value() });
    if (!entries.length) { state.sendAt = null; return; }
    mailSubject.clear();
    text.value = ''; state.sendAt = null; document.dispatchEvent(new Event('composer:sent'));
    if (state.mode) setMode(null);
    await sent(entries, continued);
    recipients.reset(state.chatDefault);
    autosize(); resetTags(); closePanels();
  }

  async function sendEdit() {
    const { view } = state.mode;
    const message = text.value.trim();
    const tags = tagRow.active();
    const sameTags = [...tags].sort().join(' ') === [...view.tags].sort().join(' ');
    if (message === view.text.trim() && sameTags && JSON.stringify(rich.document()) === JSON.stringify(view.richText ?? undefined)) { setMode(null); return; }
    if (!message && view.event.kind === 'text') { notify('Текст не может быть пустым. Чтобы убрать сообщение, удалите его'); return; }
    await queue(makeCorrection(view.id, 'edit', { text: message, tags, richText: rich.document() }));
    setMode(null);
  }

  async function sendDraft({ note = false, client = false } = {}) {
    if (state.busy) return;
    if (!note && !client && writing()) { await writeInto(writeActions(writing())[0].id); return; } // Enter
    if (state.mode?.type === 'edit') {
      state.busy = true;
      try { await sendEdit(); } catch (error) { notify(`Правка не сохранена. ${error.message}`); }
      finally { state.busy = false; updateAction(); }
      return;
    }
    const chats = outgoingChats(recipients.selected(), state.many);
    if (chats.length && !taskChat()) {
      state.busy = true;
      try { await sendOutbound(chats); } catch (error) { notify(`Сообщение не сохранено. ${error.message}`); }
      finally { state.busy = false; updateAction(); }
      return;
    }
    if (!hasDraft()) return;
    if (intent() === 'task' && !inTask() && !state.mode) {
      state.busy = true;
      try {
        if (await createTask({ text: text.value.trim(), files: draftFiles.list(), tags: tagRow.active(), richText: rich.document() })) {
          text.value = ''; draftFiles.clear(); autosize(); resetTags(); document.dispatchEvent(new Event('composer:sent'));
        }
      } catch (error) { notify(`Задача не сохранена. ${error.message}`); }
      finally { state.busy = false; updateAction(); }
      return;
    }
    // The client's tile chosen (clientplate.js): only words go to the client; a file is not turned into a comment behind the person's back.
    if (!client && clientMode(chosenTask()) && draftFiles.list().length) { notify('Клиенту отсюда уходит только текст. Файл — комментарием: выберите «Владелец»'); return; }
    if (client && !inTask()) { notify('Откройте задачу, чтобы ответить клиенту'); return; }
    const comment = client ? inTask() : taskChat() ?? (inTask() && commentTo(inTask()) ? inTask() : null); // an answer to the client is a record of the task too
    state.busy = true;
    const message = text.value.trim();
    const attached = draftFiles.list();
    const kind = !attached.length ? 'text' : attached.every((file) => file.type.startsWith('image/')) ? 'photo' : 'file';
    try {
      const continued = comment ? undefined : continuation();
      // Where it was written (notes.js isComment): a chat it continues or answers, a task, else «Заметки».
      const writtenIn = state.topic?.chatNote?.() || (!inTask() && (continued || state.mode?.type === 'reply')) ? 'chat' : inTask() ? 'task' : 'note';
      const made = await makeEntry({ kind, text: message, files: attached, writtenIn, tags: [...new Set([...tagRow.active(), ...contextTags()])], tagging: tagRow.tagging(), continuation: continued,
        replyTo: state.mode?.type === 'reply' ? state.mode.view.id : undefined, richText: rich.document() });
      const entry = client && comment ? asClientReply(made, comment) : comment ? asComment(made, comment) : made;
      await queue(entry);
      const refs = !comment && !continued && !inTask() ? noteRefs() : null;
      if (refs) await queue(makeCorrection(entry.event.id, 'refs', refs));
      const noteTaskId = !comment && !continued && !inTask() ? noteTask() : null;
      if (noteTaskId) await queue(makeTaskChange(noteTaskId, { op: 'update', add: [entry.event.id] }));
      // `comment` — a record of the open task that went to no chat (its «Процесс», CONCEPT.md §2.14): workswire.js may read it into work lines.
      const toTask = !outgoingChats(recipients.selected(), state.many).length && state.mode?.type !== 'reply' ? inTask() : null;
      text.value = ''; draftFiles.clear(); document.dispatchEvent(new CustomEvent('composer:sent', { detail: { id: entry.event.id, text: note ? '' : message, task: toTask } }));
      if (state.mode) setMode(null);
      if (!comment) { await sent(entry, continued); freeNote(entry, continued); }
      autosize(); resetTags(); closePanels();
    } catch (error) { notify(`Сообщение не сохранено. ${error.message}`); }
    finally { state.busy = false; updateAction(); }
  }

  return { writeInto, sendDraft };
}
