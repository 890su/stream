// What the task page needs from the app (taskdetails.js, owner 2026-12-24): a chip opens its field (fieldsheet.js), ⋯ opens the one
// menu (taskmenu.js), a date found in words is set, every change goes with «Вернуть». `redraw()` — the card; `redrawSheet()` — an open
// field after a live change.
import { partyConversation } from './cardtalk.js';
import { openFieldSheet, peopleNodes } from './fieldsheet.js';
import { writeNote } from './taskpage.js';
import { taskMenuItems } from './taskmenu.js';
import { foundChange, foundWords } from './textdates.js';
import { trashChange, restoreChange, changeFor } from './taskactions.js';
import { namer } from './taskdetails.js';
import { participantOptions } from './participantpicker.js';
import { reminderHint } from './push.js';
import { makeProjectChange, makeTaskKindChange } from './shared.js';
import { growPlan, outChange, familyWorks } from './family.js';
import { missingFor, stageChange } from './kinds.js';
import { openKindsSheet } from './kindsheet.js';
import { inWork } from './focus.js';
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

  const openKinds = () => openKindsSheet({ kinds: () => feed.kinds(), notify, onSaved: deps.redraw,
    save: (id, change) => composer.queue(makeTaskKindChange(id, change)).then(async () => { await feed.render(); return true; }, (error) => { notify(error.message); return false; }) });

  // To a stage of the task's kind (kinds.js): what it makes no sense without is asked first, and may be skipped.
  function onStage(task, stage) {
    const missing = missingFor(task, stage, { works: familyWorks(task), types: feed.workTypes() });
    const go = (extra = {}) => (quick ? quick.stage(feed.task(task.id) ?? task, stage, inWork(feed.tasks()).current, extra) : void deps.save(task.id, { op: 'update', ...stageChange(task, stage), ...extra }));
    if (missing === 'start') onField(task, 'start', { lead: `«${stage.title}»: на какой день и час? Задача встанет в календарь.`, skip: { label: 'Перейти без даты', run: () => go() } }, (_task, change) => go(change));
    else if (missing === 'rows') onField(task, 'rows', { lead: `«${stage.title}»: сначала запишите, что сделано и сколько с клиента.`, skip: { label: 'Перейти без отчёта', run: () => go() } });
    else go();
  }

  function onField(task, key, options = {}, instead = null) {
    if (key === 'note') { writeNote(task.id); deps.redraw(); return; }
    sheet = openFieldSheet(key, () => feed.task(task.id), { act: instead ?? act, notify, kinds: () => feed.kinds(), openKinds, newLine: (item) => deps.works()?.onLine(item, null), writeRecord: deps.writeRecord, tasks: () => feed.tasks(), projects: () => feed.projects(), contexts: () => feed.contexts(), knownTags: () => feed.knownTags?.() ?? [],
      assignOptions, durations: config.tasks?.card?.durations_min ?? DURATIONS, newContext: deps.createContext, newProject, directory: deps.directory,
      openClient: (id) => { sheet?.close(); deps.directory().onOpen(id); }, pushHint: () => reminderHint({ notify }), ai: has('ai'),
      nameOf: (now) => namer(deps.directory(), feed.conversations(), feed.taskViews(now.id)), openWho: (now) => onField(now, 'who'), redrawSheet: () => sheet?.redraw(),
      chatOf: (party) => partyConversation(party, feed.conversations()) }, options);
  }

  // «Люди» of the task's cut (taskcut.js): the same list as the field's sheet, right on the page; `redraw()` — the page.
  // `plaques`, `onPerson` — the chat's task card (chatcard.js): roles as plaques, the name opens the person.
  // `shown` — the task as the card draws it (with the people of its messages), listed instead of the stored one.
  function people(task, redraw, { plaques = false, onPerson = null, shown = null } = {}) {
    return peopleNodes(shown ?? task, { inline: true, plaques, onPerson, act: (change, message) => act(feed.task(task.id) ?? task, change, message), close: () => {},
      deps: { assignOptions, nameOf: (now) => namer(deps.directory(), feed.conversations(), feed.taskViews(now.id)), openWho: (now) => onField(now, 'who'),
        redrawSheet: redraw, chatOf: (party) => partyConversation(party, feed.conversations()) } });
  }

  function onMenu(task, anchor) {
    const recheck = deps.recheck(task);
    popMenu(anchor, taskMenuItems(task, {
      accept: () => act(task, { status: 'todo' }, `Принята: «${task.title}»`),
      resume: () => act(task, { ...(task.status === 'waiting' ? { status: 'todo', waiting_for: null } : {}), ...(task.after ? { after: null } : {}) }, `Снова в работе: «${task.title}»`),
      reopen: () => act(task, changeFor('reopen', task), `Снова в работе: «${task.title}»`),
      wait: () => onField(task, 'wait'),
      kind: () => onField(task, 'kind'),
      move: taskMoves.move ? () => taskMoves.move([task]) : null,
      project: taskMoves.project ? () => taskMoves.project(task) : null,
      out: task.parentTask ? () => act(task, outChange(), `Отдельная задача: «${task.title}»`) : null,
      nest: () => onField(task, 'nest'),
      link: () => deps.linkTask(task, anchor),
      recheck: recheck && has('ai') ? recheck.run : null,
      edit: () => deps.editTask(task),
      report: () => deps.doneCards.start(task),
      cancel: () => (taskReports.cancel ? taskReports.cancel(task) : act(task, { status: 'cancelled' }, `Отменена: «${task.title}»`)),
      trash: () => act(task, trashChange(), `Удалено в корзину: «${task.title}»`),
      restore: () => act(task, restoreChange(), `Восстановлено: «${task.title}»`),
    }));
  }

  // A step as a task: a line grows first (family.js), a second tap while it is written waits for the same one.
  const growing = new Map();
  function stepTask(task, step) {
    if (step.task) return Promise.resolve(step.task);
    if (!growing.has(step.id)) growing.set(step.id, (async () => {
      const plan = growPlan(feed.task(task.id) ?? task, step.id);
      if (!plan || !await deps.save(plan.id, plan.create) || !await deps.save(task.id, plan.parent)) return null;
      await feed.render().catch(() => {});
      return feed.task(plan.id) ?? null;
    })().finally(() => growing.delete(step.id)));
    return growing.get(step.id);
  }

  // A date taken from a record, a message or the description.
  function onDate(task, found) {
    const change = foundChange([found], task);
    if (Object.keys(change).length) act(task, change, foundWords(found).text.replace(/^./u, (letter) => letter.toUpperCase()));
  }

  return {
    ctx: (task) => ({ act, people: (redraw, options) => people(task, redraw, options), onStage: (stage) => onStage(task, stage), onField: (key) => onField(task, key), onMenu: (anchor) => onMenu(task, anchor), onDate: (found) => onDate(task, found),
      onStep: async (step) => { const kid = await stepTask(task, step); if (kid) deps.openTask(kid.id); },
      onStepWho: async (step) => { const kid = await stepTask(task, step); if (kid) onField(kid, 'who'); },
      onStepDone: (kid) => (['done', 'cancelled'].includes(kid.status) ? act(kid, changeFor('reopen', kid), `Снова в работе: «${kid.title}»`) : quick ? quick.done(kid) : void deps.save(kid.id, { op: 'update', status: 'done' })) }),
    menu: onMenu,
    redrawSheet: () => { if (sheet && !sheet.isOpen()) sheet = null; sheet?.redraw(); },
  };
}
