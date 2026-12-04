// Presents a focused forwarding modal with contact search, task neighbors, explicit channel choice and confirmation.
import { popup } from './plusmenu.js';
import { chatOf } from './projection.js';
import { accountTitle } from './tgbubble.js';
import { accountInfo, channelBadge } from './channels.js';
import { forwardingTasks, neighboringChats, forwardingContacts, forwardingProblem } from './forward.js';

const element = (tag, className, text) => {
  const node = document.createElement(tag); node.className = className;
  if (text !== undefined) node.textContent = text; return node;
};

export function openForwardSheet(view, deps) {
  const dialog = element('dialog', 'sheet forward-sheet'); dialog.setAttribute('aria-labelledby', 'forward-heading');
  const window_ = popup(dialog);
  const body = element('div', 'sheet-body forward-body');
  const heading = element('h2', '', 'Переслать сообщение'); heading.id = 'forward-heading';
  const preview = element('blockquote', 'forward-preview', view.text || view.event.payload.url || 'Сообщение с вложением');
  const search = element('input', 'details-input forward-search'); search.type = 'search'; search.placeholder = 'Найти контакт'; search.setAttribute('aria-label', 'Поиск контактов для пересылки');
  const tasks = forwardingTasks(view, deps.tasks(), deps.conversations(), deps.taskId?.());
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
  const problem = forwardingProblem(view);
  const update = () => {
    send.disabled = busy || !selected || Boolean(problem);
    send.textContent = busy ? 'Сохраняю…' : 'Переслать';
    status.textContent = problem ?? (feedback || (selected ? `Кому: ${selected.title} · ${accountTitle(selected.account) || 'SMS'}` : 'Выберите чат и канал'));
    for (const row of rows.querySelectorAll('[data-chat]')) row.setAttribute('aria-pressed', String(row.dataset.chat === selected?.key));
  };
  const row = (chat, title = chat.title) => {
    const node = element('button', 'forward-row'); node.type = 'button'; node.dataset.chat = chat.key;
    node.append(channelBadge(accountInfo(chat.account), undefined, 20), element('span', 'forward-name', title), element('small', 'forward-channel', accountTitle(chat.account) || 'SMS'));
    node.setAttribute('aria-label', `${title} · ${accountTitle(chat.account) || 'SMS'}`);
    node.onclick = () => { if (busy) return; feedback = ''; selected = { ...chat, title }; update(); }; return node;
  };
  const draw = () => {
    selected = null; feedback = ''; const query = search.value.trim(); const chosen = selectedTask();
    subtitle.textContent = query ? 'Контакты' : chosen ? `Чаты задачи «${chosen.title}»` : 'Чаты задачи';
    const nodes = [];
    if (query) {
      const contacts = forwardingContacts(query, { people: deps.people(), conversations: deps.conversations(), counterparties: deps.counterparties() }, sourceKey);
      for (const contact of contacts.slice(0, shown)) {
        if (contact.work) nodes.push(element('p', 'forward-work', `${contact.name} · ${contact.work}`));
        if (contact.chats.length) nodes.push(...contact.chats.map((chat) => row(chat, contact.name)));
        else nodes.push(element('p', 'forward-empty', `${contact.name} — нет доступного канала для пересылки`));
      }
      if (contacts.length > shown) {
        const more = element('button', 'link-button', `Ещё ${contacts.length - shown}`); more.type = 'button';
        more.onclick = () => { shown += deps.pageSize; draw(); }; nodes.push(more);
      }
    } else nodes.push(...neighboringChats(view, chosen, deps.conversations()).map((chat) => row(chat)));
    if (!nodes.length) nodes.push(element('p', 'forward-empty', query ? 'Контакты не найдены' : chosen ? 'Других чатов задачи нет. Найдите контакт через поиск.' : 'У сообщения нет связанной задачи. Найдите контакт через поиск.'));
    rows.replaceChildren(...nodes); update();
  };
  search.oninput = () => { shown = deps.pageSize; draw(); }; task.onchange = draw;
  cancel.onclick = () => { if (!busy) window_.close(); };
  send.onclick = async () => {
    if (send.disabled) return;
    busy = true; search.disabled = true; task.disabled = true; cancel.disabled = true; update();
    try { if (await deps.send(view, selected, selectedTask()?.id ?? null, (text) => { feedback = text; })) await window_.close(); }
    catch (error) { feedback = `Не удалось переслать сообщение. ${error.message}`; deps.notify(feedback); }
    finally { busy = false; search.disabled = false; task.disabled = false; cancel.disabled = false; update(); }
  };
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); if (!busy) window_.close(); });
  dialog.addEventListener('close', () => setTimeout(() => dialog.remove(), 0));
  draw(); window_.show(); search.focus();
  return dialog;
}
