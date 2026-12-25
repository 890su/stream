// Writing to a task from its row (tasksheet.js; owner, 2026-12-24): one field over the action bar. Empty — the bar stands under it; with
// words the bar gives way to three icons: a subtask (Enter), work done — a report line (CONCEPT.md §2.14), a note. The window stays
// open for the next one, and words not sent wait for the task. The main input does the same for a chosen task (composer.js `writing`):
// `writeButtons`, `writeHint`. `writeActions` is pure, tested in node.
import { makeTaskChange } from './shared.js';
import { canHaveSteps } from './family.js';
import { commentsShared, readersOf } from './given.js';
import { clientMode, channelName } from './clientplate.js';
import { setIcon } from './icons.js';
import { has } from './features.js';

const STEP_CHARS = 200;
const drafts = new Map(); // task id → words not sent

// A task of the tasks app shared with others (given, or of a project): not one's own (design 2026-12-25-tasks-app-manager).
const appShared = (task) => !has('own') && Boolean(task?.given);

// What the words may become, the first — by Enter. `seenBy` — who reads the task's comments besides me.
export function writeActions(task, seenBy = []) {
  const step = canHaveSteps(task) ? [{ id: 'step', icon: 'task', label: 'Добавить подзадачу' }] : [];
  // The tasks app (design 2026-12-25): in a shared task a message to its people first, then the report, then a step; one's own — as in Stream.
  // With the client's tile chosen (clientplate.js): the answer to the client first, then a comment of the task.
  if (appShared(task) && clientMode(task)) return [...(task.client.can_reply ? [{ id: 'client', icon: 'chat', label: `Ответить клиенту${channelName(task.client.channel) ? ` через ${channelName(task.client.channel)}` : ''}` }] : []), { id: 'note', icon: 'note', label: seenBy.length ? `Комментарий — увидит ${seenBy.join(', ')}` : 'Заметка' }];
  if (appShared(task)) return [{ id: 'note', icon: 'chat', label: seenBy.length ? `Сообщение — увидит ${seenBy.join(', ')}` : 'Сообщение' }, { id: 'work', icon: 'edit', label: 'В отчёт: что сделано' }, ...step];
  return [
    ...step,
    { id: 'work', icon: 'edit', label: 'Записать выполненную работу' },
    { id: 'note', icon: 'note', label: seenBy.length ? `Комментарий — увидит ${seenBy.join(', ')}` : 'Комментарий' },
  ];
}

// What an empty field of the task says.
export const writeHint = (task) => (appShared(task) && clientMode(task) ? (task.client.can_reply ? 'Ответ клиенту' : 'Комментарий в задаче') : appShared(task) ? 'Сообщение или что сделано' : canHaveSteps(task) ? 'Подзадача, работа или заметка' : 'Работа или заметка');

// The icons of `writeActions`, each `onPick(id)`.
export function writeButtons(task, onPick) {
  const icons = document.createElement('div');
  icons.className = 'task-bar-icons';
  for (const action of writeActions(task, commentsShared(task) ? readersOf(task) : [])) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = `task-bar-button write-${action.id}`;
    node.title = action.label;
    node.setAttribute('aria-label', action.label);
    const mark = document.createElement('span');
    mark.className = 'task-bar-icon';
    node.append(setIcon(mark, action.icon));
    node.onpointerdown = (event) => event.preventDefault(); // the field keeps the focus and a phone its keyboard
    node.onclick = () => onPick(action.id);
    icons.append(node);
  }
  return icons;
}

// deps: { queue(entry), notify(text, action?), comment(task, text) → id | null, work(task, text) → Promise<boolean> }; each answers
// whether the words are saved.
export function taskWriter({ queue, notify, comment, work }) {
  const failed = (error) => { notify(error.message); return false; };
  return {
    async step(task, words) {
      const text = words.replace(/\s+/g, ' ').trim();
      if (text.length > STEP_CHARS) { notify(`Подзадача — до ${STEP_CHARS} знаков. Длинный текст запишите заметкой`); return false; }
      const id = crypto.randomUUID();
      const write = (change) => queue(makeTaskChange(task.id, { op: 'update', ...change }));
      try { await write({ items_add: [{ id, text }] }); } catch (error) { return failed(error); }
      notify(`Подзадача: «${text}»`, { label: 'Вернуть', run: () => write({ items_remove: [id] }).catch(failed) });
      return true;
    },
    work,
    async note(task, words) {
      if (!await comment(task, words)) return false;
      notify(commentsShared(task) ? 'Комментарий добавлен' : 'Заметка добавлена');
      return true;
    },
  };
}

// The field and its icons. `now()` — the task as it is; `onWriting(on)` — there are words or none; `onSaved()`.
export function writeRow(now, writer, { onWriting, onSaved }) {
  const task = now();
  const box = document.createElement('div');
  box.className = 'task-write';
  const input = document.createElement('textarea');
  Object.assign(input, { rows: 1, maxLength: 4000, enterKeyHint: 'done', className: 'task-write-input', value: drafts.get(task.id) ?? '',
    placeholder: writeHint(task) });
  input.setAttribute('aria-label', input.placeholder);
  const icons = writeButtons(task, (id) => void save(id));
  let busy = false;
  const shape = () => {
    const words = Boolean(input.value.trim());
    icons.hidden = !words;
    onWriting(words);
    input.style.height = 'auto';
    if (input.isConnected) input.style.height = `${Math.min(input.scrollHeight + 2, 140)}px`;
  };
  async function save(id) {
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true;
    input.focus({ preventScroll: true });
    const ok = await writer[id](now(), text);
    busy = false;
    if (!ok) return; // the words stay
    if (input.value.trim() === text) { input.value = ''; drafts.delete(task.id); }
    onSaved();
    shape();
  }
  input.oninput = () => { if (input.value.trim()) drafts.set(task.id, input.value); else drafts.delete(task.id); shape(); };
  input.onkeydown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void save(writeActions(task)[0].id);
  };
  box.append(input, icons);
  return { node: box, input, shape };
}
