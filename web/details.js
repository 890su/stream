// What was chosen by a tap (CONCEPT.md §5; how it fits — docs/architecture/task-page.md). A task opens on the main screen, over the
// list (#task-screen): its page with the cut (taskdetails.js, taskcut.js) — the main facts and «Ход работы», folded over the chat with
// the person chosen. The right panel follows the centre (contextpanel.js, owner 2026-12-06): a task list — the day plan (dayplan.js), an
// open task — its page, a task beside a list on a wide screen — that task, an open chat — its context (convcontext.js), a chosen note
// on a wide screen — its editing, else a hint. A message, a person or a counterparty opens over it: back, × or a press outside the
// panel returns to the base. A phone slides it out (a swipe from the right, the top bar's button); a left-to-right swipe closes it.
// While a task is open, the composer writes into it — to the person of its open conversation (cardpick.js), else a record of the task.
// Three parts (2026-12-26): the task on the main screen (detailstask.js), the panel's base and the cards over it (detailspanel.js),
// a computer's task beside the list and the way deeper (detailsside.js). They share `state` and reach each other through `d`.
import { backStack } from './backclose.js';
import { placeEdges } from './edges.js';
import { makeTaskChange, makePersonChange, makeCounterpartyChange, makeContextChange } from './shared.js';
import { isWide, onWideChange } from './layout.js';
import { markShown } from './sidetask.js';
import { setupMainTask } from './detailstask.js';
import { setupPanelBase } from './detailspanel.js';
import { setupSideTask } from './detailsside.js';

// context() → { mode, conversation } of the centre; chat — { quick(), person(), leave() } of the open chat; openNote(opts) —
// the note opener (notewire.js), which edits in the panel with `host`.
export function setupDetails({ writer = () => null, feed, composer, notify, doneCards, config, quick, onRender = () => {}, openConversation = () => {}, reach = {},
  context = () => ({ mode: 'home', conversation: null }), chat = {}, openNote = null, works = () => null, orders = null }) {
  const panel = document.querySelector('#details');
  const screen = document.querySelector('#task-screen');
  // What is open, shared by the parts (docs/architecture/task-page.md).
  const state = {
    taskId: null, // the task open on the main screen
    sideId: null, // the task beside the list of a wide screen (sidetask.js): the centre stays
    current: null, // a card over the base: { kind: 'message' | 'person' | 'counterparty' | 'chat', id }
    trail: [], // the way into the panel of a computer (paneltrail.js): each step deeper keeps { sideId, current } of where it came from
    base: null, // the base last drawn (contextpanel.js contextOf)
    noteId: null, // the note chosen to edit in the panel (a wide screen)
  };

  const save = (taskId, change) => composer.queue(makeTaskChange(taskId, change)).then(() => true, (error) => { notify(error.message); return false; });
  const queue = (entry) => composer.queue(entry).catch((error) => { notify(error.message); throw error; });
  // The input of a task's view keeps the cursor through a redraw (its words are kept by the task: sidetabs.js, quickwrite.js).
  const keepTyping = (host, redraw) => {
    const was = document.activeElement?.closest?.('.side-input') && host.contains(document.activeElement);
    redraw();
    const field = was ? host.querySelector('.side-input textarea') : null;
    if (field) { field.focus({ preventScroll: true }); field.setSelectionRange(field.value.length, field.value.length); }
  };
  // What the parts share; each part adds its own functions, which the others call only once all are set up.
  const d = {
    writer, feed, composer, notify, doneCards, config, quick, onRender, openConversation, reach, context, chat, openNote, works, orders,
    panel, screen,
    backdrop: document.querySelector('#details-backdrop'),
    body: document.querySelector('#details-body'),
    heading: document.querySelector('#details-heading'),
    closeButton: document.querySelector('#details-close'),
    screenBody: document.querySelector('#task-screen-body'),
    moreButton: document.querySelector('#task-screen-more'),
    taskHeading: document.querySelector('#task-screen-heading'),
    save, queue, keepTyping,
    tasksById: () => new Map(feed.tasks().map((task) => [task.id, task])),
    // The directory for «Кто контрагент?» and the cards (contacts design §6).
    directory: () => ({ counterparties: feed.counterparties(), people: feed.people(),
      saveCounterparty: (id, change) => queue(makeCounterpartyChange(id, change)), savePerson: (id, change) => queue(makePersonChange(id, change)).catch(() => {}),
      onOpen: (id) => d.openCounterparty(id) }),
    place: placeEdges, // the card and the panel end at the composer, and follow it (edges.js)
    // «+ Контекст» in the card: the event first, then the task points at it; resolves to the new id.
    async createContext(title) {
      const id = crypto.randomUUID();
      try { await composer.queue(makeContextChange(id, { op: 'create', title })); } catch (error) { notify(error.message); return null; }
      return id;
    },
  };
  Object.assign(d, setupMainTask(d, state));
  Object.assign(d, setupPanelBase(d, state));
  Object.assign(d, setupSideTask(d, state));

  const render = () => { d.renderPanel(); d.renderTask(); markShown(state.taskId ? null : state.sideId); };

  window.addEventListener('popstate', () => {
    if (backStack?.covers()) return; // a window over another one closed: the card under them stays
    if (!isWide() && !history.state?.details) d.hide();
    if (state.taskId && !history.state?.task && !history.state?.details) d.hideTask();
  });
  // Crossing the breakpoint: a column of its own, or a panel that slides over the feed.
  const dock = (wide) => {
    panel.classList.remove('open'); d.backdrop.hidden = true;
    if (state.taskId) d.drawTask(); // an open task is split on a wide screen and whole on a narrow one
    if (wide) { panel.hidden = false; render(); return; }
    if (state.current) { state.current = null; if (!state.taskId) composer.leaveTopic(); }
    state.sideId = null;
    panel.hidden = true;
  };
  onWideChange(dock);
  if (isWide()) dock(true);

  // A phone's button of the right panel in the top bar: out, and away again.
  document.querySelector('#planner-button').onclick = () => (!isWide() && panel.classList.contains('open') ? d.close() : d.openPanel());

  return { render, openTask: d.openFresh, addToTask: d.addToTask, openMessage: d.openMessage, openPerson: d.openPerson, openCounterparty: d.openCounterparty,
    openPanel: d.openPanel, openChatCard: d.openChatCard, editNote: d.editNote, contextChanged: d.contextChanged, openFor: d.openFor, createFrom: d.createFrom, close: d.close,
    closeTask: d.closeTask, leaveTask: d.leaveTask, reopen: d.reopen,
    current: () => (state.taskId ? { kind: 'task', id: state.taskId } : state.current), side: () => (state.taskId ? null : state.sideId), taskOpen: () => Boolean(state.taskId), screen,
    panel, isOpen: () => !isWide() && panel.classList.contains('open'), recipientsOfCard: d.recipientsOfCard, replyIn: d.replyIn,
    // The task the main input writes to when what is typed is not a word to someone: the open one, or the one beside its list.
    writesTo: () => (state.taskId ? (d.commenting() ? state.taskId : null) : isWide() ? null : state.sideId), // a computer's task view has its own input
    calendar: d.calendar, // the Google Calendar events and their window, for the boxes' lists too (boxevents.js)
    planEvents: async () => { await d.calendar.load(); return d.calendar.busy(); } }; // the morning planning's free time (morningreview.js)
}
