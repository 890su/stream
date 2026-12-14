// Presents a focused forwarding modal with contact search, task neighbors, explicit channel choice and confirmation.
import { popup } from './plusmenu.js';
import { chatOf } from './projection.js';
import { accountTitle } from './tgbubble.js';
import { accountInfo, channelBadge } from './channels.js';
import { mailboxes } from './mailbox.js';
import { isMail } from './outbound.js';
import { forwardingTasks, forwardGroups, forwardBatch, forwardingContacts, forwardingProblem } from './forward.js';

const element = (tag, className, text) => {
  const node = document.createElement(tag); node.className = className;
  if (text !== undefined) node.textContent = text; return node;
};

export function openForwardSheet(input, deps) {
  const sources = Array.isArray(input) ? input : [input];
  const [view] = sources;
  const sent = new Set();
  const context = () => ({ people: deps.people(), conversations: deps.conversations(), counterparties: deps.counterparties(),
    known: deps.known?.() ?? [], boxes: mailboxes() });
  const titleOf = (chat) => mailboxes().find((b) => b.key === chat.account)?.address ?? accountTitle(chat.account);
  const targetOf = (chat) => chat.group ? chat.title : chat.chat_id;
  const sourceKeys = new Set(sources.map((v) => chatOf(v.event)?.key));
  const dialog = element('dialog', 'sheet forward-sheet'); dialog.setAttribute('aria-labelledby', 'forward-heading');
  const window_ = popup(dialog);
  const body = element('div', 'sheet-body forward-body');
  const heading = element('h2', '', sources.length > 1 ? 'Переслать сообщения · ' + sources.length : 'Переслать сообщение'); heading.id = 'forward-heading';
  heading.tabIndex = -1; heading.autofocus = true;
  const preview = element('blockquote', 'forward-preview', sources.map((v) => v.text || v.event.payload.url || 'Сообщение с вложением').join('\n\n'));
  const search = element('input', 'details-input forward-search'); search.type = 'search'; search.placeholder = 'Контакт или контрагент'; search.setAttribute('aria-label', 'Поиск контактов для пересылки');
  const tasks = forwardingTasks(view, deps.tasks(), deps.conversations(), deps.taskId?.()).filter((t) => sources.length === 1 || sources.every((s) => t.messages?.includes(s.id)));
  const task = element('select', 'details-input'); task.setAttribute('aria-label', 'Задача пересылаемого сообщения');
  for (const item of tasks) { const option = document.createElement('option'); option.value = item.id; option.textContent = item.title; task.append(option); }
  task.hidden = tasks.length < 2;
  const subtitle = element('p', 'picker-section');
  const rows = element('div', 'forward-results');
  const status = element('p', 'forward-status'); status.setAttribute('role', 'status');
  const actions = element('div', 'dialog-actions');
  const cancel = element('button', 'link-button', 'Отмена'); cancel.type = 'button';
  const send = element('button', 'primary', 'Переслать'); send.type = 'button'; send.disabled = true;
  actions.append(cancel, send); body.append(heading, preview, search, task, subtitle, rows, status, actions); dialog.append(body); document.body.append(dialog);
  let selected = null; let busy = false; let shown = deps.pageSize; let feedback = '';
  const sourceKey = chatOf(view.event)?.key;
  const selectedTask = () => tasks.find((item) => item.id === task.value) ?? null;
  const problem = sources.map(forwardingProblem).find(Boolean);
  const snapshot = (v) => JSON.stringify([v.text, v.richText, v.event.payload.media, v.event.payload.url]);
  const update = () => {
    send.disabled = busy || !selected || Boolean(problem);
    send.textContent = busy ? 'Сохраняю…' : sent.size ? 'Продолжить' : 'Переслать';
    status.textContent = problem ?? (feedback || (selected ? [selected.title, titleOf(selected), targetOf(selected)].join(' · ') : 'Выберите чат и канал'));
    for (const row of rows.querySelectorAll('[data-chat]')) row.setAttribute('aria-pressed', String(row.dataset.chat === selected?.key));
  };
  const row = (chat, title = chat.title) => {
    const node = element('button', 'forward-row'); node.type = 'button'; node.dataset.chat = chat.key;
    const name = element('span', 'forward-name', title);
    name.append(element('small', 'forward-destination', titleOf(chat) + ' → ' + targetOf(chat)));
    node.append(channelBadge(accountInfo(chat.account), undefined, 20), name);
    node.onclick = () => { if (busy || sent.size) return; feedback = ''; selected = { ...chat, title }; update(); }; return node;
  };
  const draw = () => {
    selected = null; feedback = ''; const query = search.value.trim(); const chosen = selectedTask();
    subtitle.textContent = query ? 'Результаты поиска' : 'Кому переслать';
    const nodes = [];
    const ctx = context();
    for (const group of forwardGroups(sources, chosen, ctx, query)) {
      nodes.push(element('p', 'forward-group', group.title), ...group.chats.map((chat) => row(chat)));
    }
    if (query) {
      const contacts = forwardingContacts(query, ctx, sourceKey);
      for (const contact of contacts.slice(0, shown)) {
        contact.chats = contact.chats.filter((c) => !sourceKeys.has(c.key));
        if (contact.work) nodes.push(element('p', 'forward-work', `${contact.name} · ${contact.work}`));
        if (contact.chats.length) nodes.push(...contact.chats.map((chat) => row(chat, contact.name)));
        else nodes.push(element('p', 'forward-empty', `${contact.name} — нет доступного канала для пересылки`));
      }
      if (contacts.length > shown && !sent.size) {
        const more = element('button', 'link-button', `Ещё ${contacts.length - shown}`); more.type = 'button';
        more.onclick = () => { if (!busy && !sent.size) { shown += deps.pageSize; draw(); } }; nodes.push(more);
      }
    }
    if (!nodes.length) nodes.push(element('p', 'forward-empty', query ? 'Контакты не найдены' : chosen ? 'Других чатов задачи нет. Найдите контакт через поиск.' : 'У сообщения нет связанной задачи. Найдите контакт через поиск.'));
    rows.replaceChildren(...nodes); update();
  };
  search.oninput = () => { shown = deps.pageSize; draw(); }; task.onchange = draw;
  cancel.onclick = () => { if (!busy) window_.close(); };
  send.onclick = async () => {
    if (send.disabled) return;
    busy = true; search.disabled = true; task.disabled = true; cancel.disabled = true; update();
    try {
      const current = sources.map((v) => deps.latest(v.id));
      if (current.some((v, i) => !v || v.deleted || snapshot(v) !== snapshot(sources[i]))) throw new Error('Сообщения изменились. Откройте пересылку снова');
      const ctx = context();
      const query = search.value.trim();
      const available = forwardGroups(sources, selectedTask(), ctx, query).flatMap((g) => g.chats);
      if (query) available.push(...forwardingContacts(query, ctx, sourceKey).flatMap((c) => c.chats));
      if (!available.some((c) => c.key === selected.key)) throw new Error('Канал больше недоступен');
      const chat = { ...selected };
      if (isMail(chat.account)) { delete chat.subject; delete chat.message_id; }
      const done = await forwardBatch(current, sent, (v) => deps.send(v, chat, selectedTask()?.id ?? null, (text) => { feedback = text; }));
      if (done) { await window_.close(); if (sources.length > 1) deps.notify('В очереди отправки · ' + sent.size); }
    }
    catch (error) { feedback = `Не удалось переслать сообщение. ${error.message}`; deps.notify(feedback); }
    finally {
      busy = false; search.disabled = task.disabled = sent.size > 0; cancel.disabled = false;
      if (sent.size && sent.size < sources.length) feedback = 'В очереди ' + sent.size + ' из ' + sources.length + '. ' + feedback;
      update();
    }
  };
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); if (!busy) window_.close(); });
  dialog.addEventListener('close', () => setTimeout(() => dialog.remove(), 0));
  draw(); window_.show(); if (matchMedia('(pointer: fine)').matches) search.focus();
  return dialog;
}
