// Acting on a task where it is seen (CONCEPT.md §2.8, 2026-11-19): the round «Готово» mark, a swipe right (done)
// and left («Когда?» — the boxes, a day and a time, the due; whenpicker.js) on task rows and conversation plaques, and every
// change with «Вернуть» in the toast — the undo is one more task_change with the replaced values.
import { sheetChange } from './donesheet.js';
import { closeChange, undoOf } from './taskactions.js';
import { whenWindow } from './whenpicker.js';
import { reportKeys } from './donecard.js';
import { makeTaskChange } from './shared.js';
import { reduced } from './motion.js';
import { swipe, hold } from './swipe.js';
import { startWork, pauseWork, isMineToDo } from './focus.js';
import { stageChange } from './kinds.js';
import { dragHandle, dragByMark, dragByHold } from './taskdrag.js';
import { boltButton } from './cardparts.js';
import { askRepeatMove, dateMove, onceChange, settledMove } from './repeatmove.js';
import { dueHold } from './duehold.js';
import { openKids, outChange } from './family.js';
import { askKids } from './kidsclose.js';
import { element, button } from './dom.js';


// `queue(event)` — the composer's queue; `notify(text, action)` — the toast; `config` — capture config (tasks).
// `onHold(task, { item, x })` — a long press (or right click at `x`) on a row: its actions (tasksheet.js). `current()` — my task in
// work now (focus.js inWork), paused by ⚡ on another one.
export function createTaskQuick({ queue, notify, config, onHold = null, current = () => null }) {
  const tasksConfig = config.tasks ?? {};

  // Saves a change and offers «Вернуть» for it. One change per task at a time: a second tap while the first is
  // being saved (a double tap, a swipe then a tap) does nothing.
  const busy = new Set();
  function act(task, change, message) {
    if (busy.has(task.id)) return;
    // A repeating task moved to another day: this time only, or the whole row (repeatmove.js).
    if (!settledMove(task, change)) { void askRepeatMove(task, change).then((next) => next && write(task, next, message)); return; }
    write(task, settledMove(task, change), message);
  }
  function write(task, change, message) {
    if (busy.has(task.id)) return;
    busy.add(task.id);
    const undo = undoOf(task, change);
    const back = { label: 'Вернуть', run: () => queue(makeTaskChange(task.id, { op: 'update', ...undo })).catch((error) => notify(error.message)) };
    const held = dueHold(task, change); // a due keeps the task where it was: say so and offer to move it
    queue(makeTaskChange(task.id, { op: 'update', ...change }))
      .then(() => (held ? notify(held.text, [{ label: held.label, run: () => write({ ...task, ...change }, { due: held.due }, `${held.due ? 'Срок перенесён' : 'Срок убран'}: «${task.title}»`) }, back]) : notify(message, back)))
      .catch((error) => notify(error.message))
      .finally(() => setTimeout(() => busy.delete(task.id), 300));
  }

  const open = (task) => !['done', 'cancelled'].includes(task.status);
  // «Готово»; with open subtasks it asks first and answers false: nothing is closed yet. `sheet` — the answers of the
  // «Готово» window of a chat (donesheet.js): the outcome and the report go into the task's closing change.
  function done(task, sheet = null) {
    const kids = openKids(task);
    if (!kids.length) { close(task, sheet); return true; }
    askKids(task, kids, (choice) => {
      const own = kids.filter((kid) => kid.parent === task.id);
      const parts = [...(choice === 'all' ? kids.map((kid) => ({ id: kid.id, change: { op: 'update', ...closeChange([], kid.report) } })) : own.map((kid) => ({ id: kid.id, change: { op: 'update', ...outChange() } }))),
        { id: task.id, change: { op: 'update', ...closingOf(task, sheet) } }];
      void actAll(parts, new Map([task, ...kids].map((item) => [item.id, item])), choice === 'all' ? `Готово вместе с подзадачами: «${task.title}»` : `Готово: «${task.title}», подзадачи стали отдельными`);
    });
    return false;
  }
  const closingOf = (task, sheet) => (sheet ? sheetChange(task, sheet, reportKeys(task, tasksConfig)) : closeChange(reportKeys(task, tasksConfig), task.report));
  const close = (task, sheet = null) => act(task, closingOf(task, sheet), task.given && task.roles?.controller ? `Отправлено на проверку: «${task.title}»`
    : `${sheet?.outcome === 'failure' ? 'Закрыто, не получилось' : 'Готово'}: «${task.title}»`);
  const reopen = (task) => act(task, { status: 'todo' }, `Снова в работе: «${task.title}»`);
  const setDue = (task, due, label) => act(task, { due }, `Срок «${label}»: «${task.title}»`);

  // The «Когда?» row under an item: due date chips, a date field, close. It stays open across redraws (live
  // updates rebuild the rows) until a choice or ×.
  let whenFor = null; // the task whose «Когда?» row is open
  function whenRow(item, task, focus = true) {
    item.querySelector('.task-when')?.remove();
    whenFor = task.id;
    const row = element('div', 'task-when');
    row.setAttribute('aria-label', 'Когда сделать');
    const close = () => { whenFor = null; row.remove(); };
    // The boxes, a day and a time, the due (whenpicker.js, CONCEPT.md §2.12).
    row.append(whenWindow(task, {
      onBox: (change, label) => { close(); if (Object.keys(change).length) act(task, change, `${label}: «${task.title}»`); },
      onDue: (due, label) => { close(); setDue(task, due, label); },
      onClose: close,
    }));
    item.append(row);
    if (focus) row.querySelector('button')?.focus({ preventScroll: true });
  }

  // Adds the «Готово» mark (first child), ⚡ (last) and the swipes to a task row or plaque; `onDrop` — the row can be
  // dragged by a handle before the mark (taskdrag.js), the caller decides what a drop changes; `board` — a card of a
  // board: no swipes, a swipe pages the columns there.
  function decorate(item, task, { onDrop = null, board = false } = {}) {
    const isOpen = open(task);
    const mark = button(`task-check${isOpen ? '' : ' checked'}`, '', () => {
      if (item.classList.contains('closing')) return;
      if (isOpen) {
        item.classList.add('closing');
        setTimeout(() => { if (done(task) === false) item.classList.remove('closing'); }, reduced() ? 0 : 180);
      } else reopen(task);
    }, isOpen ? `Готово: ${task.title}` : `Вернуть в работу: ${task.title}`);
    mark.append(element('span', 'task-check-ring'));
    item.prepend(mark);
    if (onDrop && isOpen) { item.prepend(dragHandle(item, task, onDrop)); dragByMark(item, mark, onDrop); }
    // ⚡ (Doit Now): in work now and on top of «▶ Сейчас»; the task in work before is paused with where I stopped.
    // The time is in the task's log (cardtalk.js taskActivity: «⚡ в работе», on leaving — how long). Again — a pause.
    // In a list only the task in work wears it (owner, 2026-12-24): elsewhere it is in the row's window and beside ⋯ of the task's page.
    if (isOpen && item.classList.contains('task-item') && (board || task.status === 'doing')) {
      item.append(boltButton(task, () => (task.status === 'doing' ? pause(task) : start(task, current()))));
    }
    if (isOpen && !board) swipe(item, { right: 'done', left: 'when', labels: { right: { icon: 'check', text: 'Готово' }, left: { icon: 'clock', text: 'Когда?' } }, skip: (event) => Boolean(event.target.closest('.task-when, .task-drag, .task-now')), onRight: () => { item.classList.add('closing'); done(task); }, onLeft: () => whenRow(item, task) });
    if (isOpen && !board && whenFor === task.id) whenRow(item, task, false);
    // An open task with a drop is carried by a hold or a mouse (taskdrag.js), and the hold without a move is the sheet.
    if (onDrop && isOpen) dragByHold(item, (drop) => onDrop(drop), { onHold: onHold ? (event) => onHold(task, { item, x: event?.clientX }) : null });
    else if (onHold) holdOn(item, task);
  }

  // A long press or a right click opens the action sheet (swipe.js `hold`); not on the row's own controls.
  const holdOn = (item, task) => hold(item, (event) => onHold(task, { item, x: event?.clientX }), { skip: (event) => Boolean(event.target.closest('.task-check, .task-when, .task-drag, .task-now')) });

  // Several tasks changed by one tap (focus.js: «▶ В работу» pauses the current task) — saved in order, and
  // «Вернуть» puts every one back. `parts` — [{ id, change }]; `byId` — the tasks as they were.
  function actAll(changes, byId, message) {
    // Several at once are moved this time only: a question for each would be a row of windows.
    const parts = changes.map(({ id, change }) => { const task = byId.get(id); const move = dateMove(task, change); return { id, change: move ? onceChange(task, change, move) : change }; });
    if (parts.some(({ id }) => busy.has(id))) return Promise.resolve(); // a double tap does nothing
    for (const { id } of parts) busy.add(id);
    const free = () => setTimeout(() => { for (const { id } of parts) busy.delete(id); }, 300);
    const undos = parts.map(({ id, change }) => ({ id, change: { op: 'update', ...undoOf(byId.get(id), change) } }));
    const save = (list) => list.reduce((chain, { id, change }) => chain.then(() => queue(makeTaskChange(id, change))), Promise.resolve());
    return save(parts)
      .then(() => notify(message, { label: 'Вернуть', run: () => save([...undos].reverse()).catch((error) => notify(error.message)) }))
      .catch((error) => notify(error.message))
      .finally(free);
  }
  const byIdOf = (...tasks) => new Map(tasks.filter(Boolean).map((task) => [task.id, task]));
  // «▶ В работу» / «Вернуться»: this task in work, the current one paused with where I stopped.
  const start = (task, current) => actAll(startWork(task, current), byIdOf(task, current), `В работе: «${task.title}»`);
  const pause = (task) => actAll([pauseWork(task)], byIdOf(task), `На паузе: «${task.title}»`);

  // A stage of the task's kind (kinds.js): its status goes with it; one that is work in progress takes ⚡ and pauses the task in work before.
  // `extra` — what the stage was missing, chosen a moment ago.
  function stage(task, to, now = null, extra = {}) {
    const change = { ...extra, ...stageChange({ ...task, ...extra }, to) };
    const takes = change.status === 'doing' && isMineToDo(task) && now && now.id !== task.id;
    return actAll([...(takes ? [pauseWork(now)] : []), { id: task.id, change: { op: 'update', ...change } }], byIdOf(task, now), `${to.title}: «${task.title}»`);
  }

  // A list or view change closes an open «Когда?» row (it would come back later out of context).
  const reset = () => { whenFor = null; };

  return { decorate, stage, done, act, reset, start, pause, many: actAll };
}
