// What the task page needs from the app (taskdetails.js, owner 2026-12-24): a chip opens its field (fieldsheet.js), ⋯ opens the one
// menu (taskmenu.js), a date found in words is set, every change goes with «Вернуть». `redraw()` — the card; `redrawSheet()` — an open
// field after a live change.
import { openFieldSheet } from './fieldsheet.js';
import { writeNote } from './taskpage.js';
import { taskMenuItems } from './taskmenu.js';
import { foundChange, foundWords } from './textdates.js';
import { trashChange, restoreChange, changeFor } from './taskactions.js';
import { peopleRoles } from './taskdetails.js';
import { participantOptions } from './participantpicker.js';
import { reminderHint } from './push.js';
import { makeProjectChange } from './shared.js';
import { taskMoves } from './taskmoves.js';
import { taskReports } from './reportsheet.js';
import { popMenu } from './popmenu.js';
import { has } from './features.js';

const DURATIONS = [15, 30, 60, 90, 120, 240];

// deps: { feed, composer, quick, notify, config, doneCards, directory(), save(taskId, change), createContext(title), editTask(task), linkTask(task, anchor),
//   recheck(task) → its context, redraw() }.
export function setupCardPage(deps) {
  const { feed, composer, quick, notify, config } = deps;
  let sheet = null;
  const act = (task, change, message) => (quick ? quick.act(task, change, message) : void deps.save(task.id, { op: 'update', ...change }));

  async function newProject(title) {
    const id = crypto.randomUUID();
    try { await composer.queue(makeProjectChange(id, { op: 'create', title: title.slice(0, 120), kind: 'stream', status: 'active' })); return id; } catch (error) { notify(error.message); return null; }
  }
  const assignOptions = () => participantOptions({ conversations: feed.conversations(), recipients: composer.knownRecipients(), people: feed.people(), exclude: [] });

  function onField(task, key) {
    if (key === 'note') { writeNote(task.id); deps.redraw(); return; }
    sheet = openFieldSheet(key, () => feed.task(task.id), { act, notify, projects: () => feed.projects(), contexts: () => feed.contexts(), knownTags: () => feed.knownTags?.() ?? [],
      assignOptions, durations: config.tasks?.card?.durations_min ?? DURATIONS, newContext: deps.createContext, newProject, directory: deps.directory,
      openClient: (id) => { sheet?.close(); deps.directory().onOpen(id); }, pushHint: () => reminderHint({ notify }), ai: has('ai'),
      peopleBlock: (now) => peopleRoles(now, { directory: deps.directory(), conversations: feed.conversations(), views: feed.taskViews(now.id), save: (change) => deps.save(now.id, change) }) });
  }

  function onMenu(task, anchor) {
    const recheck = deps.recheck(task);
    popMenu(anchor, taskMenuItems(task, {
      accept: () => act(task, { status: 'todo' }, `Принята: «${task.title}»`),
      resume: () => act(task, { status: 'todo', waiting_for: null }, `Снова в работе: «${task.title}»`),
      reopen: () => act(task, changeFor('reopen', task), `Снова в работе: «${task.title}»`),
      wait: () => onField(task, 'wait'),
      move: taskMoves.move ? () => taskMoves.move([task]) : null,
      project: taskMoves.project ? () => taskMoves.project(task) : null,
      link: () => deps.linkTask(task, anchor),
      recheck: recheck && has('ai') ? recheck.run : null,
      edit: () => deps.editTask(task),
      report: () => deps.doneCards.start(task),
      cancel: () => (taskReports.cancel ? taskReports.cancel(task) : act(task, { status: 'cancelled' }, `Отменена: «${task.title}»`)),
      trash: () => act(task, trashChange(), `В корзине: «${task.title}»`),
      restore: () => act(task, restoreChange(), `Восстановлено: «${task.title}»`),
    }));
  }

  // A date taken from a record, a message or the description.
  function onDate(task, found) {
    const change = foundChange([found], task);
    if (Object.keys(change).length) act(task, change, foundWords(found).text.replace(/^./u, (letter) => letter.toUpperCase()));
  }

  return {
    ctx: (task) => ({ act, onField: (key) => onField(task, key), onMenu: (anchor) => onMenu(task, anchor), onDate: (found) => onDate(task, found) }),
    menu: onMenu,
    redrawSheet: () => { if (sheet && !sheet.isOpen()) sheet = null; sheet?.redraw(); },
  };
}
