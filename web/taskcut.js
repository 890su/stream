// A task's details under a cut (owner, 2026-12-24, docs/plans/2026-12-24-task-cut-prototype): one line says the main things — subtasks,
// people, who does it, the due, the reminder — and a round button unfolds «Когда · Люди · Подзадачи · Ещё» with «Ход работы». Folded,
// the conversation stands under it; a tap on the input, the first words or another interlocutor fold it again (details.js, sideCtx).
// `cutFacts` is pure, tested in node.
import { icon } from './icons.js';
import { fieldRow } from './cardfields.js';

const opened = new Set(); // ids of the tasks whose cut is unfolded (while the app is open)
export const cutOpen = (id) => opened.has(id);
export const setCut = (id, open) => { if (open) opened.add(id); else opened.delete(id); };

const WHEN = ['start', 'due', 'remind', 'repeat', 'estimate'];
const ON_LINE = new Set([...WHEN, 'who', 'people', 'note']);

// The short facts of the line, from the fields' chips (cardfields.js fieldChips): [{ key, icon, text }].
// `steps` — '1/4' or ''; `people` — how many take part besides me.
export function cutFacts(chips, { steps = '', people = 0 } = {}) {
  const text = (key) => chips.find((chip) => chip.key === key && !chip.empty)?.text ?? '';
  return [
    steps && { key: 'steps', icon: 'task', text: steps },
    people && { key: 'people', icon: 'group', text: String(people) },
    text('who') && { key: 'who', icon: 'person', text: text('who').split(',')[0].split(' ')[0] },
    text('start') && { key: 'start', icon: 'date', text: text('start') },
    text('due') && { key: 'due', icon: 'flag', text: text('due').replace(/^срок /, 'до ') },
    text('remind') && { key: 'remind', icon: 'bell', text: text('remind') },
  ].filter(Boolean);
}

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

// The line: the facts and the round button; a tap anywhere on it unfolds or folds.
export function cutLine(id, facts, onToggle) {
  const open = cutOpen(id);
  const line = element('button', 'task-cut');
  line.type = 'button';
  line.setAttribute('aria-expanded', String(open));
  line.title = open ? 'Свернуть подробности' : 'Все подробности';
  const list = element('span', 'task-cut-facts');
  for (const fact of facts) {
    const item = element('span', `task-cut-fact fact-${fact.key}`);
    item.append(icon(fact.icon, 'ui-icon'), element('b', '', fact.text));
    list.append(item);
  }
  if (!facts.length) list.append(element('span', 'task-cut-empty', 'Подробности'));
  const round = element('span', 'task-cut-round');
  round.append(icon('chevron', 'ui-icon'));
  line.append(list, round);
  line.onclick = () => { setCut(id, !open); onToggle(!open); };
  return line;
}

// «Когда»: start, due, reminders, repeat and the estimate — one line each, a tap opens that field.
function whenLines(chips, onField) {
  const box = element('section', 'task-cut-sec');
  box.append(element('h4', 'task-cut-title', 'Когда'));
  for (const key of WHEN) {
    const chip = chips.find((item) => item.key === key);
    if (!chip || (key === 'estimate' && chip.empty)) continue;
    const line = element('button', `task-cut-line${chip.empty ? ' empty' : ''}${chip.late ? ' late' : ''}`);
    line.type = 'button';
    line.append(icon(chip.icon, 'ui-icon'), element('span', 'task-cut-key', chip.title), element('span', 'task-cut-value', chip.empty ? '—' : chip.text));
    line.onclick = () => onField(key);
    box.append(line);
  }
  return box;
}

// The sections: `people` — the people's list (fieldsheet.js peopleNodes) or null, `subtasks` — the block or null, `more` — the chips left.
export function cutSections(task, chips, { onField, people = null, subtasks = null }) {
  const box = element('div', 'task-cut-sections');
  box.append(whenLines(chips, onField));
  if (people) {
    const sec = element('section', 'task-cut-sec task-cut-people');
    sec.append(element('h4', 'task-cut-title', 'Люди'), ...people);
    box.append(sec);
  }
  if (subtasks) box.append(subtasks);
  const more = chips.filter((chip) => !ON_LINE.has(chip.key));
  if (more.length) {
    const sec = element('section', 'task-cut-sec');
    sec.append(element('h4', 'task-cut-title', 'Ещё'), fieldRow(more, onField, `${task.id}:more`));
    box.append(sec);
  }
  return box;
}
