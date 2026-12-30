// Keep the conversation header and composer in sync with the current person and their raw chats.
import { backStack } from './backclose.js';
import { setupChatRoutes } from './channelpicker.js';
import { keepsConversation } from './viewswitch.js';
import { noteCount } from './notes.js';
import { paintNoteButton } from './notemode.js';
import { conversationChannelInfos, channelBadge } from './channels.js';
import { chatOf, snippet } from './projection.js';
import { makeTaskChange, makePersonChange, ownTask } from './shared.js';
import { chatPerson, chatProof } from './contactlinks.js';
import { personFromConversation } from './personcard.js';
import { reveal, conceal } from './motion.js';
import { setupPeopleRow } from './peoplerow.js';
import { taskPeople } from './taskpeople.js';
import { personOf } from './contacts.js';
import { conversationParty, messageParties } from './cardtalk.js';
import { snoozeMenu } from './snooze.js';
import { topicOf } from './topic.js';
import { topicLine } from './cardhead.js';
import { tileFacts, tileTask } from './convlist.js';
import { chatTasks } from './chatlinks.js';
import { chatTaskLine } from './chattasks.js';
import { chosenTasks } from './chattask.js';
import { openDoneSheet } from './donesheet.js';
import { answerEvents, conversationQuestions } from './askline.js';
import { pendingDraft, draftLine } from './taskdraft.js';
import { createReadTracker } from './convquick.js';
import { headParts } from './chathead.js';

const $ = (selector) => document.querySelector(selector);

// One conversation (CONCEPT.md §2.5, §5): the head of its card on top (design 2026-11-21, reworked 2026-12-30 —
// docs/plans/2026-12-30-chat-section-design.md) — the channel icon of the reply (a tap chooses the channel and account,
// channelpicker.js) and who (a tap — the person's card), how long it waits with ⏱ ↧ 🗄, the task line (chattasks.js: link,
// done, the selected task, «Ещё X» with the chat's tasks), the other chats of the selected task (peoplerow.js), the AI's
// decisions (cardhead.js: questions, its offer with ✓ ✕), the folded details. In Беседы it is the conversation screen
// («назад» or the system back); in Задачи and Лента it is the contact filter (× removes it).
// The selected task (chattask.js) is what the right panel shows and where a reply or a note of this chat goes. The reply
// goes to the channel chosen by the icon, by default the chat of the latest incoming message; the round note button over
// the input makes the next record a note of the chat and the selected task. Own notes («Я») are plain notes.
// «Не отслеживать» for Telegram conversations.
export function setupChatView({ feed, composer, correct, notify, choosePerson, openTask = () => {}, openCard = () => {}, openPerson = () => {}, openCounterparty = () => {}, convQuick = null, queueConfig = null, onLeave = () => {}, goTo = () => {}, addToTask = () => {}, onSelect = () => {} }) {
  const bar = $('#chat-bar');
  let key = null;
  // The task chosen per conversation in this page's life: in the head's list, or brought from another chat of that task
  // (a tap on one of its people) — it stays while it is open, even when other tasks of the chat have newer messages.
  const picked = new Map(); // conversation key → task id
  const chatList = (conversation) => (conversation ? chosenTasks(conversation, chatTasks(conversation, feed.tasks()), feed.tasks(), picked.get(conversation.key) ?? null) : []);
  const rowTask = (conversation) => { const first = chatList(conversation)[0]; return first ? feed.task(first.id) ?? first : null; };
  const select = (conversation, id) => { if (!conversation || !id) return; picked.set(conversation.key, id); sync(); onSelect(); };
  // A tap on a task of the open chat — its title in the head, the line under a message (owner, 2026-12-30): the task is
  // chosen and the right panel shows its card at the field of a new subtask; the task's own screen with its chats does not open.
  const showCard = (id) => { const conversation = feed.conversation(); if (conversation) select(conversation, id); openCard(); };
  // «+» at the end of the line (owner, 2026-12-02; 2026-12-30 — in the head, a new contact by its number too): a contact joins
  // the selected task; who the line shows already is not offered.
  const addPerson = (conversation, task) => (!task ? null : {
    label: `Добавить собеседника в задачу «${task.title}»`,
    run: (button) => addToTask(task.id, button, { onClose: () => sync(), newContact: true,
      exclude: [conversationParty(conversation), ...messageParties(task, feed.conversations())].filter(Boolean) }),
  });
  const topic = { last: () => feed.conversation()?.views.filter((view) => !view.deleted).at(-1) };
  const routing = setupChatRoutes({ feed, composer, notify, topic, sync: () => sync() });
  const { picker, writeTo } = routing;
  const people = setupPeopleRow({ onAway: (other) => {
    const task = rowTask(feed.conversation());
    if (!task) return;
    picked.set(other.key, task.id);
    routing.remember(other.key, other.chat);
    goTo(other.key);
  } });
  // The AI's draft of an assignment (taskdraft.js): into the input once per task and stay, until sent or cleared (✕).
  const filled = new Map(); // task id → the text put into the input
  const dropFilled = () => { for (const text of filled.values()) composer.unfill(text); filled.clear(); }; // only an untouched prefill goes; text I edited is mine
  const showDraft = (conversation) => {
    const pending = conversation ? pendingDraft(conversation, feed.tasks(), feed.people()) : null;
    const box = $('#chat-draft');
    box.hidden = !pending;
    if (!pending) { box.replaceChildren(); filled.clear(); return; }
    box.replaceChildren(draftLine(pending, { onDismiss: async ({ task, text }) => {
      if (await save(task.id, { op: 'update', draft: '' })) { composer.unfill(text); filled.delete(task.id); }
    } }));
    if (!filled.has(pending.task.id) && composer.prefill(pending.text)) filled.set(pending.task.id, pending.text);
  };
  const detailsOpen = new Set(); // conversations whose details the owner unfolded (this session)
  // true when the change is queued; a failure is said and the act stops (no success toast after it).
  const save = (id, change) => composer.queue(makeTaskChange(id, change)).then(() => true, (error) => { notify(error.message); return false; });
  // The topic line's acts (cardhead.js); each with «Вернуть».
  const topicActs = {
    openTask: (id) => showCard(id),
    async create(title) {
      const conversation = feed.conversation();
      const waiting = (conversation?.queue?.pending ?? []).map((view) => view.id);
      const ids = waiting.length ? waiting : [topic.last()?.id].filter(Boolean);
      if (!ids.length) return;
      const id = crypto.randomUUID();
      if (!await save(id, { ...ownTask(title, ids[0]), add: ids })) return;
      notify(`Задача: «${title}»`, { label: 'Вернуть', run: () => save(id, { op: 'update', status: 'cancelled', remove: ids }).then(() => {}) });
    },
    async confirm(task) {
      if (!await save(task.id, { op: 'update', unconfirmed: false })) return;
      notify(`Задача подтверждена: «${task.title}»`, { label: 'Вернуть', run: () => save(task.id, { op: 'update', unconfirmed: true }).then(() => {}) });
    },
    async reject(task) {
      if (!await save(task.id, { op: 'update', status: 'cancelled' })) return;
      notify(`Без задачи: «${task.title}» отклонена`, { label: 'Вернуть', run: () => save(task.id, { op: 'update', status: task.status, unconfirmed: true }).then(() => {}) });
    },
    // An answer to the AI's question (askline.js): the chosen change and the answer, in this order.
    async answer(question, choice) {
      try { for (const entry of answerEvents(question, choice)) await composer.queue(entry); } catch (error) { notify(error.message); return false; }
      notify(choice.text !== undefined ? 'Ответ передан ИИ' : choice.kind === 'link' ? `Добавлено в «${feed.task(choice.taskId)?.title ?? 'запись'}»`
        : choice.kind === 'create' ? `Задача: «${choice.title}»` : 'Ответ: ничего не нужно');
      return true;
    },
    // «Make a task» of the open conversation: confirms the AI's offer, else a task of the waiting messages.
    async makeTask() {
      const conversation = feed.conversation();
      if (!conversation) return;
      const offered = topicOf(conversation).tasks.find((item) => item.unconfirmed);
      if (offered) { await topicActs.confirm(offered); return; }
      const source = topic.last();
      if (source) await topicActs.create(`${conversation.title}: ${snippet(source)}`.slice(0, 120));
    },
  };

  // The task line of the head (chattasks.js). A title being typed in its field survives live updates.
  const showTasks = (conversation) => {
    const box = $('#chat-tasks');
    box.hidden = !conversation;
    if (!conversation) { box.replaceChildren(); delete box.dataset.conversation; return; }
    const active = document.activeElement;
    if (box.dataset.conversation === conversation.key && box.contains(active) && active.tagName === 'INPUT') return;
    box.dataset.conversation = conversation.key;
    // The conversation as it is at the tap, not as it was drawn.
    const act = (run) => (...args) => { const current = feed.conversation(); if (current && convQuick) run(current, ...args); };
    const tasks = chatList(conversation);
    const guessed = Boolean(tileTask(conversation)?.guessed) && tasks[0]?.id === tileTask(conversation)?.task?.id;
    box.replaceChildren(chatTaskLine({ conversation, tasks, guessed, on: {
      openTask: showCard,
      select: act((current, task) => select(current, task.id)),
      // «Готово» asks how it went and for the report first (donesheet.js, owner 2026-12-30); closed without a choice — nothing.
      done: async (task) => { const sheet = await openDoneSheet(task); if (sheet) convQuick?.done(task, sheet); else sync(); },
      create: act(async (current, title, carried) => {
        const id = await convQuick.newTask(current, title, carried?.note);
        if (id && carried) composer.taken(carried.text);
        if (typeof id === 'string') select(current, id);
      }),
      typed: () => composer.draftText(),
      chooseLink: act((current) => convQuick.chooseLink(current)),
      unlink: act((current) => convQuick.unlink(current)),
      unlinkTask: act((current, task) => convQuick.unlinkTask(current, task)),
    } }));
  };

  // The bar follows the view: «назад» in Беседы, × elsewhere.
  const sync = () => {
    if (!key) return;
    const conversation = feed.conversation();
    const inList = feed.mode() === 'conversations';
    $('#chat-back').hidden = !inList;
    $('#chat-close').hidden = inList;
    const chat = conversation?.reply ?? null;
    const channels = conversationChannelInfos(conversation);
    // One row (review 2026-12-01): the name, the channel quiet beside it; under it the task or how long it waits.
    const name = document.createElement('span');
    name.className = 'chat-name';
    name.textContent = conversation?.title ?? 'Чат';
    // The reply's channel on the left (owner, 2026-12-30): a personal chat with routes — the icon that chooses them;
    // otherwise (a group, a chat nobody can be answered in) the conversation's channels stay quiet beside the name.
    const route = conversation && key !== 'me' ? picker(conversation) : null;
    $('#chat-route').replaceChildren(...(route ? [route] : []));
    $('#chat-route').hidden = !route;
    const channel = document.createElement('span');
    channel.className = 'chat-channel';
    if (!route && !conversation?.person) channel.append(...channels.map((item) => channelBadge(item, undefined, 17)));
    $('#chat-title').replaceChildren(name, ...(channel.childNodes.length ? [channel] : []));
    $('#chat-title').setAttribute('aria-label', `${conversation?.title ?? 'Чат'}: карточка собеседника`);
    // The topic line and the facts: own notes and task notes have no topic of their own; the AI's questions show in
    // any conversation, «Я» included.
    const topical = conversation && key !== 'me' && !key.startsWith('task:');
    const questions = conversation ? conversationQuestions(conversation, feed.questions()) : [];
    // A title being typed in «+ задача…» and an open «Своими словами…» field survive live updates (askline.js blurs it
    // when the answer is sent).
    const active = document.activeElement;
    const typing = $('#chat-topic').contains(active) && Boolean(active.value || active.classList.contains('ask-input'));
    const tasksById = new Map(feed.tasks().map((task) => [task.id, task]));
    const facts = conversation?.queue?.waiting ? tileFacts(conversation, { now: new Date(), hotHours: 2, counterparties: feed.counterparties() }) : null;
    const topicNow = topical ? topicOf(conversation) : null;
    const head = headParts({ topic: topicNow, questions, facts, snoozed: Boolean(conversation?.queue?.snoozedUntil) });
    const sub = $('#chat-sub');
    sub.hidden = !head.sub;
    sub.textContent = head.sub ?? '';
    sub.onclick = () => $('#chat-more').click();
    showTasks(topical ? conversation : null);
    paintNoteButton($('#chat-notes'), { count: noteCount(conversation?.views ?? []), mode: feed.noteMode(), onPick: async (next) => { await feed.setNoteMode(next); sync(); } });
    // The topic line keeps its own row only for a decision: the AI's question or its task with ✓ ✕.
    if (!typing) $('#chat-topic').replaceChildren(...(head.row ? [topicLine({ topic: topicNow, on: topicActs, questions, tasksById })] : []));
    $('#chat-topic').hidden = !head.row;
    $('#chat-task').hidden = !topical || Boolean(topicNow?.tasks.length);
    const unfolded = detailsOpen.has(key);
    $('#chat-details').hidden = !unfolded;
    $('#chat-more').setAttribute('aria-expanded', String(unfolded));
    // A personal chat opens in the Telegram app by the user id; a group has no such link.
    const app = $('#chat-app');
    app.hidden = !chat || chat.group || !['by', 'pl'].includes(chat.account) || conversation.parts?.length > 1;
    app.href = chat && !chat.group ? `tg://user?id=${chat.chat_id}` : '#';
    $('#chat-untrack').hidden = !key.startsWith('tg:') || conversation?.parts?.length > 1;
    // The queue (CONCEPT.md §2.5): «прочитал, но откладываю» — only for a conversation with someone, only in Беседы.
    for (const id of ['#chat-snooze', '#chat-requeue', '#chat-archive']) $(id).hidden = !inList || key === 'me' || key.startsWith('task:');
    $('#chat-person').hidden = !chatProof(conversation);
    const shownTask = rowTask(conversation);
    routing.steer();
    // A tile is named by the directory (the person's name over a bare number, owner 2026-12-30).
    const others = taskPeople(shownTask, conversation, feed.conversations()).map((other) => {
      const name = personOf(other.party, feed.people())?.name;
      return name ? { ...other, chat: { ...other.chat, title: name } } : other;
    });
    people.render(conversation, others, addPerson(conversation, shownTask));
    paintNoteOnce(conversation);
    showDraft(conversation);
    markRead(conversation, inList);
  };

  // The round note button over the input (owner, 2026-12-30): pressed — the next record is a note of the chat and its
  // selected task; a chat nobody can be answered in only writes notes, the button shows that.
  const noteOnce = $('#note-once');
  const paintNoteOnce = (conversation) => {
    noteOnce.hidden = !conversation || conversation.key === 'me';
    if (noteOnce.hidden) return;
    const task = rowTask(conversation);
    const on = routing.notingNow(conversation);
    noteOnce.setAttribute('aria-pressed', String(on));
    noteOnce.classList.toggle('on', on);
    const label = `Заметка в чат${task ? ` и задачу «${task.title}»` : ''}${on ? ': следующая запись — заметка' : ''}`;
    noteOnce.title = label;
    noteOnce.setAttribute('aria-label', label);
  };
  noteOnce.onclick = () => {
    const conversation = feed.conversation();
    if (!conversation) return;
    const on = routing.notingNow(conversation);
    if (on && !routing.picker(conversation) && !conversation.reply) { notify('Ответить в этот чат нельзя: запись останется заметкой'); return; }
    routing.noteOnce(!on);
  };

  // Only messages actually shown in an open conversation are eligible, never a queue tile or a background tab.
  const trackRead = createReadTracker({ queue: composer.queue, notify, since: () => feed.queueConfig().queue.since });
  const markRead = (conversation, inList) => {
    if (!inList || !conversation || document.hidden) return;
    for (const part of conversation.parts ?? [conversation]) trackRead(part, feed.visible());
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && key) sync(); });

  // The drawer closes by going back in history; a new entry pushed before that back lands would be popped by it.
  const settled = () => new Promise((resolve) => {
    if (!history.state?.drawer) { resolve(); return; }
    const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 400);
    window.addEventListener('popstate', done);
  });

  const open = async (next) => {
    if (!next) return;
    await settled();
    // One history entry per stay in conversations: the system back returns to the list.
    if (!history.state?.conversation) history.pushState({ conversation: true }, '');
    if (next !== key) { routing.reset(key); dropFilled(); }
    key = next;
    document.body.classList.add('in-chat'); // a phone shows the conversation's own row instead of the app's (CSS)
    await feed.openConversation(next);
    reveal(bar, 'translateY(-8px)');
    sync();
    composer.focusOnDesktop();
  };
  const close = async () => {
    if (!key) return;
    routing.reset();
    key = null;
    conceal(bar, 'translateY(-8px)');
    people.render(null);
    paintNoteOnce(null);
    $('#chat-route').hidden = true;
    dropFilled();
    $('#chat-draft').hidden = true;
    showTasks(null);
    document.body.classList.remove('in-chat');
    composer.hint(null);
    if (composer.topic() === topic) composer.leaveTopic();
    await feed.openConversation(null);
    onLeave();
  };
  // «назад», ×, the selected «Беседы» tab: through history when the entry is ours, so the system back stays in step.
  const leave = () => { if (history.state?.conversation) history.back(); else close(); };
  // Closing a contact dialog can land on the open details panel above this chat.
  window.addEventListener('popstate', () => { if (key && !backStack?.covers() && !keepsConversation(history.state)) close(); });
  $('#chat-close').onclick = leave;
  $('#chat-back').onclick = leave;
  // ⏱ ↧ 🗄: the mark goes on the conversation's latest message, then back to the queue. Leaving without them keeps
  // the conversation's place (owner, 2026-11-20).
  const queued = (run) => { const conversation = feed.conversation(); if (!conversation || !convQuick) return; run(conversation); leave(); };
  $('#chat-snooze').onclick = (event) => {
    const conversation = feed.conversation();
    if (conversation && convQuick) snoozeMenu(event.currentTarget, { config: queueConfig(), onPick: (until) => queued((item) => convQuick.snooze(item, until)) });
  };
  $('#chat-requeue').onclick = () => queued((item) => convQuick.requeue(item));
  $('#chat-task').onclick = () => { detailsOpen.delete(key); topicActs.makeTask(); sync(); };
  $('#chat-archive').onclick = () => { const conversation = feed.conversation(); if (conversation && convQuick) convQuick.archive(conversation).then((archived) => { if (archived) leave(); }); };
  // «Контакт»: the person of this conversation from the directory, or a new one from the chat or the number.
  let creatingPerson = false; // a double tap must not make two people: the directory updates on the next render
  $('#chat-more').onclick = () => { if (detailsOpen.has(key)) detailsOpen.delete(key); else detailsOpen.add(key); sync(); };
  $('#chat-title').onclick = () => $('#chat-person').onclick();
  $('#chat-person').onclick = async () => {
    if (creatingPerson) return;
    const conversation = feed.conversation();
    if (!chatProof(conversation)) { notify('Это не личный чат'); return; }
    const known = chatPerson(feed.people(), conversation);
    if (known) { openPerson(known.id); return; }
    const draft = personFromConversation(conversation);
    choosePerson(conversation, draft ? () => createPerson(draft) : null);
  };
  async function createPerson(draft) {
    if (creatingPerson) return;
    const id = crypto.randomUUID();
    creatingPerson = true;
    try { await composer.queue(makePersonChange(id, { op: 'create', ...draft })); } catch (error) { notify(error.message); return; } finally { setTimeout(() => { creatingPerson = false; }, 1500); }
    openPerson(id);
  }
  // «Не отслеживать»: Stream stops writing this chat; what is already written may go to the archive.
  const dialog = $('#untrack');
  $('#chat-untrack').onclick = () => {
    $('#untrack-text').textContent = `Новые сообщения из «${feed.conversation()?.title ?? 'чата'}» больше не попадут в Stream, разбор на них не тратится. Вернуть можно в ⋮ → Система.`;
    dialog.returnValue = '';
    dialog.showModal();
  };
  dialog.addEventListener('close', async () => {
    const choice = dialog.returnValue;
    const conversation = feed.conversation();
    if (!key || !conversation || (choice !== 'archive' && choice !== 'keep')) return;
    // Both accounts may carry the chat: each account's chat is switched off by its own latest message.
    const anchors = [...new Map(conversation.views.filter((view) => view.event.payload?.data?.telegram).map((view) => [chatOf(view.event).key, view])).values()];
    if (!anchors.length) { notify('В этом чате нет сообщений, по которым его можно отключить'); return; }
    for (const anchor of anchors) await correct(anchor, 'untrack');
    if (choice === 'archive') await Promise.all(conversation.views.filter((view) => !view.archived).map((view) => correct(view, 'archive')));
    leave();
    notify(`«${conversation.title}» больше не отслеживается`, { label: 'Отменить', run: () => Promise.all(anchors.map((anchor) => correct(anchor, 'track'))) });
  });
  // ✨ «Создать задачу» (magic.js): the topic switch on.
  // person() — the head's «Контакт», also from the right panel (convcontext.js).
  // selectedTask() — the open chat's selected task id (chattask.js): the right panel shows it, what is sent goes into it.
  const selectedTask = () => (key && feed.mode() === 'conversations' && feed.conversation()?.key === key && key !== 'me' ? rowTask(feed.conversation())?.id ?? null : null);
  // `pick(key, id)` — the chat opens with that task chosen (a tap on a tile's task line, owner 2026-12-30).
  // A task of the open chat tapped elsewhere (a line under its message): its card; false — not this chat's, the caller opens it.
  const showTask = (id) => {
    const conversation = key && feed.mode() === 'conversations' && key !== 'me' ? feed.conversation() : null;
    if (conversation?.key !== key || !chatList(conversation).some((task) => task.id === id)) return false;
    showCard(id);
    return true;
  };
  return { open, close, leave, sync, writeTo, selectedTask, showTask, pick: (conversationKey, id) => picked.set(conversationKey, id), key: () => key, makeTask: () => topicActs.makeTask(), person: () => $('#chat-person').onclick() };
}
