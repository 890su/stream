// The composer: text, voice, files and modes (reply, edit, continue) of the next message; the row above it — the
// «связь» button with its window (linkwindow.js), the chosen conversation or task (linkstate.js), the recipient
// (recipients.js), tags (tagrow.js).
import { createMailSubject } from './mailsubject.js';
import { makeEntry, makeCorrection, makeTaskChange } from './shared.js';
import { snippet, chatOf } from './projection.js';
import { enqueue, synchronize } from './outbox.js';
import { createRecorder, formatDuration } from './voice.js';
import { createTagRow, leadButtons } from './tagrow.js';
import { sendToChats, outgoingChats, idsForTask } from './outsend.js';
import { openRecipientSheet } from './recipientsheet.js';
import { createRecipients } from './recipients.js';
import { createDraftFiles } from './draftfiles.js';
import { createLinkState } from './linkstate.js';
import { setupLinkWindow } from './linkwindow.js';
import { backStack } from './backclose.js';
import { conceal, toggleHidden } from './motion.js';
import { setupRichInput } from './richinput.js';
import { setupSendControl, askSendTime } from './composeractions.js';
import { forwardMessage } from './forward.js';
import { asComment, asClientReply } from './given.js';
import { clientMode } from './clientplate.js';
import { writeActions, writeButtons, writeHint } from './quickwrite.js';

const $ = (selector) => document.querySelector(selector);

// `recipientList()` — while a task card is open, the people to choose from by a long press on «Отправить» (details.js).
// `prepare(entry)` — looks over every entry before it is queued (a task given by someone else, given.js); `commentTo(taskId)` — what is
// written in this task is a comment its people see. `chosenTask()` — the task the input writes to when nobody is chosen: the open one, or
// the one beside its list; words for it are a subtask, work done or a note (owner, 2026-12-24) — three icons instead of «Отправить»,
// `writeTask(id, task, text)` → saved.
export function setupComposer(config, { prepare = (entry) => entry, commentTo = () => false, chosenTask = () => null, cardTask = () => null, writeTask = async () => false, notify, onSent, onNote = () => {}, getViews, linkContext, recipientList = () => null, intent = () => 'note', createTask = async () => false, noteRefs = () => null, contextTags = () => [], noteTask = () => null }) {
  const form = $('#composer');
  // Keep the mobile keyboard/layout stable until a toolbar click opens its target.
  for (const button of form.querySelectorAll('button')) button.addEventListener('pointerdown', (event) => event.preventDefault());
  const text = $('#message');
  const rich = setupRichInput(text, config.composer);
  let createMenu = () => {};
  let sendAt = null;
  const action = $('#action-button');
  // The subject of a new letter, over the input while a mailbox is chosen (mailsubject.js, CONCEPT.md §8.5).
  const mailSubject = createMailSubject(text.parentElement, text); // on top of the text, in its field
  const linkButton = $('#link-button');
  const attachButton = $('#attach-button');
  const linkPanel = $('#link-panel');
  const attachMenu = $('#attach-menu');
  const recordingBar = $('#recording-bar');
  const inputs = { camera: $('#camera-input'), gallery: $('#gallery-input'), file: $('#file-input') };
  inputs.file.accept = config.mime_types.join(',');

  const recorder = createRecorder(config);
  // While a case is open in the details panel, every new message continues its latest message (details.js).
  let topic = null; // { last: () => view | null, task (an open task card's id) }
  // While messages are selected (select.js) the tag row acts on the selection: link, unlink, tags.
  let selection = null; // { link(), unlink(), toggleTag(tag), stateOf(tag) }
  // Chips before the tags: link / unlink for a selection; else the conversation or task chosen in «связь» and the
  // recipient — unless it is the one chosen in an open conversation's line of interlocutors (peoplerow.js).
  const lead = () => (selection ? leadButtons({ selection })
    : [link.chip(), chatDefault && recipients.selected()?.key === chatDefault.key ? null : recipients.chip()].filter(Boolean));
  // The connection of the draft: the explicit "continue" mode, a conversation chosen in the window, or the topic.
  const continuation = () => (mode?.type === 'continue' ? { target: mode.view.id, on: true }
    : link.continuation() ?? (topic?.last() ? { target: topic.last().id, on: true } : undefined));
  // After a message is queued: into the task chosen in «связь»; in an open task card a message that continues nothing
  // of it (the first comment) and every entry of a broadcast are added to the task itself (outsend.js idsForTask).
  // `continued` — the continuation the entries were made with.
  const inTask = () => topic?.task ?? chosenTask()?.id ?? null;
  async function sent(entry, continued) {
    await link.sent(entry);
    const all = [entry].flat().map((item) => item.event.id);
    const ids = topic?.chatNote?.() ? all : idsForTask(all, continued); // a note into the chat shown in a task belongs to both
    if (inTask() && ids.length) await queue(makeTaskChange(inTask(), { op: 'update', add: ids }));
  }
  // A note that went nowhere — not into a chat, a task or a reply (CONCEPT.md §2.13).
  const freeNote = (entry, continued) => { if (!continued && !entry.event.reply_to && !inTask()) onNote(entry.event); };
  let linkWindow = null;
  let routeChanged;
  const rowChanged = () => { routeChanged?.(recipients.selected()); tagRow.render(); updateAction(); linkWindow?.refresh(); paintPlaceholder(); };
  const tagRow = createTagRow({
    dictionary: config.tagging, getViews, lead,
    override: () => selection && { click: (tag) => selection.toggleTag(tag), stateOf: (tag) => selection.stateOf(tag) },
    onChange: () => linkWindow?.refresh(),
  });
  // «кому»: no recipient — a note to myself (CONCEPT.md §2.9).
  const recipients = createRecipients({ getViews, notify, queue: (entry) => queue(entry), onChange: rowChanged });
  // A recipient the owner picks in «связь» (a contact, a conversation's chat) is told to an open task card (cardpick.js).
  let onPick = null;
  const picking = { ...recipients, choose: (item) => { recipients.choose(item); if (item) onPick?.(item); } };
  const link = createLinkState({ conversation: (key) => linkContext().conversations.find((item) => item.key === key), recipients: picking, queue: (entry) => queue(entry), onChange: rowChanged });
  linkWindow = setupLinkWindow({ tagRow, recipients: picking, context: linkContext, attached: link.attached, attach: link.attach, notify, close: () => togglePanel(linkPanel, linkButton, false) });
  const draftFiles = createDraftFiles(config, { notify, onChange: () => updateAction() });
  let pendingVoice; // a finished recording that could not be queued yet
  let locked = false;
  let busy = false;
  let mode = null; // null, or { type: 'reply' | 'edit' | 'continue', view }
  // While one messenger chat is shown (chat bar), that chat is the default recipient (CONCEPT.md §8.2).
  let chatDefault = null;
  let many = []; // several chats chosen on a task card: «Отправить» sends one entry to each (outsend.js)
  // What the input says: whom the reply goes to (`hint`), the chat or task it is a comment of (`enterTopic`), else
  // «Сообщение» for a recipient and «Заметка» when what is typed stays with me (CONCEPT.md §2.13).
  let topicText = null;
  let hintText = null;
  function paintPlaceholder() {
    text.placeholder = hintText ?? topicText ?? (chosenTask() && !outgoingChats(recipients.selected(), many).length ? writeHint(chosenTask()) : null) ?? (recipients.selected() || many.length > 1 || mode?.type === 'reply' ? 'Сообщение' : intent() === 'task' ? 'Новая задача' : 'Заметка');
  }

  const hasDraft = () => Boolean(text.value.trim() || draftFiles.list().length);
  // The channel «Задачи» chosen (a person of the tasks app, taskchat.js): what is written is a comment in the route's task (the line over
  // the input names it, another is chosen there). Its people see it; nothing goes out.
  const taskChat = () => { const chats = outgoingChats(recipients.selected(), many); return chats.length === 1 && chats[0].account === 'tasks' ? chats[0].task : null; };
  // What «Заметка» and «Задача» take with them: the typed words (an edit of a sent message is not a new text).
  const draftText = () => (mode?.type === 'edit' ? '' : text.value.trim());

  // The three icons under the input: words alone for an open task of mine to write in — not an edit, an answer, a file or a voice.
  const writeHost = document.createElement('div');
  writeHost.className = 'write-host';
  writeHost.hidden = true;
  form.before(writeHost); // over the input: under it stand the sections (owner, 2026-12-24)
  const open = (task) => (task && !['done', 'cancelled'].includes(task.status) && !task.filed ? task : null);
  const words = () => !mode && text.value.trim() && !draftFiles.list().length && !recorder.active() && !pendingVoice;
  const toChat = () => outgoingChats(recipients.selected(), many).length > 0;
  // Words for the task itself (no one to send them to): Enter makes the first of the three.
  const writing = () => (words() && !toChat() ? open(chosenTask()) : null);
  // The three over the input of an open task even while a person is chosen (owner, 2026-12-24): «Отправить» sends to them, an icon or the
  // long press on «Отправить» writes to the task instead (`writeAs`).
  const writable = () => (words() ? open(chosenTask() ?? cardTask()) : null);
  let drawnFor = '';
  function drawWriting() {
    const task = writable();
    const key = task ? `${task.id}|${writeActions(task).length}|${task.share ? JSON.stringify(task.share) : ''}` : '';
    if (key !== drawnFor) { drawnFor = key; writeHost.replaceChildren(...(task ? [writeButtons(task, (id) => void writeInto(id))] : [])); }
    writeHost.hidden = !task;
    document.body.classList.toggle('writes-task', Boolean(writing())); // no «Отправить» beside them when they are all there is (composer.css)
    document.body.classList.toggle('task-input', Boolean(inTask()) || intent() === 'task'); // «+» holds the files and the AI
    document.body.classList.toggle('outside-task', !inTask() && !cardTask()); // the project app has no input there (panels.css)
  }
  // `id` — step, work or note (quickwrite.js); a note goes the way of every record: its formatting and tags stay.
  async function writeInto(id) {
    const task = writable();
    if (!task || busy) return;
    if (id === 'client') { await sendDraft({ client: true }); return; } // an answer to the task's client (clientplate.js)
    if (id === 'note' && !toChat()) { await sendDraft({ note: true }); return; } // a person chosen: the comment goes by the writer, not to them
    const words = text.value.trim();
    busy = true;
    try {
      if (await writeTask(id, task, words) && text.value.trim() === words) {
        text.value = ''; autosize(); resetTags(); closePanels();
        document.dispatchEvent(new CustomEvent('composer:sent', { detail: { task: id === 'work' ? task.id : null } }));
      }
    } catch (error) { notify(`Не сохранено. ${error.message}`); }
    finally { busy = false; updateAction(); }
  }

  function updateAction() {
    drawWriting();
    mailSubject.show(outgoingChats(recipients.selected(), many));
    const send = hasDraft() || recorder.active() || pendingVoice || mode?.type === 'edit' ;
    action.dataset.mode = send ? 'send' : 'create';
    action.setAttribute('aria-label', recorder.active() ? 'Отправить голосовое' : send ? (intent() === 'task' && !outgoingChats(recipients.selected(), many).length ? 'Создать задачу' : 'Отправить') : 'Создать');
    action.classList.toggle('recording', recorder.active());
    document.body.classList.toggle('has-draft', Boolean(draftText())); // «+» stays while there are words to take along
  }

  function autosize() {
    text.style.height = 'auto';
    const line = parseFloat(getComputedStyle(text).lineHeight) || 22;
    const padding = parseFloat(getComputedStyle(text).paddingTop) + parseFloat(getComputedStyle(text).paddingBottom);
    const lines = Math.max(1, Math.round((text.scrollHeight - padding) / line));
    $('#expand-button').hidden = lines < config.composer.expand_lines;
    text.style.height = `${Math.min(text.scrollHeight, line * config.composer.max_lines + padding)}px`;
  }

  // The system back closes an open panel (backclose.js); closing it otherwise takes its history entry back.
  const released = new Map(); // panel -> release of its history entry
  function togglePanel(panel, button, open = panel.hidden) {
    for (const [other, otherButton] of [[linkPanel, linkButton], [attachMenu, attachButton]]) {
      if (other !== panel) { conceal(other); released.get(other)?.(); released.delete(other); }
      otherButton.setAttribute('aria-expanded', 'false');
    }
    if (open && panel.hidden && backStack) released.set(panel, backStack.opened(() => { released.delete(panel); togglePanel(panel, button, false); }));
    if (!open) { released.get(panel)?.(); released.delete(panel); }
    if (open && panel === linkPanel) linkWindow.reset();
    toggleHidden(panel, !open);
    if (open && panel === linkPanel) linkWindow.render();
    button.setAttribute('aria-expanded', String(open));
  }
  const closePanels = () => togglePanel(linkPanel, linkButton, false);

  // A fresh draft: tags start from suggestions again (edit mode starts from the message's own tags).
  function resetTags(initial = []) { tagRow.reset(initial); tagRow.update(text.value); }

  async function queue(given) {
    const entry = prepare(given);
    if (!entry) return;
    await enqueue(entry);
    onSent();
    synchronize().catch((error) => notify(error.message));
  }

  const contextBar = $('#context-bar');

  function setMode(next) {
    const leavingEdit = mode?.type === 'edit';
    mode = next;
    toggleHidden(contextBar, !mode);
    contextBar.classList.toggle('reply', mode?.type === 'reply');
    contextBar.classList.toggle('edit', mode?.type === 'edit');
    contextBar.classList.toggle('continue', mode?.type === 'continue');
    // Photos and files are not edited; an edit is not sent anywhere.
    attachButton.hidden = mode?.type === 'edit';
    recipients.enable(mode?.type !== 'edit');
    if (mode) {
      $('#context-title').textContent = { edit: 'Редактирование', reply: 'Ответ', continue: 'Продолжение' }[mode.type];
      $('#context-snippet').textContent = snippet(mode.view);
    }
    if (mode?.type === 'edit') {
      if (mode.view.richText) rich.load(mode.view.richText); else text.value = mode.view.text;
      draftFiles.clear();
      resetTags(mode.view.tags);
    } else if (leavingEdit) { text.value = ''; resetTags(); } else resetTags(tagRow.active());
    autosize(); draftFiles.render();
    if (mode) text.focus();
    updateAction();
    paintPlaceholder();
  }

  // Sending to a recipient is the confirmation (class C, CONCEPT.md §8.2); the checks and entries — outsend.js.
  // Several chosen chats (`chooseMany`) get one entry each, as one broadcast.
  async function sendOutbound(chats) {
    const continued = continuation();
    const target = continued && getViews().find((item) => item.id === continued.target);
    const view = mode?.type === 'reply' ? mode.view : undefined;
    const entries = await sendToChats(chats, { text: text.value.trim(), files: draftFiles.list().length, tags: tagRow.active(), tagging: tagRow.tagging(),
      continuation: continued, continuedChat: target ? chatOf(target.event)?.key : null, replyView: view, config, recipients, notify, queue, sendAt, richText: rich.document(), subject: mailSubject.value() });
    if (!entries.length) { sendAt = null; return; }
    mailSubject.clear();
    text.value = ''; sendAt = null; document.dispatchEvent(new Event('composer:sent'));
    if (mode) setMode(null);
    await sent(entries, continued);
    recipients.reset(chatDefault);
    autosize(); resetTags(); closePanels();
  }

  async function sendEdit() {
    const { view } = mode;
    const message = text.value.trim();
    const tags = tagRow.active();
    const sameTags = [...tags].sort().join(' ') === [...view.tags].sort().join(' ');
    if (message === view.text.trim() && sameTags && JSON.stringify(rich.document()) === JSON.stringify(view.richText ?? undefined)) { setMode(null); return; }
    if (!message && view.event.kind === 'text') { notify('Текст не может быть пустым. Чтобы убрать сообщение, удалите его'); return; }
    await queue(makeCorrection(view.id, 'edit', { text: message, tags, richText: rich.document() }));
    setMode(null);
  }

  async function sendDraft({ note = false, client = false } = {}) {
    if (busy) return;
    if (!note && !client && writing()) { await writeInto(writeActions(writing())[0].id); return; } // Enter
    if (mode?.type === 'edit') {
      busy = true;
      try { await sendEdit(); } catch (error) { notify(`Правка не сохранена. ${error.message}`); }
      finally { busy = false; updateAction(); }
      return;
    }
    const chats = outgoingChats(recipients.selected(), many);
    if (chats.length && !taskChat()) {
      busy = true;
      try { await sendOutbound(chats); } catch (error) { notify(`Сообщение не сохранено. ${error.message}`); }
      finally { busy = false; updateAction(); }
      return;
    }
    if (!hasDraft()) return;
    if (intent() === 'task' && !inTask() && !mode) {
      busy = true;
      try {
        if (await createTask({ text: text.value.trim(), files: draftFiles.list(), tags: tagRow.active(), richText: rich.document() })) {
          text.value = ''; draftFiles.clear(); autosize(); resetTags(); document.dispatchEvent(new Event('composer:sent'));
        }
      } catch (error) { notify(`Задача не сохранена. ${error.message}`); }
      finally { busy = false; updateAction(); }
      return;
    }
    // The client's tile chosen (clientplate.js): only words go to the client; a file is not turned into a comment behind the person's back.
    if (!client && clientMode(chosenTask()) && draftFiles.list().length) { notify('Клиенту отсюда уходит только текст. Файл — комментарием: выберите «Владелец»'); return; }
    if (client && !inTask()) { notify('Откройте задачу, чтобы ответить клиенту'); return; }
    const comment = client ? inTask() : taskChat() ?? (inTask() && commentTo(inTask()) ? inTask() : null); // an answer to the client is a record of the task too
    busy = true;
    const message = text.value.trim();
    const attached = draftFiles.list();
    const kind = !attached.length ? 'text' : attached.every((file) => file.type.startsWith('image/')) ? 'photo' : 'file';
    try {
      const continued = comment ? undefined : continuation();
      // Where it was written (notes.js isComment): a chat it continues or answers, a task, else «Заметки».
      const writtenIn = topic?.chatNote?.() || (!inTask() && (continued || mode?.type === 'reply')) ? 'chat' : inTask() ? 'task' : 'note';
      const made = await makeEntry({ kind, text: message, files: attached, writtenIn, tags: [...new Set([...tagRow.active(), ...contextTags()])], tagging: tagRow.tagging(), continuation: continued,
        replyTo: mode?.type === 'reply' ? mode.view.id : undefined, richText: rich.document() });
      const entry = client && comment ? asClientReply(made, comment) : comment ? asComment(made, comment) : made;
      await queue(entry);
      const refs = !comment && !continued && !inTask() ? noteRefs() : null;
      if (refs) await queue(makeCorrection(entry.event.id, 'refs', refs));
      const noteTaskId = !comment && !continued && !inTask() ? noteTask() : null;
      if (noteTaskId) await queue(makeTaskChange(noteTaskId, { op: 'update', add: [entry.event.id] }));
      // `comment` — a record of the open task that went to no chat (its «Процесс», CONCEPT.md §2.14): workswire.js may read it into work lines.
      const toTask = !outgoingChats(recipients.selected(), many).length && mode?.type !== 'reply' ? inTask() : null;
      text.value = ''; draftFiles.clear(); document.dispatchEvent(new CustomEvent('composer:sent', { detail: { id: entry.event.id, text: note ? '' : message, task: toTask } }));
      if (mode) setMode(null);
      if (!comment) { await sent(entry, continued); freeNote(entry, continued); }
      autosize(); resetTags(); closePanels();
    } catch (error) { notify(`Сообщение не сохранено. ${error.message}`); }
    finally { busy = false; updateAction(); }
  }

  async function queueVoice(recording) {
    pendingVoice = recording;
    if (clientMode(chosenTask())) notify('Голосовое — комментарием в задаче: клиенту отсюда уходит только текст'); // said, not hidden
    try {
      const replyTo = mode?.type === 'reply' ? mode.view.id : undefined;
      const comment = taskChat() ?? (inTask() && !outgoingChats(recipients.selected(), many).length && commentTo(inTask()) ? inTask() : null);
      const continued = comment ? undefined : continuation();
      const writtenIn = topic?.chatNote?.() || (!inTask() && (continued || replyTo)) ? 'chat' : inTask() ? 'task' : 'note';
      const made = await makeEntry({ kind: 'voice', files: [recording.blob], duration: recording.duration, writtenIn, tags: tagRow.active(), tagging: tagRow.tagging(), continuation: continued, replyTo });
      const entry = comment ? asComment(made, comment) : made;
      await queue(entry);
      pendingVoice = undefined;
      if (!comment) { await sent(entry, continued); freeNote(entry, continued); }
      if (mode?.type === 'reply' || mode?.type === 'continue') setMode(null);
      resetTags();
    } catch (error) { notify(`Голосовое ждёт сохранения, нажмите «Отправить» ещё раз. ${error.message}`); }
    updateAction();
  }

  function showRecording(on) {
    recordingBar.hidden = !on;
    text.hidden = on; attachButton.hidden = on || mode?.type === 'edit';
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
    locked = false;
    const recording = await recorder.stop(keep);
    showRecording(false);
    if (recording) await queueVoice(recording);
  }

  setupSendControl({ button: action, config: config.composer, hasDraft: () => hasDraft() || recorder.active() || pendingVoice || mode?.type === 'edit',
    send: () => recorder.active() ? finishRecording(true) : pendingVoice ? queueVoice(pendingVoice) : sendDraft(), menu: () => createMenu() });
  $('#voice-button').onclick = () => recorder.active() ? finishRecording(true) : startRecording();
  $('#rec-cancel').onclick = () => finishRecording(false);
  // Cancelling a reply to a chat also takes back the recipient the reply chose.
  const cancelMode = () => {
    const replied = mode?.type === 'reply' && chatOf(mode.view.event);
    setMode(null);
    if (replied && recipients.selected()?.key === replied.key) recipients.reset(chatDefault);
  };
  $('#context-cancel').onclick = cancelMode;
  // A keyboard sends (owner, 2026-12-02): Ctrl or ⌘ + Enter anywhere; plain Enter where there is a real keyboard
  // (a mouse pointer — not a phone, where Enter stays a new line); Shift + Enter is always a new line. Nothing to send — nothing happens.
  const typesLines = () => !matchMedia('(pointer: fine)').matches;
  text.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mode) { cancelMode(); return; }
    if (event.key !== 'Enter' || event.isComposing || event.shiftKey || event.altKey) return;
    const withControl = event.ctrlKey || event.metaKey;
    if (!withControl && (typesLines() || text.closest('.expanded-editor'))) return;
    event.preventDefault();
    if (action.dataset.mode === 'send') sendDraft();
  });

  text.addEventListener('input', () => { autosize(); updateAction(); tagRow.update(text.value); });
  text.addEventListener('focus', closePanels); // the keyboard replaces open panels
  form.addEventListener('submit', (event) => { event.preventDefault(); sendDraft(); });
  linkButton.onclick = () => togglePanel(linkPanel, linkButton);
  attachButton.onclick = () => togglePanel(attachMenu, attachButton);
  for (const button of attachMenu.querySelectorAll('[data-attach]')) {
    button.onclick = () => { togglePanel(attachMenu, attachButton, false); inputs[button.dataset.attach].click(); };
  }
  for (const input of Object.values(inputs)) {
    input.addEventListener('change', () => { draftFiles.accept(Array.from(input.files)); input.value = ''; text.focus(); });
  }
  window.addEventListener('beforeunload', (event) => {
    if (recorder.active() || pendingVoice || hasDraft()) { event.preventDefault(); event.returnValue = ''; }
  });

  resetTags();
  paintPlaceholder();
  return {
    // A word to one chat from a task's view on a computer (panelinput.js): it continues that chat and goes into the task.
    sendTo: async (chat, words, { continuation, taskId } = {}) => {
      const entries = await sendToChats([chat], { text: words, continuation, continuedChat: continuation ? chat.key : null, config, recipients, notify, queue });
      if (entries.length && taskId) await queue(makeTaskChange(taskId, { op: 'update', add: entries.map((entry) => entry.event.id) }));
      return entries.length > 0;
    },
    forward: (view, chat, taskId, feedback) => forwardMessage(view, chat, { taskId, config, recipients, queue, notify: (text) => { notify(text); feedback?.(text); } }),
    rich: () => rich,
    refreshContext: () => { paintPlaceholder(); updateAction(); },
    creationMenu: (open) => { createMenu = open; },
    // The task the words may go into instead (the long press on «Отправить», app.js): null — none.
    writableTask: () => writable(),
    writeAs: (id) => writeInto(id),
    canSchedule: () => Boolean(outgoingChats(recipients.selected(), many).length && draftText() && !draftFiles.list().length && mode?.type !== 'edit'),
    schedule: () => {
      if (!outgoingChats(recipients.selected(), many).length || !draftText()) { notify('Выберите беседу и напишите сообщение'); return; }
      const snapshot = () => JSON.stringify([text.value, rich.document(), outgoingChats(recipients.selected(), many)]);
      const before = snapshot();
      askSendTime({ notify, onPick: async (at) => { if (snapshot() !== before) { notify('Черновик изменился — выберите время снова'); return; } sendAt = at; await sendDraft(); } });
    },
    chooseRecipients: () => { const options = recipientList(); if (options?.length) openRecipientSheet(options, (option) => { if (option.choose() !== false) sendDraft(); }); },
    hasRecipients: () => Boolean(recipientList()?.length),
    refreshTags: () => tagRow.update(text.value),
    selectionTags: (state) => { selection = state; tagRow.update(selection ? '' : text.value); },
    busy: () => recorder.active() || Boolean(pendingVoice) || hasDraft() || Boolean(mode),
    loadRecipients: () => recipients.load(),
    pinned: () => recipients.items().filter((item) => item.pinned), // «Избранные» of the left panel
    knownRecipients: recipients.known,
    recipientLookups: recipients.lookups,
    // A reply to a messenger message chooses its chat as the recipient; another can be chosen in the link window.
    choose: (chat) => recipients.choose(chat), // a recipient chosen from outside (the long-press list)
    // `quote` — a part of the message chosen by a second long press (textselect.js): it heads the answer «…» and stands over the input.
    reply: (view, quote = '') => {
      setMode({ type: 'reply', view });
      const chat = chatOf(view.event); if (chat) recipients.choose(chat);
      if (!quote) return;
      $('#context-snippet').textContent = `«${quote}»`;
      text.value = `«${quote}»\n${text.value.trim()}`; autosize(); updateAction();
      text.focus(); // the caret after the quote, where the answer goes
      const end = document.createRange(); end.selectNodeContents(text); end.collapse(false);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(end);
    },
    chat: (chat) => { chatDefault = chat; recipients.reset(chat); },
    // Two or more chats: one message to each as a broadcast; none or one — back to the single recipient.
    chooseMany: (chats) => { many = chats.length > 1 ? [...chats] : []; updateAction(); paintPlaceholder(); },
    // The card moved to several people: a quote of one person's message does not go to all of them.
    dropReply: () => { if (mode?.type === 'reply') setMode(null); },
    // The card no longer gives a default recipient; the one the owner picked stays until sent or taken back.
    dropDefault: () => { chatDefault = null; },
    onRoute: (fn) => { routeChanged = fn; },
    replying: () => mode?.type === 'reply' ? chatOf(mode.view.event) : null,
    onRecipient: (fn) => { onPick = fn; },
    recipient: () => recipients.selected(),
    // A draft the AI wrote (taskdraft.js) waits in the input, never sent: only into an empty input, and taken out again
    // when it is still as it was.
    prefill: (value) => {
      if (text.value.trim() || mode || draftFiles.list().length) return false;
      text.value = value; autosize(); tagRow.update(text.value); updateAction();
      return true;
    },
    // ✨ «Подсказать ответ» and «Перевести» (magic.js): what is typed goes to the AI, what comes back replaces it.
    typed: () => text.value,
    draftText,
    draftTags: () => tagRow.active(),
    // The words went into a note or a task: the input empties if it still holds them (files stay).
    taken: (value) => { if (value && draftText() === value) { text.value = ''; autosize(); resetTags(); updateAction(); document.dispatchEvent(new Event('composer:sent')); } },
    closePanels,
    replaceText: (value) => { text.value = value; autosize(); tagRow.update(text.value); updateAction(); text.focus(); },
    unfill: (value) => { if (text.value === value) { text.value = ''; autosize(); tagRow.update(''); updateAction(); } },
    topic: () => topic,
    proceed: (view) => setMode({ type: 'continue', view }),
    edit: (view) => setMode({ type: 'edit', view }),
    enterTopic: (state, placeholder = 'Сообщение в тему') => { topic = state; topicText = placeholder; hintText = null; resetTags(tagRow.active()); paintPlaceholder(); },
    leaveTopic: () => { topic = null; topicText = null; hintText = null; resetTags(tagRow.active()); paintPlaceholder(); },
    hint: (value) => { hintText = value; paintPlaceholder(); },
    queue,
    attach: (next) => link.attach(next),
    record: () => { locked = true; return startRecording(); },
    focus: () => text.focus(),
    // On a computer (a mouse pointer) entering a conversation puts the cursor in the input; a phone keeps its keyboard down.
    focusOnDesktop: () => { if (matchMedia('(pointer: fine)').matches && !text.disabled) text.focus({ preventScroll: true }); },
    openAttach: () => togglePanel(attachMenu, attachButton, true),
  };
}

