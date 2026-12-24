// The page of a task (owner, 2026-12-24, docs/plans/2026-12-24-task-module-rework-design.md §5.1): everything of the task in one
// scroll — what it needs from me now, the fields as chips (cardfields.js), the description edited in place, the subtasks, what else
// belongs to it, and «Ход работы» (processpane.js). The conversations with people stay a tab of their own (taskdetails.js).
import { offerRow } from './foundrow.js';

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

let writing = null; // the task whose description is being written: a redraw brings the field back

// When the description was last written: «завтра» in it is the day after that.
const noteTime = (task) => (task.history ?? []).findLast(({ change }) => change?.note !== undefined)?.ts ?? task.createdAt ?? new Date().toISOString();

export const writeNote = (taskId) => { writing = taskId; };
export function noteBlock(task, { save, onDate, redraw, hint = false }) {
  if (writing === task.id && !task.given) {
    const form = element('form', 'task-note-form');
    const input = Object.assign(element('textarea', 'details-input'), { value: task.note ?? '', rows: 4, maxLength: 1000, placeholder: 'Описание' });
    input.setAttribute('aria-label', 'Описание');
    const done = Object.assign(element('button', 'chip on', 'Готово'), { type: 'submit' });
    form.append(input, done);
    const store = async () => {
      if (writing !== task.id) return;
      writing = null;
      const note = input.value.trim();
      input.blur();
      if (note !== (task.note ?? '')) await save({ op: 'update', note });
      redraw();
    };
    form.onsubmit = (event) => { event.preventDefault(); void store(); };
    input.addEventListener('focusout', () => setTimeout(() => { if (!form.contains(document.activeElement)) void store(); }, 0));
    input.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); writing = null; redraw(); } });
    queueMicrotask(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); });
    return form;
  }
  if (!task.note) {
    // Under the title on a computer (owner, 2026-12-24): an empty description says where it is written.
    if (!hint || task.given) return null;
    const empty = Object.assign(element('button', 'task-note-text task-note-empty', 'Описание — подробности, которые не подзадачи'), { type: 'button' });
    empty.onclick = () => { writing = task.id; redraw(); };
    const box = element('div', 'task-note');
    box.append(empty);
    return box;
  }
  const box = element('div', 'task-note');
  const text = element(task.given ? 'p' : 'button', 'task-note-text', task.note);
  if (!task.given) { text.type = 'button'; text.title = 'Изменить описание'; text.onclick = () => { if (String(getSelection()) === '') { writing = task.id; redraw(); } }; }
  box.append(text);
  const at = noteTime(task);
  const offer = onDate ? offerRow(task.note, at, task, `${task.id}|note|${at}`, { onPick: onDate, redraw }) : null;
  if (offer) box.append(offer);
  return box;
}

// → the page node. `top` — what waits for me (an order, a question, «Принять»), `fields` — the chips, `subtasks`, `contacts`, `rest` —
// nodes or null; `feed` — «Ход работы»; `note` — the description: 'top' — first, right under the title (owner, 2026-12-24), false — drawn elsewhere.
export function taskPage(task, { top = [], fields, contacts = null, subtasks = null, rest = [], feed = null, save, onDate, redraw, note = true }) {
  const page = element('div', 'task-page');
  const described = note === 'top' ? noteBlock(task, { save, onDate, redraw, hint: true }) : note ? noteBlock(task, { save, onDate, redraw }) : null;
  if (note === 'top') described?.classList.add('task-note-head');
  page.append(...[note === 'top' ? described : null, ...top, fields, contacts, note === 'top' ? null : described, subtasks, ...rest, feed].filter(Boolean));
  return page;
}
