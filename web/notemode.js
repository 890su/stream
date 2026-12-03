// «Заметки N» (CONCEPT.md §2.13): the filter of the notes among the messages — in the head of a chat and of a task
// card: «Всё» · «Только заметки» · «Без заметок».
import { setIcon } from './icons.js';
import { NOTE_MODES } from './notes.js';
import { popMenu } from './popmenu.js';

export const noteModeItems = (mode, onPick) => NOTE_MODES.map(({ id, title }) => ({ icon: id === mode ? 'check' : '', label: title, run: () => onPick(id) }));

// Draws `button` for `count` notes in the chosen mode; hidden when there is nothing to filter.
export function paintNoteButton(button, { count, mode, onPick }) {
  button.hidden = !count && mode === 'all';
  const title = NOTE_MODES.find((item) => item.id === mode)?.title ?? NOTE_MODES[0].title;
  const mark = setIcon(document.createElement('span'), 'note');
  mark.className = 'note-mode-icon';
  const number = document.createElement('span');
  number.textContent = String(count);
  button.replaceChildren(mark, number);
  button.classList.toggle('active', mode !== 'all');
  button.title = `Заметки: ${count}. Показано: ${title}`;
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-haspopup', 'menu');
  button.onclick = (event) => { event.stopPropagation(); popMenu(button, noteModeItems(mode, onPick)); };
  return button;
}
