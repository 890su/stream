// Moving the day of a repeating task (CONCEPT.md §2.12): «Только этот раз» keeps the row where it was, «Сдвинуть все следующие» takes it along.
// Asked only where both make sense; chosen weekdays, «второй вторник» and a daily repeat go by their own rule. `dateMove`, `onceChange`
// and `allChange` are pure (tested in node); `askRepeatMove` opens the window.
import { backStack } from './backclose.js';
import { planDay } from './boxes.js';
import { followsDate, moveAll, moveOnce } from './repeats.js';

// { from, to } when `change` moves the day a repeating task goes by (`to` null — the day is taken away); else null.
export function dateMove(task, change) {
  if (!task?.repeat || change.repeat !== undefined || (change.status !== undefined && ['done', 'cancelled'].includes(change.status))) return null;
  const from = planDay(task);
  const to = planDay({ ...task, ...change });
  return from && from !== to ? { from, to } : null;
}
export const onceChange = (task, change, { from, to }) => ({ ...change, repeat: moveOnce(task.repeat, from, to) });
export const allChange = (task, change, { to }) => ({ ...change, repeat: moveAll(task.repeat, to) });

// The change as it is when nothing is to be asked, else null.
export function settledMove(task, change) {
  const move = dateMove(task, change);
  if (!move) return change;
  return move.to && followsDate(task.repeat) ? null : onceChange(task, change, move);
}

const element = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', ...(text !== undefined ? { textContent: text } : {}) });
const dmy = (day) => day.split('-').reverse().join('.');

// → Promise of the change to write, or null (the window was closed).
export function askRepeatMove(task, change) {
  const settled = settledMove(task, change);
  if (settled) return Promise.resolve(settled);
  const move = dateMove(task, change);
  return new Promise((resolve) => {
    const layer = element('div', 'recipient-sheet-layer cancel-layer');
    const sheet = element('div', 'recipient-sheet cancel-sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', 'Перенос повторяющейся задачи');
    const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
    const release = backStack?.opened(() => { remove(); resolve(null); });
    const close = (result) => { remove(); release?.(); resolve(result); };
    const onKey = (event) => { if (event.key === 'Escape') close(null); };
    const choice = (className, text, result) => { const node = element('button', className, text); node.type = 'button'; node.onclick = () => close(result()); return node; };
    const actions = element('div', 'repeat-choices');
    actions.append(choice('primary', 'Только этот раз', () => onceChange(task, change, move)), choice('link-button', 'Сдвинуть все следующие', () => allChange(task, change, move)), choice('link-button', 'Не переносить', () => null));
    sheet.append(element('p', 'recipient-sheet-title', `«${task.title}» повторяется. Перенести на ${dmy(move.to)}?`), actions);
    layer.onclick = (event) => { if (event.target === layer) close(null); };
    document.addEventListener('keydown', onKey);
    layer.append(sheet);
    document.body.append(layer);
    actions.querySelector('button').focus();
  });
}
