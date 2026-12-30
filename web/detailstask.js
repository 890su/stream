// The task open on the main screen (#task-screen, docs/architecture/task-page.md): drawn by taskDetails (taskdetails.js) — `part: null`
// on a phone, `'side'` in a computer's centre (⤢) — with its head (the box, ⚡, ⋯, ⤡), the card's talk (cardpick.js), the page's fields
// and ⋯ (cardpagewire.js), «Изменить», «Связать», the participant picker and «✨ Сверить с перепиской». Opening and closing it
// keeps the history entries of a phone in step. A part of details.js: `d` holds what is shared and the other parts' functions
// (read when used: they are set up after this one), `state` — the open task, the side task, the card over the panel.
import { barContext } from './tasksheet.js';
import { taskDetails, namer } from './taskdetails.js';
import { openTaskEditor } from './taskeditor.js';
import { askRepeatMove } from './repeatmove.js';
import { reminderHint } from './push.js';
import { partyName, PARTY_LABELS } from './parties.js';
import { bindTalkSwipe, commentViews, continuable, messageParties } from './cardtalk.js';
import { setupCardTalk } from './cardpick.js';
import { openingFold } from './cardtabs.js';
import { setupCardPage } from './cardpagewire.js';
import { slideIn } from './swipezones.js';
import { isWide } from './layout.js';
import { holdRender } from './holdrender.js';
import { getSetting } from './db.js';
import { participants, openRolesOf } from './participants.js';
import { participantOptions, setupParticipantPicker } from './participantpicker.js';
import { joinTask } from './taskjoin.js';
import { makePersonChange } from './shared.js';
import { cardChat } from './tasktalk.js';
import { acceptEvents } from './proposals.js';
import { rejectEvent, runRecheck } from './recheck.js';
import { setupTaskLink } from './tasklinkmenu.js';
import { has } from './features.js';
import { commentEntries } from './taskpanes.js';
import { taskReports } from './reportsheet.js';
import { taskMoves } from './taskmoves.js';
import { boxButton } from './boxstep.js';
import { cutOpen, setCut } from './taskcut.js';
import { icon as drawIcon } from './icons.js';

export function setupMainTask(d, state) {
  const { feed, composer, notify, doneCards, config, quick, onRender, openConversation, openNote, works, orders,
    body, screen, screenBody, moreButton, taskHeading, save, tasksById, directory, createContext, place, keepTyping } = d;
  // The open view of the card (cardtabs.js, owner 2026-12-24): 'page' | null (the talk); kept per task while
  // the app is open — a task opens on the one last open, from a chat on its talk.
  let fold = 'page';
  let shownTab = 'page'; // the view last drawn: 'page' | 'talk'
  let toEnd = 0; // until this time a redraw goes to the end of the page: a record was just written
  const folds = new Map();
  const setFold = (next) => { fold = next; if (state.taskId) folds.set(state.taskId, next); };
  const openParticipantPicker = setupParticipantPicker(document.querySelector('#task-participant-picker'));

  // While a name is typed or a list of choices is open in the card, a live update waits (holdrender.js).
  const holdTask = holdRender(screen, () => keepTyping(screen, drawTask));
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
  // `newContact` (a chat's task line, owner 2026-12-30): a typed number nobody has becomes a contact and joins the task.
  function addToTask(taskId, anchor, { exclude = [], onClose, newContact = false } = {}) {
    const task = feed.task(taskId);
    if (!task) return;
    const options = participantOptions({ conversations: feed.conversations(), recipients: composer.knownRecipients(),
      people: feed.people(), exclude: [...participants(task).map((item) => item.party), ...exclude] });
    const join = (party, name) => joinTask({ taskId, party, name, reachable: Boolean(cardChat(party, { conversations: feed.conversations() })), task: feed.task, save, notify });
    const onNew = newContact ? async ({ name, phone, party }) => {
      try { await composer.queue(makePersonChange(crypto.randomUUID(), { op: 'create', name, phones: [phone] })); } catch (error) { notify(error.message); return; }
      join(party, name);
    } : null;
    openParticipantPicker(anchor, { options, limit: config.tasks?.card?.participant_suggestions ?? 6, onClose, onNew,
      onPick: (party) => join(party, options.find((item) => item.party === party)?.title ?? party) });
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
    if (!state.taskId || screen.hidden) return;
    const task = feed.task(state.taskId);
    if (!task) { closeTask(); return; }
    const scroll = screenBody.scrollTop;
    const atEnd = screenBody.scrollHeight - scroll - screenBody.clientHeight < 80; // a chat: the newest stays in view
    const draft = document.activeElement?.matches('.checklist-add input') && screenBody.contains(document.activeElement) ? document.activeElement.value : null;
    // A computer shows the same view as its right panel (⤢, owner 2026-12-24): an input of its own, the main input hides.
    document.body.classList.toggle('centre-task', isWide());
    const drawn = taskDetails(task, { ...cardCtx(task), ...(isWide() ? { ...d.sideCtx(task, () => keepTyping(screen, drawTask)), part: 'side' } : { part: null }) });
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
      viewOf: (id) => feed.view(id) ?? null, onMessage: (id) => d.openMessage(id), onTask: (id) => d.openTask(id),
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
    for (const old of moreButton.parentElement.querySelectorAll(':scope > .card-now, :scope > .card-icon-tabs, :scope > .card-narrow')) old.remove();
    const row = isWide() ? screenBody.querySelector('.card-page-panel .card-title-row') : null;
    row?.querySelector('.card-page-tools')?.remove(); // the head's own ⋯ stands for it
    const now = (drawn.headline ?? row)?.querySelector(':scope > .card-now');
    if (now) moreButton.before(now);
    if (row) {
      // ⤡ — back into the right panel.
      const id = state.taskId;
      const narrow = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-button card-narrow', title: 'Вернуть в панель' });
      narrow.setAttribute('aria-label', 'Вернуть в панель');
      narrow.append(drawIcon('expand', 'ui-icon'));
      narrow.onclick = () => { closeTask(); d.openFresh(id); };
      (now ?? moreButton).before(narrow);
    }
    // The box of the task instead of a word (owner, 2026-12-24): a tap moves it, with a second step (boxstep.js).
    for (const old of moreButton.parentElement.querySelectorAll(':scope > .box-head')) old.remove();
    moreButton.parentElement.querySelector('#task-screen-back').after(boxHead(state.taskId));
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
  const cardTalk = setupCardTalk({ composer, notify, conversations: () => feed.conversations(), taskId: () => state.taskId, redraw: redrawTask, showTalk, since: () => feed.queueConfig().queue.since,
    onComments: () => { // a record of the task is written on its page: a phone's input, a field of its own in a wide screen's panel
      if (isWide()) { body.querySelector('.task-comment-input')?.focus(); return; }
      setFold('page'); drawTask(); screenBody.scrollTop = screenBody.scrollHeight;
    } });
  document.addEventListener('composer:sent', (event) => { if (state.taskId && event.detail?.task === state.taskId) { toEnd = Date.now() + 2500; drawTask(); } });
  // «Ответить» in the message menu of the card: that person alone, and the message quoted.
  const replyIn = (view) => { if (state.taskId) cardTalk.reply(view); };
  const recipientsOfCard = () => (state.taskId ? cardTalk.recipients() : null);
  // 🔗 «Связать» of the card (tasklinkmenu.js): a contact or chat, a note, a new note, the project.
  const linkTask = setupTaskLink({ views: () => feed.views(), save: (id, change) => save(id, change), addParticipant: (task, anchor) => addParticipant(task, anchor),
    openNote, move: (tasks) => taskMoves.move?.(tasks), notify });
  const page = setupCardPage({ feed, composer, quick, notify, config, doneCards, directory, save, createContext, editTask, linkTask, recheck: recheckContext, works,
    writeRecord: () => { const own = isWide() ? body.querySelector('.task-comment-input') : null; if (own) own.focus(); else { setFold('page'); drawTask(); composer.focus(); } }, openTask: (id) => d.openTask(id), redraw: () => { if (state.taskId) drawTask(); d.draw(); } });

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
    const same = state.taskId === id;
    const wasOpen = Boolean(state.taskId);
    if (!wasOpen) cardTalk.enter();
    if (!same) { cardTalk.reset(); fold = openingFold({ remembered: folds.get(id), fromChat: feed.mode() === 'conversations' }); }
    state.taskId = id;
    place();
    screen.hidden = false;
    // On a phone the right panel gives way to the card. Over an open card its entry is popped (the card's own entry
    // stays under it); else it becomes the card's — a back of its own would race the card's entry and close the card.
    if (wasOpen && !same && history.state?.talk) history.go(history.state.details ? -2 : -1);
    else if (!isWide() && history.state?.details) { d.hide(); if (wasOpen) history.back(); else history.replaceState({ task: true }, ''); }
    else if (!history.state?.task) history.pushState({ task: true }, '');
    if (!isWide() && state.current) d.hide();
    if (isWide()) state.current = null; // the panel shows the task's card
    composer.enterTopic({ task: id, last: () => topicLast(id), chatNote: () => cardTalk.chatNote() }, 'Сообщение в задачу');
    onRender();
    drawTask();
    d.draw();
    if (!same) screenBody.scrollTop = talkShown() ? screenBody.scrollHeight : 0; // the newest messages, like a conversation; a page at its top
  }

  function hideTask() {
    if (!state.taskId) return;
    state.taskId = null;
    screen.hidden = true;
    screenBody.replaceChildren();
    document.body.classList.remove('centre-task');
    composer.leaveTopic();
    cardTalk.leave(); // the recipient goes back to what it was before the card; no several chats left chosen
    onRender();
    d.draw(); // the panel goes back to what the centre shows now
    feed.render(); // a completion card shown in the card goes back to the feed
  }

  function closeTask() {
    const had = Boolean(state.taskId);
    const entry = history.state;
    hideTask();
    if (had && entry?.task) history.go(-1 - Number(Boolean(entry.talk)) - Number(Boolean(entry.details)));
  }

  // Another view takes the screen: the card closes and its entry is popped first; resolves once that is done.
  function leaveTask() {
    if (!state.taskId) return Promise.resolve();
    if (!history.state?.task) { hideTask(); return Promise.resolve(); }
    return new Promise((resolve) => {
      const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
      const timer = setTimeout(done, 400);
      window.addEventListener('popstate', done);
      closeTask();
    });
  }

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

  // A phone's input taken folds the task's details up: the conversation is what is written to (taskcut.js).
  const foldOnInput = () => { if (state.taskId && !isWide() && cutOpen(state.taskId)) { setCut(state.taskId, false); drawTask(); } };
  document.querySelector('#message').addEventListener('focus', foldOnInput);
  document.querySelector('#message').addEventListener('input', foldOnInput);
  // «назад» in the head: from the card to where it was opened.
  document.querySelector('#task-screen-back').onclick = () => closeTask();
  // ⋯ of the head: everything that is not a field (taskmenu.js).
  moreButton.onclick = () => { const task = state.taskId ? feed.task(state.taskId) : null; if (task) page.menu(task, moreButton); };
  bindTalkSwipe(screen, () => Boolean(state.taskId && cardTalk.state() && shownTab === 'talk'), (step) => {
    if (cardTalk.swipe(step)) slideIn(screenBody.querySelector('.card-talk'), step > 0 ? 'next' : 'prev');
  });

  // A live update: the card waits while typed into, then the open field sheet (cardpagewire.js).
  const renderTask = () => { holdTask(); page.redrawSheet(); };
  return { drawTask, cardCtx, showTask, hideTask, closeTask, leaveTask, addToTask, boxHead, replyIn, recipientsOfCard, renderTask,
    talkState: () => cardTalk.state(), commenting: () => cardTalk.commenting() };
}
