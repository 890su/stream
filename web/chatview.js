import { noteCount } from './notes.js';
import { paintNoteButton } from './notemode.js';
import { accountTitle } from './tgbubble.js';
import { accountInfo, channelBadge } from './channels.js';
import { chatOf, snippet } from './projection.js';
import { makeTaskChange, makePersonChange, ownTask } from './shared.js';
import { personOf } from './contacts.js';
import { personFromConversation } from './personcard.js';
import { reveal, conceal } from './motion.js';
import { setupPeopleRow, conversationTask, viewsOfChat } from './peoplerow.js';
import { taskPeople } from './taskpeople.js';
import { conversationParty, messageParties } from './cardtalk.js';
import { isOpen } from './taskfold.js';
import { answerable } from './participants.js';
import { snoozeMenu } from './snooze.js';
import { topicOf } from './topic.js';
import { topicLine } from './cardhead.js';
import { tileFacts, tileTask, tileTasks } from './convlist.js';
import { chatTaskLine } from './chattasks.js';
import { answerEvents, conversationQuestions } from './askline.js';
import { pendingDraft, draftLine } from './taskdraft.js';
import { readMark } from './convquick.js';
import { makeCorrection } from './shared.js';
import { headParts } from './chathead.js';

const $ = (selector) => document.querySelector(selector);

// One conversation (CONCEPT.md §2.5, §5): the head of its card on top (design 2026-11-21) — who and which channel
// (a tap — the person's card), how long it waits with ⏱ ↧ 🗄, the task line (chattasks.js: link, done, open, add, the list
// of active tasks), the AI's decisions (cardhead.js: questions, its offer with ✓ ✕), the folded details. In Беседы it is the
// conversation screen («назад» or the system back); in Задачи and Лента it is the contact filter (× removes it).
// The composer's recipient is the chat chosen in the line of interlocutors over the input (peoplerow.js): by default
// the chat of the latest incoming message. With none chosen (switched off, a phone number, a chat with only my
// messages) the composer continues the conversation's last message, so the note stays in it; own notes («Я») are
// plain notes. «Не отслеживать» for Telegram conversations.
export function setupChatView({ feed, composer, correct, notify, openTask = () => {}, openPerson = () => {}, openCounterparty = () => {}, convQuick = null, queueConfig = null, onLeave = () => {}, goTo = () => {}, addToTask = () => {} }) {
  const bar = $('#chat-bar');
  let key = null;
  let applied = null; // the reply chat this view put into the composer
  // The chat chosen in the line per conversation: a chat, or null — switched off. Not chosen yet — the default.
  const picked = new Map();
  // The default: the chat of the latest incoming message, unless its participant is switched off in the task.
  const chosen = (conversation) => {
    if (!conversation) return null;
    if (picked.has(conversation.key)) return picked.get(conversation.key);
    return conversation.reply && answerable(conversation, conversationTask(conversation)?.muted ?? []) ? conversation.reply : null;
  };
  // The task whose people the line shows: the one I came by (a tap on another person of it), else the only active one.
  let via = null; // { key — the conversation opened from the line, taskId }
  const rowTask = (conversation) => {
    if (!conversation) return null;
    const came = via?.key === conversation.key ? feed.task(via.taskId) : null;
    if (came && isOpen(came) && !came.filed) return came;
    const tasks = tileTasks(conversation);
    return tasks.length === 1 ? feed.task(tasks[0].id) ?? tasks[0] : null;
  };
  // «+» at the end of the line (owner, 2026-12-02): a contact joins that task; who the line shows already is not offered.
  const addPerson = (conversation, task) => (!task ? null : {
    label: `Добавить собеседника в задачу «${task.title}»`,
    run: (button) => addToTask(task.id, button, { onClose: () => sync(),
      exclude: [conversationParty(conversation), ...messageParties(task, feed.conversations())].filter(Boolean) }),
  });
  // Interlocutors over the tags (peoplerow.js): a tap chooses whom the reply goes to.
  const people = setupPeopleRow({ chosen, onAway: (other) => {
    const task = rowTask(feed.conversation());
    if (!task) return;
    via = { key: other.key, taskId: task.id };
    picked.set(other.key, other.chat);
    goTo(other.key);
  }, onPick: (chat) => {
    const conversation = feed.conversation();
    if (!conversation) return;
    picked.set(conversation.key, chat);
    composer.chat(chat);
    applied = chat;
    sync();
    feed.render({ quiet: true, bottom: true }); // the messages of the chosen chat
  } });
  feed.setChatScope((views, conversation) => viewsOfChat(views, conversation ? chosen(conversation) : null, conversation));
  const topic = { last: () => feed.conversation()?.views.filter((view) => !view.deleted).at(-1) };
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
    openTask: (id) => openTask(id),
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
    box.replaceChildren(chatTaskLine({ conversation, tasks: tileTasks(conversation), guessed: Boolean(tileTask(conversation)?.guessed), on: {
      openTask,
      done: (task) => convQuick?.done(task),
      create: act((current, title) => convQuick.newTask(current, title)),
      chooseLink: act((current) => convQuick.chooseLink(current)),
      unlink: act((current) => convQuick.unlink(current)),
      unlinkTask: act((current, task) => convQuick.unlinkTask(current, task)),
    } }));
  };

  // The composer follows the conversation: its reply chat once known (unless another recipient was chosen), else
  // a continuation of its last message. The details panel's task topic wins while it is open. A participant switched
  // off in the conversation (its task's `muted`) is not the recipient by default.
  function steer() {
    const conversation = feed.conversation();
    const reply = chosen(conversation);
    // The line's choice goes into the composer unless the owner chose another recipient in «связь».
    const ours = !composer.recipient() || composer.recipient().key === applied?.key;
    if (ours && (reply?.key ?? null) !== (applied?.key ?? null)) { composer.chat(reply); applied = reply; }
    const wanted = Boolean(key && key !== 'me' && !reply && conversation);
    if (wanted && !composer.topic()) composer.enterTopic(topic, 'Заметка в чат');
    else if (!wanted && composer.topic() === topic) composer.leaveTopic();
    // Whom the reply goes to, in the input itself (the tile over it is gone when there is no choice).
    if (key && reply && ours) composer.hint(`→ ${reply.title} · ${accountTitle(reply.account).replace(/^Telegram\s*/, 'TG ')}`);
  }

  // The bar follows the view: «назад» in Беседы, × elsewhere.
  const sync = () => {
    if (!key) return;
    const conversation = feed.conversation();
    const inList = feed.mode() === 'conversations';
    $('#chat-back').hidden = !inList;
    $('#chat-close').hidden = inList;
    const chat = conversation?.reply ?? null;
    const channels = (conversation?.channels ?? []).filter((channel) => channel === 'by' || channel === 'pl').map(accountTitle);
    // One row (review 2026-12-01): the name, the channel quiet beside it; under it the task or how long it waits.
    const name = document.createElement('span');
    name.className = 'chat-name';
    name.textContent = conversation?.title ?? 'Чат';
    const channel = document.createElement('span');
    channel.className = 'chat-channel';
    channel.append(...(conversation?.channels ?? []).filter((item) => item === 'by' || item === 'pl').map((item) => channelBadge(accountInfo(item), undefined, 14)));
    $('#chat-title').replaceChildren(name, ...(channel.childNodes.length ? [channel] : []));
    $('#chat-title').setAttribute('aria-label', `${conversation?.title ?? 'Чат'}${channels.length ? `, ${channels.join(', ')}` : ''}: карточка собеседника`);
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
    app.hidden = !chat || chat.group;
    app.href = chat && !chat.group ? `tg://user?id=${chat.chat_id}` : '#';
    $('#chat-untrack').hidden = !key.startsWith('tg:');
    // The queue (CONCEPT.md §2.5): «прочитал, но откладываю» — only for a conversation with someone, only in Беседы.
    for (const id of ['#chat-snooze', '#chat-requeue', '#chat-archive']) $(id).hidden = !inList || key === 'me' || key.startsWith('task:');
    $('#chat-person').hidden = !personFromConversation(conversation ?? { key });
    // «+» → «Заметка»: the reply switched off, the next message is a note in the conversation (the line shows again).
    $('#note-instead').hidden = !chosen(conversation);
    const shownTask = rowTask(conversation);
    people.render(conversation, taskPeople(shownTask, conversation, feed.conversations()), addPerson(conversation, shownTask));
    steer();
    showDraft(conversation);
    markRead(conversation, inList);
  };

  // Opening a conversation reads it, and so does a live message while it is open (design 2026-11-25): one `read` mark
  // per latest incoming message, no toast. A tile's text in the queue never gets here.
  const marked = new Set();
  const markRead = (conversation, inList) => {
    const id = inList && conversation ? readMark(conversation) : null;
    if (!id || marked.has(id)) return;
    marked.add(id);
    composer.queue(makeCorrection(id, 'read')).catch((error) => { marked.delete(id); notify(error.message); });
  };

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
    if (next !== key) { applied = null; composer.chat(null); dropFilled(); }
    if (via && via.key !== next) via = null;
    key = next;
    document.body.classList.add('in-chat'); // a phone shows the conversation's own row instead of the app's (CSS)
    await feed.openConversation(next);
    reveal(bar, 'translateY(-8px)');
    sync();
    composer.focusOnDesktop();
  };
  const close = async () => {
    if (!key) return;
    key = null;
    applied = null;
    via = null;
    conceal(bar, 'translateY(-8px)');
    people.render(null);
    composer.chat(null);
    dropFilled();
    $('#chat-draft').hidden = true;
    showTasks(null);
    $('#note-instead').hidden = true;
    document.body.classList.remove('in-chat');
    composer.hint(null);
    if (composer.topic() === topic) composer.leaveTopic();
    await feed.openConversation(null);
    onLeave();
  };
  // «назад», ×, the selected «Беседы» tab: through history when the entry is ours, so the system back stays in step.
  const leave = () => { if (history.state?.conversation) history.back(); else close(); };
  window.addEventListener('popstate', () => { if (key && !history.state?.conversation) close(); });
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
  $('#note-instead').onclick = () => {
    const conversation = feed.conversation();
    if (!conversation) return;
    $('#attach-button').click(); // the menu closes
    picked.set(conversation.key, null);
    composer.chat(null);
    applied = null;
    sync();
    notify('Следующее сообщение — заметка в чате, никуда не уйдёт');
  };
  $('#chat-archive').onclick = () => { const conversation = feed.conversation(); if (conversation && convQuick) convQuick.archive(conversation).then((archived) => { if (archived) leave(); }); };
  // «Контакт»: the person of this conversation from the directory, or a new one from the chat or the number.
  let creatingPerson = false; // a double tap must not make two people: the directory updates on the next render
  $('#chat-more').onclick = () => { if (detailsOpen.has(key)) detailsOpen.delete(key); else detailsOpen.add(key); sync(); };
  $('#chat-title').onclick = () => $('#chat-person').onclick();
  $('#chat-person').onclick = async () => {
    if (creatingPerson) return;
    const conversation = feed.conversation();
    const draft = personFromConversation(conversation);
    if (!draft) { notify('Это не чат с человеком'); return; }
    const party = conversation.key.startsWith('tel:') ? conversation.key : `tg:${draft.telegram[0]}`;
    const known = personOf(party, feed.people());
    if (known) { openPerson(known.id); return; }
    const id = crypto.randomUUID();
    creatingPerson = true;
    try { await composer.queue(makePersonChange(id, { op: 'create', ...draft })); } catch (error) { notify(error.message); return; } finally { setTimeout(() => { creatingPerson = false; }, 1500); }
    openPerson(id);
  };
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
  return { open, close, leave, sync, key: () => key, makeTask: () => topicActs.makeTask() };
}
