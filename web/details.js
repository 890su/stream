// What was chosen by a tap (CONCEPT.md §5). A task opens on the main screen, over the list (#task-screen): since
// 2026-11-22 it reads like a conversation — the head with the cuts, the conversation with the chosen interlocutor
// (or the task's comments), the interlocutors at the bottom (taskdetails.js).
// The right panel follows the centre (contextpanel.js, owner 2026-12-06): a task list — the day plan (dayplan.js), an open
// task — its card (on a wide screen the centre keeps the title and the conversation), an open chat — its context
// (convcontext.js), a chosen note on a wide screen — its editing, else a hint. A message, a person or a counterparty opens
// over it: back, × or a press outside the panel returns to the base. A phone slides it out (a swipe from the right, the
// top bar's button); a left-to-right swipe closes it.
// While a task is open, the composer writes into it — to the person of its open conversation (cardpick.js), else a record of the task.
import { backStack } from './backclose.js';
import { placeEdges } from './edges.js';
import { makeTaskChange, makeCorrection, makePersonChange, makeCounterpartyChange, makeContextChange, ownTask } from './shared.js';
import { inChat } from './actions.js';
import { personCard, editingPerson } from './personcard.js';
import { personById } from './contactlinks.js';
import { barContext } from './tasksheet.js';
import { counterpartyCard } from './counterpartycard.js';
import { snippet, chatOf, sourceKey } from './projection.js';
import { STATUSES, taskOfMessage } from './taskfold.js';
import { accountTitle } from './tgbubble.js';
import { versionCard } from './versioncard.js';
import { taskDetails, namer } from './taskdetails.js';
import { openTaskEditor } from './taskeditor.js';
import { askRepeatMove } from './repeatmove.js';
import { reminderHint } from './push.js';
import { partyName } from './parties.js';
import { bindTalkSwipe, commentViews, continuable, messageParties, partyConversation } from './cardtalk.js';
import { setupCardTalk } from './cardpick.js';
import { openingFold } from './cardtabs.js';
import { setupCardPage } from './cardpagewire.js';
import { slideIn } from './swipezones.js';
import { isWide, onWideChange } from './layout.js';
import { holdRender } from './holdrender.js';
import { dayPlan } from './dayplan.js';
import { getSetting } from './db.js';
import { participants, openRolesOf } from './participants.js';
import { participantOptions, setupParticipantPicker } from './participantpicker.js';
import { joinTask } from './taskjoin.js';
import { cardChat } from './tasktalk.js';
import { acceptEvents } from './proposals.js';
import { rejectEvent, runRecheck } from './recheck.js';
import { contextOf, sameContext, HEADINGS, HINT_HEADINGS, hintNode } from './contextpanel.js';
import { convContextNodes, chatContact, chatActs, newTaskForm } from './convcontext.js';
import { setupTaskLink } from './tasklinkmenu.js';
import { has } from './features.js';
import { commentEntries } from './taskpanes.js';
import { taskReports } from './reportsheet.js';
import { taskMoves } from './taskmoves.js';
import { createPlanCalendar } from './planevents.js';
import { sideFits, neighbour, shownTaskIds, markShown, bindSideKeys } from './sidetask.js';
import { backTo, setupTrailHead, bindBackKeys } from './paneltrail.js';
import { panelInputs } from './panelinput.js';
import { boxButton } from './boxstep.js';
import { cutOpen, setCut } from './taskcut.js';
import { PARTY_LABELS } from './parties.js';
import { icon as drawIcon } from './icons.js';
import { personOf } from './contacts.js';

const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const SOURCES = { me: 'мои заметки', phone: 'телефон', system: 'система' };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// context() → { mode, conversation } of the centre; chat — { quick(), person(), leave() } of the open chat; openNote(opts) —
// the note opener (notewire.js), which edits in the panel with `host`.
export function setupDetails({ writer = () => null, feed, composer, notify, doneCards, config, quick, onRender = () => {}, openConversation = () => {}, reach = {},
  context = () => ({ mode: 'home', conversation: null }), chat = {}, openNote = null, works = () => null, orders = null }) {
  const panel = document.querySelector('#details');
  const backdrop = document.querySelector('#details-backdrop');
  const body = document.querySelector('#details-body');
  const heading = document.querySelector('#details-heading');
  let current = null; // a card over the base: { kind: 'message' | 'person' | 'counterparty', id }
  // The way into the panel of a computer (paneltrail.js): each step deeper keeps { sideId, current } of where it came from.
  let trail = [];
  let base = null; // the base last drawn (contextpanel.js contextOf)
  let noteId = null; // the note chosen to edit in the panel (a wide screen)
  const closeButton = document.querySelector('#details-close');
  const screen = document.querySelector('#task-screen');
  const screenBody = document.querySelector('#task-screen-body');
  const moreButton = document.querySelector('#task-screen-more');
  const taskHeading = document.querySelector('#task-screen-heading');
  let taskId = null; // the task open on the main screen
  let sideId = null; // the task beside the list of a wide screen (sidetask.js): the centre stays
  // The open tab of the card (cardtabs.js, owner 2026-12-24): 'page' | null (the talk); kept per task while
  // the app is open — a task opens on the one last open, from a chat on its talk.
  let fold = 'page';
  let shownTab = 'page'; // the tab last drawn: 'page' | 'talk' | 'process' (a wide centre of a task with nobody to talk with)
  let toEnd = 0; // until this time a redraw goes to the end of the page: a record was just written
  const folds = new Map();
  const setFold = (next) => { fold = next; if (taskId) folds.set(taskId, next); };
  const openParticipantPicker = setupParticipantPicker(document.querySelector('#task-participant-picker'));

  const save = (taskId, change) => composer.queue(makeTaskChange(taskId, change)).then(() => true, (error) => { notify(error.message); return false; });
  const tasksById = () => new Map(feed.tasks().map((task) => [task.id, task]));
  // The directory for «Кто контрагент?» and the cards (contacts design §6).
  const queue = (entry) => composer.queue(entry).catch((error) => { notify(error.message); throw error; });
  const directory = () => ({ counterparties: feed.counterparties(), people: feed.people(),
    saveCounterparty: (id, change) => queue(makeCounterpartyChange(id, change)), savePerson: (id, change) => queue(makePersonChange(id, change)).catch(() => {}),
    onOpen: (id) => openCounterparty(id) });

  const place = placeEdges; // the card and the panel end at the composer, and follow it (edges.js)

  // «+ Контекст» in the card: the event first, then the task points at it; resolves to the new id.
  async function createContext(title) {
    const id = crypto.randomUUID();
    try { await composer.queue(makeContextChange(id, { op: 'create', title })); } catch (error) { notify(error.message); return null; }
    return id;
  }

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
      row.onclick = () => openTask(task.id);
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
  // Each box holds its own redraws while something is typed or chosen in it (holdrender.js).
  const holdPanel = holdRender(panel, () => draw());
  const holdTask = holdRender(screen, () => keepTyping(screen, drawTask));
  const render = () => { holdPanel(); holdTask(); page.redrawSheet(); markShown(taskId ? null : sideId); };
  const redrawTask = () => drawTask();
  // The centre shows the conversation (a wide screen always does): its end stays in view; a page opens at its top.
  const talkShown = () => shownTab !== 'page';

  function addParticipant(task, anchor) {
    // Who the card shows already is not offered: its roles and the people of its messages.
    const shown = [...participants(task).map((item) => item.party), ...messageParties(task, feed.conversations())];
    const options = participantOptions({ conversations: feed.conversations(), recipients: composer.knownRecipients(),
      people: feed.people(), exclude: shown });
    openParticipantPicker(anchor, {
      options, limit: config.tasks?.card?.participant_suggestions ?? 6,
      onPick(party) {
        const current = feed.task(task.id);
        if (!current || participants(current).some((item) => item.party === party)) return;
        save(task.id, { op: 'update', roles: { members: [...(current.roles?.members ?? []), party] } });
        openRolesOf(task.id, 'chat', party); // a role is the next thing to say (participants.js)
      },
      onClose() {
        drawTask();
        screenBody.querySelector('.task-external-people .people-add')?.focus({ preventScroll: true });
      },
    });
  }

  // «+» in a conversation's line of interlocutors (chatview.js): the same picker, the pick joins the conversation's task.
  // `exclude` — who the line already shows; `onClose` — the picker is gone, the line may redraw.
  function addToTask(taskId, anchor, { exclude = [], onClose } = {}) {
    const task = feed.task(taskId);
    if (!task) return;
    const options = participantOptions({ conversations: feed.conversations(), recipients: composer.knownRecipients(),
      people: feed.people(), exclude: [...participants(task).map((item) => item.party), ...exclude] });
    openParticipantPicker(anchor, { options, limit: config.tasks?.card?.participant_suggestions ?? 6, onClose,
      onPick: (party) => joinTask({ taskId, party, name: options.find((item) => item.party === party)?.title ?? party,
        reachable: Boolean(cardChat(party, { conversations: feed.conversations() })), task: feed.task, save, notify }) });
  }

  // «Изменить» — Doit.im's edit window (taskeditor.js): one save of what changed.
  function editTask(task) {
    const views = feed.taskViews(task.id);
    const options = () => participantOptions({ conversations: feed.conversations(), recipients: composer.knownRecipients(), people: feed.people(), exclude: [] });
    openTaskEditor(task, { now: new Date(), projects: feed.projects(), contexts: feed.contexts(), knownTags: feed.knownTags?.() ?? [], newContext: createContext,
      assignOptions: options, nameOf: (party) => options().find((item) => item.party === party)?.title ?? partyName(party, views), pushHint: () => reminderHint({ notify }),
      save: async (change) => { const next = await askRepeatMove(task, change); if (next) await save(task.id, next); } });
  }

  // The task card on the main screen.
  function drawTask() {
    if (!taskId || screen.hidden) return;
    const task = feed.task(taskId);
    if (!task) { closeTask(); return; }
    const scroll = screenBody.scrollTop;
    const atEnd = screenBody.scrollHeight - scroll - screenBody.clientHeight < 80; // a chat: the newest stays in view
    const draft = document.activeElement?.matches('.checklist-add input') && screenBody.contains(document.activeElement) ? document.activeElement.value : null;
    // A computer shows the same view as its right panel (⤢, owner 2026-12-24): tabs and an input of its own, the main input hides.
    document.body.classList.toggle('centre-task', isWide());
    const drawn = taskDetails(task, { ...cardCtx(task), ...(isWide() ? { ...sideCtx(task, () => keepTyping(screen, drawTask)), part: 'side' } : { part: null }) });
    cardTalk.apply(drawn); // the composer's recipients and hint; the long press on «Отправить» lists its people
    shownTab = drawn.tab;
    screenBody.replaceChildren(drawn.node);
    finishTask(drawn, { scroll, atEnd, draft });
  }

  // What the card is drawn with: the centre's card and the right panel's page of a wide screen.
  function cardCtx(task) {
    return {
      views: feed.taskViews(task.id), bubble: (view) => feed.bubble(view), save: (change) => save(task.id, change), saveTo: save,
      notify, projects: feed.projects(), contexts: feed.contexts(), knownTags: feed.knownTags?.() ?? [], newContext: createContext, doneCards, fields: config.tasks?.report_fields ?? {}, cardSettings: config.tasks?.card,
      directory: directory(), bar: null,
      quick: quick ? barContext(task, { feed, quick, openConversation }) : null, // ⚡ beside the title
      conversations: feed.conversations(), tasksById: tasksById(), talk: cardTalk.state(), redraw: redrawTask, onFeed: () => cardTalk.feed(), onOpenChat: (party) => cardTalk.open(party),
      onChannel: cardTalk.channel,
      fold, onFold: (key) => { setFold(key); drawTask(); screenBody.scrollTop = 0; }, onShowTalk: showTalk,
      ...page.ctx(task), // the fields, ⋯, the dates in words (cardpagewire.js)
      orders, // the order bots of projects (orderline.js)
      works: works(), // the report lines of «Ход работы» (workswire.js)
      // A record is a note linked to the task (taskpanes.js); an event of the log opens its message.
      viewOf: (id) => feed.view(id) ?? null, onMessage: (id) => openMessage(id), onTask: (id) => openTask(id),
      onComment: async (text) => {
        try { for (const entry of await commentEntries(task, text)) await composer.queue(entry); return true; } catch (error) { notify(error.message); return false; }
      },
      onAdd: (anchor) => addParticipant(task, anchor),
      recheck: recheckContext(task),
      onDone: () => { if (['done', 'cancelled'].includes(task.status)) quick?.act(task, { status: 'todo' }, `Снова в работе: «${task.title}»`); else if (quick?.done(task) !== false) taskReports.offer?.(task); },
    };
  }

  function finishTask(drawn, { scroll, atEnd, draft }) {
    taskHeading.replaceChildren(...[Object.assign(document.createElement('span'), { className: 'visually-hidden', textContent: 'Задача: ' }), drawn.headline].filter(Boolean));
    // ← ⚡ ⋯ stand in a row of their own, ☐ and the title take the whole row under them (owner, 2026-12-24).
    // The icon tabs «Задача · Переписка» stand there too, after ←, as in the mock-up.
    for (const old of moreButton.parentElement.querySelectorAll(':scope > .card-now, :scope > .card-icon-tabs, :scope > .card-narrow')) old.remove();
    const row = isWide() ? screenBody.querySelector('.card-page-panel .card-title-row') : null;
    row?.querySelector('.card-page-tools')?.remove(); // the head's own ⋯ stands for it
    const now = (drawn.headline ?? row)?.querySelector(':scope > .card-now');
    if (now) moreButton.before(now);
    if (row) {
      // ⤡ — back into the right panel.
      const id = taskId;
      const narrow = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-button card-narrow', title: 'Вернуть в панель' });
      narrow.setAttribute('aria-label', 'Вернуть в панель');
      narrow.append(drawIcon('expand', 'ui-icon'));
      narrow.onclick = () => { closeTask(); openFresh(id); };
      (now ?? moreButton).before(narrow);
    }
    // The box of the task instead of a word (owner, 2026-12-24): a tap moves it, with a second step (boxstep.js).
    for (const old of moreButton.parentElement.querySelectorAll(':scope > .box-head')) old.remove();
    moreButton.parentElement.querySelector('#task-screen-back').after(boxHead(taskId));
    const written = shownTab === 'page' && Date.now() < toEnd; // the record just written shows
    const folded = screenBody.querySelector('.cut-folded .cut-body > .card-talk'); // the conversation under the cut scrolls by itself
    const chats = false;
    if (folded) requestAnimationFrame(() => { folded.scrollTop = folded.scrollHeight; });
    screenBody.scrollTop = written || chats || (atEnd && talkShown()) ? screenBody.scrollHeight : scroll; // else only the conversation keeps its end in view
    const input = screenBody.querySelector('.checklist-add input');
    if (input && draft !== null) {
      input.value = draft;
      input.dispatchEvent(new Event('input'));
      input.focus({ preventScroll: true });
    }
    // The input row changes height (its participants line hides under the card): the card's bottom moves with it, and a
    // card read at its end stays at its end — the last message and a broadcast's marks above the tiles.
    requestAnimationFrame(() => {
      const end = screenBody.scrollHeight - screenBody.scrollTop - screenBody.clientHeight < 80;
      place();
      if (written || chats || (end && talkShown())) screenBody.scrollTop = screenBody.scrollHeight;
    });
  }

  // «✨ Сверить с перепиской» (recheck.js): the request with its toast, the waiting proposals with ✓ ✕.
  let rechecking = null; // the task being rechecked: the button waits
  function recheckContext(task) {
    return {
      proposals: feed.rechecks(task.id), tasksById: tasksById(), busy: rechecking === task.id,
      run: async () => {
        if (rechecking) return;
        rechecking = task.id;
        notify('Сверяю с перепиской…');
        drawTask();
        try { notify(await runRecheck(task.id, { token: await getSetting('ownerToken') })); } finally { rechecking = null; }
        await feed.render().catch((error) => notify(error.message));
        drawTask();
      },
      accept: async (item) => {
        try { for (const entry of acceptEvents(item)) await composer.queue(entry); notify('Принято'); } catch (error) { notify(error.message); }
      },
      reject: (item) => composer.queue(rejectEvent(item, task.messages[0])).then(() => notify('Отклонено'), (error) => notify(error.message)),
    };
  }

  // The card's talk: who is chosen, what the composer sends to (cardpick.js).
  const cardTalk = setupCardTalk({ composer, notify, conversations: () => feed.conversations(), taskId: () => taskId, redraw: redrawTask, showTalk,
    onComments: () => { // a record of the task is written on its page: a phone's input, a field of its own in a wide screen's panel
      if (isWide()) { body.querySelector('.task-comment-input')?.focus(); return; }
      setFold('page'); drawTask(); screenBody.scrollTop = screenBody.scrollHeight;
    } });
  document.addEventListener('composer:sent', (event) => { if (taskId && event.detail?.task === taskId) { toEnd = Date.now() + 2500; drawTask(); } });
  // «Ответить» in the message menu of the card: that person alone, and the message quoted.
  const replyIn = (view) => { if (taskId) cardTalk.reply(view); };
  const recipientsOfCard = () => (taskId ? cardTalk.recipients() : null);
  // 🔗 «Связать» of the card (tasklinkmenu.js): a contact or chat, a note, a new note, the project.
  const linkTask = setupTaskLink({ views: () => feed.views(), save: (id, change) => save(id, change), addParticipant: (task, anchor) => addParticipant(task, anchor),
    openNote, move: (tasks) => taskMoves.move?.(tasks), notify });
  const page = setupCardPage({ feed, composer, quick, notify, config, doneCards, directory, save, createContext, editTask, linkTask, recheck: recheckContext, works,
    writeRecord: () => { const own = isWide() ? body.querySelector('.task-comment-input') : null; if (own) own.focus(); else { setFold('page'); drawTask(); composer.focus(); } }, openTask: (id) => openTask(id), redraw: () => { if (taskId) drawTask(); draw(); } });

  // 💬: the cuts fold, the conversation shows from its newest message.
  function showTalk() {
    setFold(null);
    drawTask();
    screenBody.scrollTop = screenBody.scrollHeight;
    composer.focusOnDesktop();
  }

  // What a message written in the card continues: in the comments the last comment (none yet — the composer adds it to
  // the task itself), else the task's last message of a conversation — so a comment never joins someone's chat.
  function topicLast(id) {
    const views = feed.taskViews(id);
    const notes = new Set(commentViews(views));
    if (cardTalk.chatNote()) return cardTalk.noteTarget();
    return continuable((cardTalk.commenting() ? [...notes] : views.filter((view) => !notes.has(view))).at(-1) ?? null);
  }

  function showTask(id) {
    const same = taskId === id;
    const wasOpen = Boolean(taskId);
    if (!wasOpen) cardTalk.enter();
    if (!same) { cardTalk.reset(); fold = openingFold({ remembered: folds.get(id), fromChat: feed.mode() === 'conversations' }); }
    taskId = id;
    place();
    screen.hidden = false;
    // On a phone the right panel gives way to the card. Over an open card its entry is popped (the card's own entry
    // stays under it); else it becomes the card's — a back of its own would race the card's entry and close the card.
    if (wasOpen && !same && history.state?.talk) history.go(history.state.details ? -2 : -1);
    else if (!isWide() && history.state?.details) { hide(); if (wasOpen) history.back(); else history.replaceState({ task: true }, ''); }
    else if (!history.state?.task) history.pushState({ task: true }, '');
    if (!isWide() && current) hide();
    if (isWide()) current = null; // the panel shows the task's card
    composer.enterTopic({ task: id, last: () => topicLast(id), chatNote: () => cardTalk.chatNote() }, 'Сообщение в задачу');
    onRender();
    drawTask();
    draw();
    if (!same) screenBody.scrollTop = talkShown() ? screenBody.scrollHeight : 0; // the newest messages, like a conversation; a page at its top
  }

  function hideTask() {
    if (!taskId) return;
    taskId = null;
    screen.hidden = true;
    screenBody.replaceChildren();
    document.body.classList.remove('centre-task');
    composer.leaveTopic();
    cardTalk.leave(); // the recipient goes back to what it was before the card; no several chats left chosen
    onRender();
    draw(); // the panel goes back to what the centre shows now
    feed.render(); // a completion card shown in the card goes back to the feed
  }

  function closeTask() {
    const had = Boolean(taskId);
    const state = history.state;
    hideTask();
    if (had && state?.task) history.go(-1 - Number(Boolean(state.talk)) - Number(Boolean(state.details)));
  }

  // Another view takes the screen: the card closes and its entry is popped first; resolves once that is done.
  function leaveTask() {
    if (!taskId) return Promise.resolve();
    if (!history.state?.task) { hideTask(); return Promise.resolve(); }
    return new Promise((resolve) => {
      const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
      const timer = setTimeout(done, 400);
      window.addEventListener('popstate', done);
      closeTask();
    });
  }

  // Google Calendar events for the plan and the event window (planevents.js).
  const calendar = createPlanCalendar({ notify, redraw: () => { if (!current && base?.kind === 'planner') draw(); } });

  // The input of a task's view keeps the cursor through a redraw (its words are kept by the task: sidetabs.js, quickwrite.js).
  const keepTyping = (host, redraw) => {
    const was = document.activeElement?.closest?.('.side-input') && host.contains(document.activeElement);
    redraw();
    const field = was ? host.querySelector('.side-input textarea') : null;
    if (field) { field.focus({ preventScroll: true }); field.setSelectionRange(field.value.length, field.value.length); }
  };
  function draw() {
    keepTyping(panel, drawPanel);
    trailHead.draw(isWide() ? trail.map(stepTitle) : []);
  }
  function drawPanel() {
    document.body.classList.toggle('panel-busy', Boolean(taskId || sideId || current)); // a board gives the column back without it (wide.css)
    onRender(); // the view switch counts the open task's conversations
    if (panel.hidden) return;
    closeButton.hidden = isWide() && !current && !sideId; // a wide column stays; × closes what was opened in it, the way back too
    closeButton.setAttribute('aria-label', isWide() && (current || sideId) ? 'Закрыть' : 'Закрыть панель');
    if (!current) { drawBase(); return; }
    base = null; // the base is drawn again, from its top, once the card goes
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
      queueConfig: feed.queueConfig(), quick: chat.quick?.(), onPerson: () => chat.person?.(), openCounterparty: deep ? (id) => deeper(() => openCounterparty(id)) : openCounterparty,
      openTask: deep ? (id) => deeperTask(id) : openTask, openChat: reach.openChat, writeTo: chat.writeTo, notify, onLeave: () => chat.leave?.() };
  }

  // What a person card needs from here (contacts design §6).
  function personCtx(dir) {
    return { ...dir, ...reach, notify, profileLabels: config.contact_profile, retryMs: config.retry_initial_ms, updateProfile: (id, change) => queue(makePersonChange(id, change)), emailMarks: config.email_marks ?? [], conversations: feed.conversations(), tasks: feed.tasks(),
      views: feed.views(), openNote, onOpenPerson: (id) => deeper(() => openPerson(id)), onOpenCounterparty: (id) => deeper(() => openCounterparty(id)), onOpenTask: (id) => deeperTask(id),
      known: composer.knownRecipients?.() ?? [], lookups: composer.recipientLookups?.() ?? {} };
  }

  // The base: what the centre has chosen (contextpanel.js). A note being edited is not drawn again.
  // A task beside the list (owner, 2026-12-24): ⚡ and ⋯ stand in the panel's head between «Задача» and ×, the checkbox and
  // the title have the row under it to themselves.
  function clearHeadTools() { for (const node of closeButton.parentElement.querySelectorAll(':scope > .head-tool')) node.remove(); }
  // The box of a task in a head: where it is, a tap moves it (boxstep.js).
  function boxHead(id) {
    if (!has('own')) { // the project app: the task's project, nothing to move it into (projectapp.js)
      const title = document.createElement('span');
      title.className = 'box-head task-head-project';
      title.textContent = feed.projects().find((item) => item.id === feed.task(id)?.project)?.title ?? (feed.task(id)?.given ? '' : 'Свои задачи');
      return title;
    }
    const nameOf = (party) => namer(directory(), feed.conversations(), feed.taskViews(id))(party);
    return boxButton(() => feed.task(id) ?? { id }, { act: (task, change, message) => (quick ? quick.act(task, change, message) : void save(task.id, { op: 'update', ...change })),
      projects: () => feed.projects(), goals: () => feed.goals?.() ?? [], nameOf,
      parties: (task) => participants(task).map((item) => item.party).filter((party) => party !== 'me' && !Object.hasOwn(PARTY_LABELS, party)),
      onField: (task, key) => page.ctx(task).onField(key) });
  }
  function headTools() {
    clearHeadTools();
    const row = body.querySelector('.card-page-panel .card-title-row');
    if (!row) return;
    heading.replaceChildren(boxHead(sideId));
    // ⤢ — the same view in the centre (owner, 2026-12-24): the panel gives it up.
    const id = sideId;
    const wide = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-button card-wide', title: 'Открыть в центре' });
    wide.setAttribute('aria-label', 'Открыть в центре');
    wide.append(drawIcon('expand', 'ui-icon'));
    wide.onclick = () => { trail = []; sideId = null; showTask(id); };
    for (const node of [wide, row.querySelector(':scope > .card-now'), row.querySelector('.card-page-tools .card-menu')].filter(Boolean)) {
      node.classList.add('head-tool');
      closeButton.before(node);
    }
    row.querySelector('.card-page-tools')?.remove();
  }

  function drawBase() {
    const { mode, conversation } = context();
    if (mode !== 'notes') noteId = null;
    if (noteId && (!feed.view(noteId) || feed.view(noteId).deleted || feed.view(noteId).archived)) noteId = null;
    if (mode === 'notes') {
      for (const card of document.querySelectorAll('.note-card')) card.classList.toggle('chosen', card.dataset.note === noteId);
    }
    if (sideId && (!feed.task(sideId) || (!taskId && !trail.length && !sideFits({ wide: isWide(), mode, conversation })))) sideId = null;
    const next = contextOf({ mode, task: isWide() ? sideId : taskId ?? sideId, conversation: conversation?.key ?? null, note: noteId, wide: isWide() });
    const same = sameContext(base, next);
    heading.textContent = next.kind === 'hint' ? HINT_HEADINGS[next.id] : HEADINGS[next.kind];
    if (next.kind === 'note') {
      if (same && body.querySelector('.note-inline')) return;
      base = next;
      body.scrollTop = 0;
      openNote?.({ view: feed.view(noteId), host: body, onClose: () => { noteId = null; draw(); } });
      return;
    }
    const scroll = same ? body.scrollTop : 0;
    base = next;
    clearHeadTools();
    if (next.kind === 'planner') {
      body.replaceChildren(dayPlan({ tasks: feed.tasks(), events: calendar.events(), calendars: calendar.titles(), onOpenTask: (id) => deeperTask(id), redraw: draw,
        canWrite: calendar.canWrite, onEvent: calendar.edit, onAddEvent: has('google') ? calendar.add : null }));
      void calendar.load();
    } else if (next.kind === 'task') {
      const side = isWide() || !taskId;
      const task = feed.task(isWide() ? sideId : taskId ?? sideId);
      body.replaceChildren(...(task ? [taskDetails(task, { ...cardCtx(task), ...(side ? sideCtx(task, () => draw()) : {}), part: side ? 'side' : 'page', redraw: () => draw() }).node] : []));
      const talk = side && task && !cutOpen(task.id) ? body.querySelector('.cut-folded .cut-body > .card-talk') : null;
      if (talk) { body.scrollTop = 0; requestAnimationFrame(() => { talk.scrollTop = talk.scrollHeight; }); } // the conversation scrolls by itself: its newest in view
      if (side) headTools(); // ⚡ ⋯ beside «Задача» and ×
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
    } else {
      body.replaceChildren(hintNode(next.id, { onNewNote: openNote ? () => openNote({}) : null }));
    }
    body.scrollTop = scroll;
  }

  // The panel slides out on a phone (a column of its own on a wide screen).
  function slideOut() {
    panel.hidden = false;
    if (isWide()) return;
    place();
    backdrop.hidden = false;
    void panel.offsetWidth; // the closed position first, so the opening slides in
    panel.classList.add('open');
    if (!history.state?.details) history.pushState({ ...(taskId ? { task: true, talk: Boolean(cardTalk.state()) } : {}), details: true }, '');
  }

  function show(next) {
    const same = current?.kind === next.kind && current?.id === next.id;
    current = next;
    slideOut();
    if (!taskId) composer.leaveTopic();
    draw();
    if (!same) body.scrollTop = 0;
  }

  // The base by itself: the top bar's button and the screen swipe from the right on a phone.
  const openPanel = () => { current = null; slideOut(); draw(); };
  const reopen = () => { if (isWide() || !panel.classList.contains('open')) openPanel(); return true; };
  // A task beside the list of a wide screen (sidetask.js), else the card over the centre; `whole` — the card anyway.
  const openTask = (id, { whole = false } = {}) => {
    const { mode, conversation } = context();
    if (whole || taskId || !sideFits({ wide: isWide(), mode, conversation })) { sideId = null; showTask(id); return; }
    sideId = id;
    current = null;
    base = null; // the panel opens at the task's top
    draw();
    markShown(sideId);
  };
  const closeSide = () => { if (!sideId) return; sideId = null; base = null; draw(); markShown(null); };
  // What a task's view on a computer adds (docs/plans/2026-12-24-desktop-task-tabs-prototype): a person's card one step deeper,
  // a task of the card, a subtask — deeper again; the input of its own (panelinput.js).
  const inputOf = panelInputs({ feed, composer, notify, writer });
  const sideCtx = (task, redraw) => ({
    onPerson: (party) => {
      const person = personOf(party, directory().people);
      const conversation = person ? null : partyConversation(party, feed.conversations());
      if (person) deeper(() => show({ kind: 'person', id: person.id }));
      else if (conversation) deeper(() => show({ kind: 'chat', id: conversation.key }));
      else notify('Карточки нет: у человека нет ни контакта, ни чата');
    },
    onTask: (id) => deeperTask(id),
    panelInput: inputOf(redraw),
  });
  // One step deeper: where it was is kept; a new choice on the left or in the list starts over (`openFresh`).
  function deeper(go) { if (isWide()) trail = [...trail, { sideId, current }]; go(); }
  function deeperTask(id) {
    if (!isWide()) { openTask(id); return; }
    deeper(() => { sideId = id; current = null; base = null; draw(); markShown(id); });
  }
  function goBack(index) {
    const to = backTo(trail, index);
    if (!to) return;
    trail = to.trail;
    sideId = to.step.sideId;
    current = to.step.current;
    base = null;
    draw();
    markShown(taskId ? null : sideId);
  }
  // The name of a step behind: the task, the person, the firm.
  function stepTitle({ sideId: id, current: card }) {
    if (card?.kind === 'person') return personById(directory().people, card.id)?.name ?? 'Контакт';
    if (card?.kind === 'counterparty') return directory().counterparties.find((item) => item.id === card.id)?.title ?? 'Организация';
    if (card?.kind === 'message') return 'Сообщение';
    if (card?.kind === 'chat') return feed.conversations().find((item) => item.key === card.id)?.title ?? 'Контакт';
    return (id && feed.task(id)?.title) || 'Начало';
  }
  const trailHead = setupTrailHead(panel, { onBack: (index) => goBack(index) });
  bindBackKeys({ active: () => isWide() && trail.length > 0, back: () => goBack() });
  // From the list, the left panel or a chat: the panel starts over.
  const openFresh = (id, options) => { trail = []; openTask(id, options); };
  bindSideKeys({ active: () => Boolean(sideId && !taskId && isWide()), close: closeSide,
    move: (step) => { const next = neighbour(shownTaskIds(), sideId, step); if (next) openTask(next); } });
  const openMessage = (id) => show({ kind: 'message', id });
  const openPerson = (id) => show({ kind: 'person', id });
  const openCounterparty = (id) => show({ kind: 'counterparty', id });
  // A note chosen in the list: edited in the panel of a wide screen (app.js keeps the window on a phone).
  const editNote = (id) => { noteId = id; current = null; draw(); };
  // The centre changed: a card over the base goes, the base follows (app.js after a view change).
  const contextChanged = () => { if (isWide()) { current = null; trail = []; } draw(); };
  // The chain title above a message: its first open task, else its latest task, else the message itself.
  function openFor(view) {
    const task = taskOfMessage(view, tasksById());
    if (task) openTask(task.id); else openMessage(view.id);
  }

  function hide() {
    if (isWide()) { trail = []; current = null; if (sideId) { closeSide(); return; } if (!taskId) composer.leaveTopic(); feed.render(); draw(); return; }
    if (panel.hidden) return;
    current = null;
    base = null;
    panel.classList.remove('open');
    backdrop.hidden = true;
    if (!taskId) composer.leaveTopic();
    feed.render(); // a completion card shown here goes back to the feed
    setTimeout(() => { if (!panel.classList.contains('open')) panel.hidden = true; }, 230);
  }

  function close() {
    hide();
    if (!isWide() && history.state?.details) history.back();
  }

  // A wide screen: a press anywhere outside the panel takes a card off its base (a menu or a window over it does not).
  document.addEventListener('click', (event) => {
    if (!isWide() || !current || trail.length || panel.contains(event.target)) return;
    if (event.target.closest?.('dialog, .recipient-sheet-layer, .pop-menu, .snooze-menu, .conv-choices, .note-window-layer, .toast')) return;
    current = null;
    draw();
  }, true);

  // «Сделать задачей»: a task of mine with this message; its details open to rename or reassign.
  // A message of a chat goes into a conversation of its own, named by this task (an own note does so by itself).
  async function createFrom(view) {
    const id = crypto.randomUUID();
    await save(id, ownTask(snippet(view).slice(0, 120), view.id));
    if (inChat(view) && !view.split) await composer.queue(makeCorrection(view.id, 'split')).catch((error) => notify(error.message));
    openTask(id);
  }

  closeButton.onclick = close;
  backdrop.onclick = close;
  window.addEventListener('popstate', () => {
    if (backStack?.covers()) return; // a window over another one closed: the card under them stays
    if (!isWide() && !history.state?.details) hide();
    if (taskId && !history.state?.task && !history.state?.details) hideTask();
  });
  // A phone's input taken folds the task's details up: the conversation is what is written to (taskcut.js).
  const foldOnInput = () => { if (taskId && !isWide() && cutOpen(taskId)) { setCut(taskId, false); drawTask(); } };
  document.querySelector('#message').addEventListener('focus', foldOnInput);
  document.querySelector('#message').addEventListener('input', foldOnInput);
  // «назад» in the head: from the card to where it was opened.
  document.querySelector('#task-screen-back').onclick = () => closeTask();
  // ⋯ of the head: everything that is not a field (taskmenu.js).
  moreButton.onclick = () => { const task = taskId ? feed.task(taskId) : null; if (task) page.menu(task, moreButton); };
  bindTalkSwipe(screen, () => Boolean(taskId && cardTalk.state() && shownTab === 'talk'), (step) => {
    if (cardTalk.swipe(step)) slideIn(screenBody.querySelector('.card-talk'), step > 0 ? 'next' : 'prev');
  });
  // Crossing the breakpoint: a column of its own, or a panel that slides over the feed.
  const dock = (wide) => {
    panel.classList.remove('open'); backdrop.hidden = true;
    if (taskId) drawTask(); // an open task is split on a wide screen and whole on a narrow one
    if (wide) { panel.hidden = false; render(); return; }
    if (current) { current = null; if (!taskId) composer.leaveTopic(); }
    sideId = null;
    panel.hidden = true;
  };
  onWideChange(dock);
  if (isWide()) dock(true);

  // A phone's button of the right panel in the top bar: out, and away again.
  document.querySelector('#planner-button').onclick = () => (!isWide() && panel.classList.contains('open') ? close() : openPanel());

  return { render, openTask: openFresh, addToTask, openMessage, openPerson, openCounterparty, openPanel, editNote, contextChanged, openFor, createFrom, close, closeTask, leaveTask, reopen,
    current: () => (taskId ? { kind: 'task', id: taskId } : current), side: () => (taskId ? null : sideId), taskOpen: () => Boolean(taskId), screen,
    panel, isOpen: () => !isWide() && panel.classList.contains('open'), recipientsOfCard, replyIn,
    // The task the main input writes to when what is typed is not a word to someone: the open one, or the one beside its list.
    writesTo: () => (taskId ? (cardTalk.commenting() ? taskId : null) : isWide() ? null : sideId), // a computer's task view has its own input
    calendar, // the Google Calendar events and their window, for the boxes' lists too (boxevents.js)
    planEvents: async () => { await calendar.load(); return calendar.busy(); } }; // the morning planning's free time (morningreview.js)
}
