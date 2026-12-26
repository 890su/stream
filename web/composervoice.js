// A voice message from the composer (composer.js, voice.js): recording with its bar and time, and the finished recording
// queued as a message, a note or a comment in a task; one that could not be queued waits for «Отправить». A part of
// composer.js: `c` holds what is shared, `state` — what the draft is in.
import { makeEntry } from './shared.js';
import { formatDuration } from './voice.js';
import { outgoingChats } from './outsend.js';
import { asComment } from './given.js';
import { clientMode } from './clientplate.js';

const $ = (selector) => document.querySelector(selector);

export function setupVoice(c, state) {
  const { text, recorder, recordingBar, attachButton, notify, recipients, tagRow, queue, sent, freeNote, setMode, resetTags, closePanels, updateAction,
    continuation, inTask, taskChat, chosenTask, commentTo } = c;

  async function queueVoice(recording) {
    state.pendingVoice = recording;
    if (clientMode(chosenTask())) notify('Голосовое — комментарием в задаче: клиенту отсюда уходит только текст'); // said, not hidden
    try {
      const replyTo = state.mode?.type === 'reply' ? state.mode.view.id : undefined;
      const comment = taskChat() ?? (inTask() && !outgoingChats(recipients.selected(), state.many).length && commentTo(inTask()) ? inTask() : null);
      const continued = comment ? undefined : continuation();
      const writtenIn = state.topic?.chatNote?.() || (!inTask() && (continued || replyTo)) ? 'chat' : inTask() ? 'task' : 'note';
      const made = await makeEntry({ kind: 'voice', files: [recording.blob], duration: recording.duration, writtenIn, tags: tagRow.active(), tagging: tagRow.tagging(), continuation: continued, replyTo });
      const entry = comment ? asComment(made, comment) : made;
      await queue(entry);
      state.pendingVoice = undefined;
      if (!comment) { await sent(entry, continued); freeNote(entry, continued); }
      if (state.mode?.type === 'reply' || state.mode?.type === 'continue') setMode(null);
      resetTags();
    } catch (error) { notify(`Голосовое ждёт сохранения, нажмите «Отправить» ещё раз. ${error.message}`); }
    updateAction();
  }

  function showRecording(on) {
    recordingBar.hidden = !on;
    text.hidden = on; attachButton.hidden = on || state.mode?.type === 'edit';
    if (on) $('#rec-time').textContent = '0:00';
    updateAction();
  }

  async function startRecording() {
    closePanels();
    try {
      await recorder.start({
        onTick: (seconds) => { $('#rec-time').textContent = formatDuration(seconds); },
        onLimit: () => finishRecording(true),
      });
      showRecording(true);
      navigator.vibrate?.(15);
    } catch (error) { notify(error.name === 'NotAllowedError' ? 'Разрешите доступ к микрофону в настройках браузера' : error.message); }
  }

  async function finishRecording(keep) {
    state.locked = false;
    const recording = await recorder.stop(keep);
    showRecording(false);
    if (recording) await queueVoice(recording);
  }

  return { queueVoice, startRecording, finishRecording };
}
