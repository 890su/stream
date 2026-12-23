// Records of a task and its result (CONCEPT.md §2.14): what the input or «Ход работы» writes, and the result as a line of the page.
import { resultOf } from './tasklog.js';
import { draftOf, noteEntries } from './notes.js';
import { asComment, commentsShared } from './given.js';
import { makeEntry } from './shared.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The journal entries of a comment written in the task: a note linked to the task (as the note window writes it).
// In a shared task (CONCEPT.md §2.16) it is a comment its people see, unless «Только мне» is chosen.
export const commentEntries = async (task, text) => (commentsShared(task) ? [asComment(await makeEntry({ text }), task.id)] : noteEntries({ ...draftOf(null), text, tasks: [task.id] }, null, undefined, { comment: true }));

// «Результат: …» (a cancelled one — the reason); null when there is none.
export function resultLine(task) {
  const text = resultOf(task);
  if (!text) return null;
  const line = element('p', 'card-result');
  line.append(element('span', 'card-result-label', task.status === 'cancelled' ? 'Причина: ' : 'Результат: '), text);
  return line;
}
