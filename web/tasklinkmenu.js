// «Связать» 🔗 of a task card (owner, 2026-12-06): a menu — a contact or a chat (the participant picker: the pick joins the
// task's roles as «Участник»), one of my notes (a sheet with a search; the note joins the task as a notes window link
// does), a new note linked to the task, the project (the «Переместить» sheet). No task ↔ task links: subtasks and the
// project go up and down, a shared project or counterparty sideways. `linkMenuItems`, `notesToLink` and `noteLinkChange`
// are pure (tested in node); `setupTaskLink` wires the menu, `openNotePick` draws the sheet.
import { popMenu } from './popmenu.js';
import { liveNotes } from './notes.js';
import { isOpen } from './taskfold.js';
import { backStack } from './backclose.js';
import { has } from './features.js';

// The menu's rows for a task: [{ id, icon, label, hint?, run }]. A closed or filed task takes notes only; a handler
// left out leaves its row out.
export function linkMenuItems(task, { contact = null, note = null, newNote = null, project = null } = {}) {
  const open = isOpen(task) && !task.filed;
  return [
    ...(open && contact ? [{ id: 'contact', icon: 'person', label: 'Контакт или чат', hint: 'станет участником', run: contact }] : []),
    ...(note ? [{ id: 'note', icon: 'note', label: 'Заметку', hint: 'из моих заметок', run: note }] : []),
    ...(newNote ? [{ id: 'new-note', icon: 'plus', label: 'Новую заметку', run: newNote }] : []),
    ...(open && project ? [{ id: 'project', icon: 'folder', label: 'Проект', hint: 'переместить в проект', run: project }] : []),
  ];
}

// My live notes the task does not hold yet, newest first, by a search in their text.
export function notesToLink(views, task, query = '', limit = 30) {
  const held = new Set(task.messages ?? []);
  const text = query.trim().toLowerCase();
  return liveNotes(views).filter((view) => !held.has(view.id) && (!text || String(view.text ?? '').toLowerCase().includes(text))).slice(0, limit);
}

// The task's change that links a note — the same `add` the note window writes.
export const noteLinkChange = (note) => ({ op: 'update', add: [note.id], keep: [note.id] }); // `keep`: a repeat takes the note along

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const day = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });

// The sheet of notes to link: a search and the list; a pick closes it. Esc, the system back and a tap outside close it.
export function openNotePick({ task, views, pick }) {
  const layer = element('div', 'recipient-sheet-layer tasklink-layer');
  const sheet = element('div', 'recipient-sheet tasklink-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Связать заметку с задачей');
  sheet.append(element('p', 'recipient-sheet-title', `Заметка к задаче «${task.title}»`));
  const search = Object.assign(element('input', 'tasklink-search'), { type: 'search', placeholder: 'Найти заметку', autocomplete: 'off', enterKeyHint: 'search' });
  search.setAttribute('aria-label', 'Найти заметку');
  const list = element('div', 'tasklink-list');
  const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
  const release = backStack?.opened(remove);
  const close = () => { remove(); release?.(); };
  const onKey = (event) => { if (event.key === 'Escape') close(); };
  const draw = () => {
    const found = notesToLink(views(), task, search.value);
    if (!found.length) { list.replaceChildren(element('p', 'link-empty', search.value.trim() ? 'Ничего не найдено' : 'Свободных заметок нет')); return; }
    list.replaceChildren(...found.map((view) => {
      const row = element('button', 'recipient-sheet-row tasklink-row');
      row.type = 'button';
      row.dataset.note = view.id;
      row.append(element('span', 'link-label', String(view.text ?? '').split('\n')[0].slice(0, 120) || 'Заметка'), element('small', 'link-sub', day.format(new Date(view.event.ts))));
      row.onclick = () => { close(); pick(view); };
      return row;
    }));
  };
  search.oninput = draw;
  draw();
  const footer = element('div', 'tasklink-footer');
  const done = element('button', 'chip suggest muted', 'Закрыть');
  done.type = 'button';
  done.onclick = close;
  footer.append(done);
  sheet.append(search, list, footer);
  layer.onclick = (event) => { if (event.target === layer) close(); };
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  search.focus();
}

// deps: { views() — all message views, save(taskId, change), addParticipant(task, anchor), openNote({ seed }) — the note
// window, move(tasks) — the «Переместить» sheet (null — none), notify(text) }. → open(task, anchor).
export function setupTaskLink({ views, save, addParticipant, openNote = null, move = null, notify = () => {} }) {
  return (task, anchor) => {
    const items = linkMenuItems(task, {
      contact: has('chat') ? () => addParticipant(task, anchor) : null,
      note: () => openNotePick({ task, views, pick: (note) => { save(task.id, noteLinkChange(note)); notify('Заметка связана с задачей'); } }),
      newNote: openNote ? () => openNote({ seed: { task: task.id } }) : null,
      project: move ? () => move([task]) : null,
    });
    popMenu(anchor, items);
  };
}
