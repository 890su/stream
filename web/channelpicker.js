// Choose one concrete delivery route for a personal conversation, independently of the visible history.
import { chatOwners } from './contactlinks.js';
import { numberAccounts } from './contactacts.js';
import { accountInfo, channelBadge } from './channels.js';
import { accountTitle } from './tgbubble.js';
import { answerable } from './participants.js';
import { replyChats, conversationTask } from './peoplerow.js';
import { isMail, phoneAnswerable } from './outbound.js';
import { mailboxes } from './mailbox.js';
import { personTasks, taskRoute } from './taskchat.js';

// `tasks` — my tasks: a person of the tasks app is answered in one of theirs (taskchat.js), the one they wrote in last first.
export function routesFor(thread, people, known = [], boxes = [], tasks = []) {
  const routes = new Map();
  const person = thread.person;
  const owners = chatOwners(people);
  const own = (point) => person && owners.get(point)?.id === person.id;
  const add = (chat) => {
    if (chat.group || !phoneAnswerable(chat) || routes.has(chat.key)) return;
    if (isMail(chat.account) && !boxes.some((box) => box.key === chat.account)) return;
    routes.set(chat.key, chat);
  };
  for (const chat of replyChats(thread)) add(chat);
  for (const point of person?.points ?? []) {
    if (!own(point)) continue;
    const chat_id = point.slice(point.indexOf(':') + 1);
    const accounts = point.startsWith('tel:') ? numberAccounts(chat_id)
      : point.startsWith('mail:') ? boxes.map((box) => box.key) : [];
    for (const account of accounts) add({ key: account + '|' + chat_id, account, chat_id, title: person.name, group: false });
  }
  if (person) for (const chat of known) {
    if (['by', 'pl'].includes(chat.account) && own('tg:' + chat.chat_id)) add(chat);
  }
  const user = person?.user ?? (thread.key?.startsWith('user:') ? thread.key.slice(5) : null);
  if (user) for (const task of personTasks(user, tasks, thread.views ?? [])) add(taskRoute(user, task, person?.name || thread.title));
  return [...routes.values()];
}

export function defaultRoute(thread, routes, preferred) {
  return routes.find((r) => r.key === preferred) ?? routes.find((r) => r.key === thread.reply?.key)
    ?? (thread.reply?.account === 'tasks' ? routes.find((r) => r.account === 'tasks') : null) ?? null; // their task closed: another of theirs
}

const storageKey = (person) => 'stream.preferredRoute.' + person.id;
export function preferredRoute(person) {
  try { return person ? localStorage.getItem(storageKey(person)) : null; } catch { return null; }
}

const node = (tag, text, cls) => {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (cls) item.className = cls;
  if (tag === 'button') item.type = 'button';
  return item;
};

function sender(chat) {
  const box = mailboxes().find((b) => b.key === chat.account);
  if (box) return box.address;
  if (isMail(chat.account)) return 'Почта · ' + chat.account;
  return chat.account === 'sms' ? 'SMS · SIM авто' : chat.account === 'tasks' ? 'Задачи' : accountTitle(chat.account);
}

function destination(chat) {
  if (chat.account === 'tasks') return chat.taskTitle ?? 'задача'; // the task the answer goes to
  return ['by', 'pl'].includes(chat.account) ? chat.title + ' · ' + chat.chat_id : chat.chat_id;
}

function routeLabel(chat) {
  return chat ? sender(chat) + ' → ' + destination(chat) : 'Заметка в чате';
}

// The channel badge identifies the service and account. Only a mailbox needs its separate sender address.
function visibleRoute(chat) {
  if (!chat) return 'Заметка в чате';
  return isMail(chat.account) ? `${sender(chat)} → ${destination(chat)}` : destination(chat);
}

// `compact` (the head of a chat, owner 2026-12-30): the channel icon alone, the route in its tooltip; a note — the note icon.
export function paintChannel(button, chat) {
  if (!button) return;
  const label = routeLabel(chat);
  button.title = 'Отправить через · ' + label;
  button.setAttribute('aria-label', 'Канал отправки · ' + label);
  if (button.classList.contains('compact')) {
    button.replaceChildren(chat ? channelBadge(accountInfo(chat.account), undefined, 22) : node('span', '✎', 'channel-note'));
    return;
  }
  button.replaceChildren(...(chat ? [channelBadge(accountInfo(chat.account), undefined, 17)] : []),
    node('span', visibleRoute(chat)), node('span', '▾'));
}

export function channelButton(thread, current, options, choose, notify, { compact = false } = {}) {
  const button = node('button', '', `channel-trigger${compact ? ' compact' : ''}`);
  button.setAttribute('aria-haspopup', 'dialog');
  paintChannel(button, current());
  button.onclick = () => {
    const dialog = document.querySelector('#channel-picker');
    const person = thread.person;
    const close = node('button', 'Закрыть');
    close.onclick = () => dialog.close();
    const heading = node('h2', 'Канал отправки');
    heading.id = 'channel-heading';
    const head = node('header');
    head.append(heading, close);
    const hint = node('p', '★ — обычный канал на этом устройстве. Без звезды — канал последнего входящего.');
    const list = node('div');
    dialog.replaceChildren(head, list, ...(person ? [hint] : []));
    const draw = () => {
      const preferred = preferredRoute(person);
      list.replaceChildren();
      for (const chat of [...options(), null]) {
        const row = node('div', '', 'channel-option');
        const pick = node('button');
        const on = current()?.key === chat?.key;
        pick.setAttribute('aria-pressed', String(on));
        if (chat) pick.append(channelBadge(accountInfo(chat.account), undefined, 20));
        const text = node('span', chat ? visibleRoute(chat) : 'Заметка в чате');
        if (!chat) text.append(node('small', 'Сохранить без отправки'));
        pick.setAttribute('aria-label', routeLabel(chat));
        pick.append(text);
        if (on) pick.append('✓');
        pick.onclick = () => { dialog.close(); choose(chat); };
        row.append(pick);
        if (person && chat) {
          const selected = preferred === chat.key;
          const star = node('button', selected ? '★' : '☆', 'channel-star');
          star.setAttribute('aria-label', (selected ? 'Снять предпочтение' : 'Выбрать по умолчанию') + ' · ' + routeLabel(chat));
          star.setAttribute('aria-pressed', String(selected));
          star.onclick = () => {
            try {
              if (selected) localStorage.removeItem(storageKey(person));
              else localStorage.setItem(storageKey(person), chat.key);
            } catch { notify('Не удалось сохранить выбор в браузере'); return; }
            draw();
          };
          row.append(star);
        }
        list.append(row);
      }
    };
    draw();
    dialog.showModal();
  };
  return button;
}

// Route state belongs to one open chat. A task opened above it controls the composer until it closes.
export function setupChatRoutes({ feed, composer, notify, sync, topic }) {
  let applied = null; // the reply chat this view put into the composer
  // The chat chosen in the line per conversation: a chat, or null — switched off. Not chosen yet — the default.
  const picked = new Map();
  let routes = [];
  const personal = (thread) => thread && !thread.group && /^(tg|tel|mail|wa|viber|user):/.test(thread.key);
  const options = (thread) => routesFor(thread, feed.people(), composer.knownRecipients(), mailboxes(), feed.tasks());
  composer.onRoute((chat) => paintChannel(document.querySelector('#chat-route .channel-trigger'), chat));
  // The round note button (owner, 2026-12-30): the next record of this chat is a note, then the reply goes as before.
  let noting = null; // { key, prior } — the conversation whose next record is a note and the reply chosen before it
  const restore = () => {
    if (!noting) return;
    if (noting.prior === undefined) picked.delete(noting.key); else picked.set(noting.key, noting.prior);
    noting = null;
  };
  document.addEventListener('composer:sent', () => { if (noting) { restore(); sync(); } });
  // The default: the chat of the latest incoming message, unless its participant is switched off in the task.
  const chosen = (conversation) => {
    if (!conversation) return null;
    if (personal(conversation)) {
      if (picked.has(conversation.key)) return routes.find((r) => r.key === picked.get(conversation.key)?.key) ?? null;
      if (applied && composer.busy()) return routes.some((r) => r.key === applied.key) ? applied : null;
      const chat = defaultRoute(conversation, routes, preferredRoute(conversation.person));
      return chat && answerable({ reply: chat }, conversationTask(conversation)?.muted ?? []) ? chat : null;
    }
    if (picked.has(conversation.key)) return picked.get(conversation.key);
    return conversation.reply && answerable(conversation, conversationTask(conversation)?.muted ?? []) ? conversation.reply : null;
  };
  // Interlocutors over the tags (peoplerow.js): a tap chooses whom the reply goes to.
  function pick(chat) {
    const conversation = feed.conversation();
    if (!conversation) return;
    if (composer.replying()?.key !== chat?.key) composer.dropReply();
    picked.set(conversation.key, chat);
    composer.chat(chat);
    applied = chat;
    sync();
    composer.focusOnDesktop();
  }
  function writeTo(chat) {
    const thread = feed.conversation();
    const route = personal(thread) && options(thread).find((r) => r.key === chat.key);
    if (!route) return false;
    pick(route);
    return true;
  }
  // The note button: on — the next record is a note (the reply switched off once), off — the reply as chosen before.
  function noteOnce(on) {
    const conversation = feed.conversation();
    if (!conversation) return;
    if (on) {
      if (noting?.key !== conversation.key) noting = { key: conversation.key, prior: picked.has(conversation.key) ? picked.get(conversation.key) : undefined };
      composer.dropReply();
      picked.set(conversation.key, null);
    } else if (noting?.key === conversation.key) restore();
    else picked.delete(conversation.key);
    sync();
    composer.focusOnDesktop();
  }
  const notingNow = (conversation) => Boolean(conversation && !chosen(conversation));
  const picker = (thread) => personal(thread) && routes.length ? channelButton(thread, composer.recipient,
    () => options(thread), (chat) => {
      const current = feed.conversation();
      if (current?.key !== thread.key || chat && !options(current).some((r) => r.key === chat.key)) {
        notify('Каналы изменились. Выберите канал ещё раз');
        return;
      }
      if (noting?.key === current.key) noting = null;
      pick(chat);
    }, notify, { compact: true }) : null;
  // The composer follows the conversation: its reply chat once known (unless another recipient was chosen), else
  // a continuation of its last message. The details panel's task topic wins while it is open. A participant switched
  // off in the conversation (its task's `muted`) is not the recipient by default.
  function steer() {
    const conversation = feed.conversation();
    routes = personal(conversation) ? options(conversation) : [];
    if (composer.topic()?.task) return;
    const reply = chosen(conversation);
    const quote = composer.replying();
    if (quote) {
      if (!personal(conversation) || routes.some((r) => r.key === quote.key)) return;
      composer.dropReply();
      composer.chat(null);
      applied = null;
      picked.set(conversation.key, null);
      notify('Канал ответа недоступен. Выберите получателя');
      return;
    }
    // The line's choice goes into the composer unless the owner chose another recipient in «связь».
    const ours = !composer.recipient() || composer.recipient().key === applied?.key;
    if (ours && (reply?.key ?? null) !== (applied?.key ?? null)) {
      if (applied && !reply && personal(conversation) && composer.busy()) {
        picked.set(conversation.key, null);
        notify('Канал больше не связан с контактом. Черновик сохранён в поле ввода');
      }
      composer.chat(reply);
      applied = reply;
    }
    const wanted = Boolean(conversation && conversation.key !== 'me' && !reply);
    if (wanted && !composer.topic()) composer.enterTopic(topic, 'Заметка в чат');
    else if (!wanted && composer.topic() === topic) composer.leaveTopic();
    // Whom the reply goes to, in the input itself (the tile over it is gone when there is no choice).
    if (personal(conversation)) composer.hint(null);
    else if (reply && ours) composer.hint(`→ ${reply.title} · ${accountTitle(reply.account).replace(/^Telegram\s*/, 'TG ')}`);
  }

  function reset(key) {
    if (key) picked.delete(key); else picked.clear();
    if (!key || noting?.key === key) noting = null;
    applied = null;
    composer.dropReply();
    composer.chat(null);
  }
  return { chosen, picker, pick, writeTo, steer, reset, noteOnce, notingNow, remember: (key, chat) => picked.set(key, chat) };
}
