// The right panel (docs/architecture/task-page.md): its base follows the centre (contextpanel.js, owner 2026-12-06) — a task list's
// day plan (dayplan.js), the open task's page (`part: 'page'` over a phone's task, `'side'` on a computer), an open chat's selected
// task (2026-12-30) or else its context (convcontext.js; a known person's card), the latest contacts beside the chat list, a note
// edited on a wide screen, else a hint. A message, a person, a counterparty or a chat
// opens over the base as `state.current`. A phone slides the panel out and back; a wide screen keeps it as a column, and a press
// outside it takes a card off the base. A part of details.js: `d` holds what is shared and the other parts' functions, `state` — what is open.
import { makeCorrection, makePersonChange, ownTask } from './shared.js';
import { inChat } from './actions.js';
import { personCard, editingPerson } from './personcard.js';
import { personById } from './contactlinks.js';
import { counterpartyCard } from './counterpartycard.js';
import { snippet, chatOf, sourceKey } from './projection.js';
import { STATUSES, taskOfMessage } from './taskfold.js';
import { accountTitle } from './tgbubble.js';
import { versionCard } from './versioncard.js';
import { taskDetails } from './taskdetails.js';
import { isWide } from './layout.js';
import { holdRender } from './holdrender.js';
import { dayPlan } from './dayplan.js';
import { contextOf, sameContext, HEADINGS, HINT_HEADINGS, hintNode } from './contextpanel.js';
import { convContextNodes, chatContact, chatActs, newTaskForm } from './convcontext.js';
import { contactsNodes } from './contactspanel.js';
import { has } from './features.js';
import { createPlanCalendar } from './planevents.js';
import { sideFits } from './sidetask.js';
import { cutOpen } from './taskcut.js';
import { element } from './dom.js';
import { createReadTracker } from './convquick.js';

const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const SOURCES = { me: 'мои заметки', phone: 'телефон', system: 'система' };

export function setupPanelBase(d, state) {
  const { feed, composer, notify, config, onRender, reach, context, chat, openNote,
    panel, backdrop, body, heading, closeButton, save, queue, tasksById, directory, place, keepTyping } = d;
  const trackRead = createReadTracker({ queue: composer.queue, notify, since: () => feed.queueConfig().queue.since });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !panel.hidden && state.base?.kind === 'task' && !state.current) draw(); });

  function messageDetails(view) {
    const box = element('div', 'details-messagecard');
    const card = versionCard(view);
    box.append(card);
    const source = chatOf(view.event)?.title ? `${accountTitle(chatOf(view.event).account)} · ${chatOf(view.event).title}` : SOURCES[sourceKey(view.event)] ?? view.event.source;
    box.append(element('p', 'details-meta', `${clock.format(new Date(view.event.ts))} · ${source}${view.edited ? ' · изменено' : ''}`));
    if (view.tags.length) box.append(element('p', 'details-meta', view.tags.join(' ')));
    box.append(element('p', 'picker-section', 'Задачи'));
    const tasks = view.taskIds.map((id) => tasksById().get(id)).filter(Boolean);
    for (const task of tasks) {
      const row = element('button', `task-row ${task.status}`);
      row.type = 'button';
      row.append(element('span', 'task-title', task.title), element('span', 'task-meta', STATUSES[task.status] ?? task.status));
      row.onclick = () => d.openTask(task.id);
      box.append(row);
    }
    if (!tasks.length) {
      const make = element('button', 'link-button', 'Сделать задачей');
      make.type = 'button';
      make.onclick = () => createFrom(view);
      box.append(make);
    }
    requestAnimationFrame(() => card.ready?.());
    return box;
  }

  // While a name is typed or a list of choices is open in the panel, a live update waits (holdrender.js).
  const holdPanel = holdRender(panel, () => draw());

  // Google Calendar events for the plan and the event window (planevents.js).
  const calendar = createPlanCalendar({ notify, redraw: () => { if (!state.current && state.base?.kind === 'planner') draw(); } });

  function draw() {
    keepTyping(panel, drawPanel);
    d.drawTrail();
  }
  function drawPanel() {
    document.body.classList.toggle('panel-busy', Boolean(state.taskId || state.sideId || state.current)); // a board gives the column back without it (wide.css)
    onRender(); // the view switch counts the open task's conversations
    if (panel.hidden) return;
    closeButton.hidden = isWide() && !state.current && !state.sideId; // a wide column stays; × closes what was opened in it, the way back too
    closeButton.setAttribute('aria-label', isWide() && (state.current || state.sideId) ? 'Закрыть' : 'Закрыть панель');
    const current = state.current;
    if (!current) { drawBase(); return; }
    state.base = null; // the base is drawn again, from its top, once the card goes
    clearHeadTools();
    const scroll = body.scrollTop;
    const typing = Boolean(document.activeElement?.closest?.('.checklist-add')); // adding items one after another
    if (current.kind === 'person' || current.kind === 'counterparty') {
      // The directory's cards (contacts design §6).
      const dir = directory();
      const cardCtx = personCtx(dir);
      if (current.kind === 'person' && editingPerson() === current.id) return; // the fields being typed into stay
      const item = current.kind === 'person' ? personById(dir.people, current.id) : dir.counterparties.find((entry) => entry.id === current.id);
      // Just created: the feed folds it on its next render, which redraws this panel.
      if (!item) { heading.textContent = 'Сохраняется…'; body.replaceChildren(); return; }
      heading.textContent = current.kind === 'person' ? 'Контакт' : 'Контрагент'; // the card's first field names them
      body.replaceChildren(current.kind === 'person' ? personCard(item, cardCtx) : counterpartyCard(item, cardCtx));
    } else if (current.kind === 'chat') {
      // A person known only by their chat (a number nobody named yet): the chat's card, one step deeper (owner, 2026-12-24).
      const conversation = feed.conversations().find((item) => item.key === current.id);
      if (!conversation) { close(); return; }
      heading.textContent = 'Контакт';
      body.replaceChildren(...convContextNodes(conversation, chatCtxOf(true)));
    } else {
      const view = feed.view(current.id);
      if (!view) { close(); return; }
      heading.textContent = 'Сообщение';
      body.replaceChildren(messageDetails(view));
    }
    body.scrollTop = scroll;
    if (typing) body.querySelector('.checklist-add input')?.focus({ preventScroll: true });
  }

  // What the card of a chat needs (convcontext.js): the open chat's, or one opened deeper in the panel (`deep`).
  function chatCtxOf(deep = false) {
    return { people: feed.people(), counterparties: feed.counterparties(), conversations: feed.conversations(), tasks: feed.tasks(),
      queueConfig: feed.queueConfig(), quick: chat.quick?.(), onPerson: () => chat.person?.(), openCounterparty: deep ? (id) => d.deeper(() => openCounterparty(id)) : openCounterparty,
      openTask: deep ? (id) => d.deeperTask(id) : d.openTask, openChat: reach.openChat, writeTo: chat.writeTo, notify, onLeave: () => chat.leave?.() };
  }

  // What a person card needs from here (contacts design §6).
  function personCtx(dir) {
    return { ...dir, ...reach, notify, profileLabels: config.contact_profile, retryMs: config.retry_initial_ms, updateProfile: (id, change) => queue(makePersonChange(id, change)), emailMarks: config.email_marks ?? [], conversations: feed.conversations(), tasks: feed.tasks(),
      views: feed.views(), openNote, onOpenPerson: (id) => d.deeper(() => openPerson(id)), onOpenCounterparty: (id) => d.deeper(() => openCounterparty(id)), onOpenTask: (id) => d.deeperTask(id),
      known: composer.knownRecipients?.() ?? [], lookups: composer.recipientLookups?.() ?? {} };
  }

  // ⚡ ⋯ ⤢ of a task beside the list stand in the panel's head (detailsside.js headTools); any other base takes them off.
  function clearHeadTools() { for (const node of closeButton.parentElement.querySelectorAll(':scope > .head-tool')) node.remove(); }

  // The base: what the centre has chosen (contextpanel.js). A note being edited is not drawn again.
  function drawBase() {
    const { mode, conversation } = context();
    if (mode !== 'notes') state.noteId = null;
    const noteId = state.noteId;
    if (noteId && (!feed.view(noteId) || feed.view(noteId).deleted || feed.view(noteId).archived)) state.noteId = null;
    if (mode === 'notes') {
      for (const card of document.querySelectorAll('.note-card')) card.classList.toggle('chosen', card.dataset.note === state.noteId);
    }
    if (state.sideId && (!feed.task(state.sideId) || (!state.taskId && !state.trail.length && !sideFits({ wide: isWide(), mode, conversation })))) state.sideId = null;
    const chatTask = conversation && chat.selectedTask?.() && feed.task(chat.selectedTask()) ? chat.selectedTask() : null;
    const next = contextOf({ mode, task: isWide() ? state.sideId : state.taskId ?? state.sideId, conversation: conversation?.key ?? null, chatTask, note: state.noteId, wide: isWide() });
    const same = sameContext(state.base, next);
    heading.textContent = next.kind === 'hint' ? HINT_HEADINGS[next.id] : HEADINGS[next.kind];
    if (next.kind === 'note') {
      if (same && body.querySelector('.note-inline')) return;
      state.base = next;
      body.scrollTop = 0;
      openNote?.({ view: feed.view(state.noteId), host: body, onClose: () => { state.noteId = null; draw(); } });
      return;
    }
    const scroll = same ? body.scrollTop : 0;
    state.base = next;
    clearHeadTools();
    if (next.kind === 'planner') {
      body.replaceChildren(dayPlan({ tasks: feed.tasks(), events: calendar.events(), calendars: calendar.titles(), onOpenTask: (id) => d.deeperTask(id), redraw: draw,
        canWrite: calendar.canWrite, onEvent: calendar.edit, onAddEvent: has('google') ? calendar.add : null }));
      void calendar.load();
    } else if (next.kind === 'task') {
      const side = isWide() || !state.taskId;
      const task = feed.task(next.id); // the task open beside the centre, or the open chat's selected task
      // An open chat's selected task: the card edited in place, its conversation is the centre (chatcard.js, owner 2026-12-30).
      const part = next.chat ? 'chat' : side ? 'side' : 'page';
      const drawn = task ? taskDetails(task, { ...d.cardCtx(task), ...(side || next.chat ? d.sideCtx(task, () => draw()) : {}), part, redraw: () => draw() }) : null;
      const adding = same && Boolean(document.activeElement?.closest?.('.checklist-add')) && body.contains(document.activeElement); // subtasks one after another
      body.replaceChildren(...(drawn ? [drawn.node] : []));
      if (adding) body.querySelector('.checklist-add input')?.focus({ preventScroll: true });
      if (drawn?.readable) trackRead(drawn.readable.conversation, drawn.readable.views);
      const talk = side && task && !cutOpen(task.id) ? body.querySelector('.cut-folded .cut-body > .card-talk') : null;
      if (talk) { body.scrollTop = 0; requestAnimationFrame(() => { talk.scrollTop = talk.scrollHeight; }); } // the conversation scrolls by itself: its newest in view
      if (side || next.chat) d.headTools(next.id); // ⚡ ⋯ beside «Задача» and ×
    } else if (next.kind === 'conversation') {
      const chatCtx = chatCtxOf();
      // A chat with a known person is their card (owner, 2026-12-15); a number nobody named yet or a group — the chat.
      const dir = directory();
      const known = chatContact(conversation, chatCtx).person;
      const person = known && known.status !== 'deleted' ? personById(dir.people, known.id) ?? known : null;
      if (person && same && editingPerson() === person.id) return; // the fields being typed into stay
      heading.textContent = person ? 'Контакт' : heading.textContent;
      if (person) body.replaceChildren(personCard(person, { ...personCtx(dir), writeTo: chat.writeTo,
        chat: { acts: chatActs(conversation, chatCtx), newTask: newTaskForm(conversation, chatCtx) } }));
      else body.replaceChildren(...convContextNodes(conversation, chatCtx));
    } else if (next.kind === 'contacts') {
      // The chat list with no chat open (owner, 2026-12-30): the latest contacts, the archived ones too, newest first, pages
      // coming as the list scrolls (contactspanel.js); a tap opens their chat.
      if (same && body.contains(document.activeElement) && document.activeElement.matches('input')) return; // a search being typed stays
      const dir = directory();
      body.replaceChildren(...contactsNodes({ people: dir.people, conversations: feed.conversations(), counterparties: dir.counterparties, state: recentState,
        onOpen: (contact) => { if (contact.key) reach.openChat?.(contact.key); else if (contact.id) openPerson(contact.id); } }));
    } else {
      body.replaceChildren(hintNode(next.id, { onNewNote: openNote ? () => openNote({}) : null }));
    }
    body.scrollTop = scroll;
  }
  const recentState = {}; // the search and how many contacts are shown, across redraws

  // The panel slides out on a phone (a column of its own on a wide screen).
  function slideOut() {
    panel.hidden = false;
    if (isWide()) return;
    place();
    backdrop.hidden = false;
    void panel.offsetWidth; // the closed position first, so the opening slides in
    panel.classList.add('open');
    if (!history.state?.details) history.pushState({ ...(state.taskId ? { task: true, talk: Boolean(d.talkState()) } : {}), details: true }, '');
  }

  function show(next) {
    const same = state.current?.kind === next.kind && state.current?.id === next.id;
    state.current = next;
    slideOut();
    if (!state.taskId) composer.leaveTopic();
    draw();
    if (!same) body.scrollTop = 0;
  }

  // The base by itself: the top bar's button and the screen swipe from the right on a phone.
  const openPanel = () => { state.current = null; slideOut(); draw(); };
  // A tap on a task of the open chat (chatview.js): its card as the base, at the field of a new subtask (owner, 2026-12-30).
  const openChatCard = () => {
    state.trail = [];
    openPanel();
    requestAnimationFrame(() => body.querySelector('.chat-card .checklist-add input')?.focus());
  };
  const reopen = () => { if (isWide() || !panel.classList.contains('open')) openPanel(); return true; };
  const openMessage = (id) => show({ kind: 'message', id });
  // Over an open chat's selected task (owner, 2026-12-30) a person's card is a step deeper: «назад» returns to the task.
  const openPerson = (id) => (isWide() && state.base?.chat && !state.current ? d.deeper(() => show({ kind: 'person', id })) : show({ kind: 'person', id }));
  const openCounterparty = (id) => show({ kind: 'counterparty', id });
  // A note chosen in the list: edited in the panel of a wide screen (app.js keeps the window on a phone).
  const editNote = (id) => { state.noteId = id; state.current = null; draw(); };
  // The centre changed: a card over the base goes, the base follows (app.js after a view change).
  const contextChanged = () => { if (isWide()) { state.current = null; state.trail = []; } draw(); };
  // The chain title above a message: its first open task, else its latest task, else the message itself.
  function openFor(view) {
    const task = taskOfMessage(view, tasksById());
    if (task) d.openTask(task.id); else openMessage(view.id);
  }

  function hide() {
    if (isWide()) { state.trail = []; state.current = null; if (state.sideId) { d.closeSide(); return; } if (!state.taskId) composer.leaveTopic(); feed.render(); draw(); return; }
    if (panel.hidden) return;
    state.current = null;
    state.base = null;
    panel.classList.remove('open');
    backdrop.hidden = true;
    if (!state.taskId) composer.leaveTopic();
    feed.render(); // a completion card shown here goes back to the feed
    setTimeout(() => { if (!panel.classList.contains('open')) panel.hidden = true; }, 230);
  }

  function close() {
    hide();
    if (!isWide() && history.state?.details) history.back();
  }

  // A wide screen: a press anywhere outside the panel takes a card off its base (a menu or a window over it does not).
  document.addEventListener('click', (event) => {
    if (!isWide() || !state.current || state.trail.length || panel.contains(event.target)) return;
    if (event.target.closest?.('dialog, .recipient-sheet-layer, .pop-menu, .snooze-menu, .conv-choices, .note-window-layer, .toast')) return;
    state.current = null;
    draw();
  }, true);

  // «Сделать задачей»: a task of mine with this message; its details open to rename or reassign.
  // A message of a chat goes into a conversation of its own, named by this task (an own note does so by itself).
  async function createFrom(view) {
    const id = crypto.randomUUID();
    await save(id, ownTask(snippet(view).slice(0, 120), view.id));
    if (inChat(view) && !view.split) await composer.queue(makeCorrection(view.id, 'split')).catch((error) => notify(error.message));
    d.openTask(id);
  }

  closeButton.onclick = close;
  backdrop.onclick = close;

  return { draw, clearHeadTools, show, hide, close, openPanel, openChatCard, reopen, openMessage, openPerson, openCounterparty, editNote, contextChanged, openFor, createFrom,
    calendar, renderPanel: () => holdPanel() };
}
