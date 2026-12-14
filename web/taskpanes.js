// The task page's tabs (owner, 2026-12-06): «Задача» — the page with the result as its last line, «Работы» — the work log
// (worksview.js, 2026-12-14), «Комментарии» — my
// records in the task with nobody chosen and the notes linked to it, with a field that writes one more, «Лог» — what
// happened to the task (tasklog.js). The right panel and the phone's «Задача» tab draw the same; the tab chosen is kept
// per task while the app is open.
import { cardTabs } from './cardparts.js';
import { commentViews } from './cardtalk.js';
import { taskLog, resultOf } from './tasklog.js';
import { draftOf, noteEntries } from './notes.js';
import { worksBlock } from './worksview.js';
import { asComment, commentsShared } from './given.js';
import { makeEntry } from './shared.js';
import { commentAudience } from './sharedblock.js';

const panes = new Map(); // task id -> 'page' | 'works' | 'comments' | 'log'
export const paneOf = (taskId) => panes.get(taskId) ?? 'page';
export const setPane = (taskId, key) => { panes.set(taskId, key); };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const byTime = (a, b) => Date.parse(a.event.ts) - Date.parse(b.event.ts);

// The journal entries of a comment written in «Комментарии»: a note linked to the task (as the note window writes it).
// In a shared task (CONCEPT.md §2.16) it is a comment its people see, unless «Только мне» is chosen.
export const commentEntries = async (task, text) => (commentsShared(task) ? [asComment(await makeEntry({ text }), task.id)] : noteEntries({ ...draftOf(null), text, tasks: [task.id] }, null, undefined, { comment: true }));

// «Результат: …» — the last line of «Задача»; null when there is none.
export function resultLine(task) {
  const text = resultOf(task);
  if (!text) return null;
  const line = element('p', 'card-result');
  line.append(element('span', 'card-result-label', task.status === 'cancelled' ? 'Причина: ' : 'Результат: '), text);
  return line;
}

function commentsPane(task, { views, bubble, onComment, redraw }) {
  const box = element('div', 'task-pane task-comments');
  const list = element('div', 'details-talk');
  const shown = commentViews(views).filter((view) => !view.deleted).sort(byTime);
  for (const view of shown) {
    const item = element('div', 'details-message');
    item.append(bubble(view));
    list.append(item);
  }
  if (!shown.length) list.append(element('p', 'drawer-empty', 'Комментариев пока нет. Здесь мои записи по задаче и связанные заметки.'));
  box.append(list);
  if (onComment) {
    const audience = commentAudience(task, redraw);
    if (audience) box.append(audience);
    const form = element('form', 'task-comment-form');
    const input = Object.assign(element('textarea', 'details-input task-comment-input'), { rows: 2, placeholder: 'Комментарий…' });
    input.setAttribute('aria-label', 'Комментарий к задаче');
    const send = element('button', 'chip suggest', 'Добавить');
    send.type = 'submit';
    form.append(input, send);
    form.onsubmit = async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      send.disabled = true;
      if (await onComment(text)) input.value = '';
      send.disabled = false;
    };
    input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) form.requestSubmit(); });
    box.append(form);
  }
  return box;
}

function logPane(entries, onMessage) {
  const box = element('div', 'task-pane task-log');
  for (const entry of [...entries].reverse()) { // the newest on top
    const line = element(entry.messageId && onMessage ? 'button' : 'div', 'task-log-line');
    if (line.tagName === 'BUTTON') { line.type = 'button'; line.onclick = () => onMessage(entry.messageId); line.title = 'Открыть сообщение'; }
    const time = element('time', 'task-log-time', clock.format(new Date(entry.ts)));
    time.dateTime = entry.ts;
    line.append(time, element('span', 'task-log-who', entry.who), element('span', 'task-log-text', entry.text));
    box.append(line);
  }
  if (!entries.length) box.append(element('p', 'drawer-empty', 'Записей пока нет'));
  return box;
}

// → [tabs row, body]. ctx: { page() → nodes of «Задача», views — the task's message views, bubble(view), nameOf(party),
// viewOf(id), works — the work log's context (workswire.js) or null, onComment(text) → Promise<boolean>, onMessage(id) — open a message over the page, redraw() }.
export function pageTabs(task, ctx) {
  const open = paneOf(task.id) === 'works' && !ctx.works ? 'page' : paneOf(task.id);
  const comments = commentViews(ctx.views).filter((view) => !view.deleted).length;
  const tabs = [
    { key: 'page', title: 'Задача' },
    ...(ctx.works ? [{ key: 'works', title: 'Работы', count: task.works?.length ? String(task.works.length) : '' }] : []),
    { key: 'comments', title: 'Комментарии', count: comments ? String(comments) : '' },
    { key: 'log', title: 'Лог' },
  ];
  const row = cardTabs(tabs, open, (key) => { if (key !== open) { setPane(task.id, key); ctx.redraw(); } });
  row.classList.add('task-pane-tabs');
  let body;
  if (open === 'comments') body = commentsPane(task, ctx);
  else if (open === 'works') { body = element('div', 'task-pane task-works'); body.append(worksBlock(task, ctx.works)); } else if (open === 'log') body = logPane(taskLog(task, { nameOf: ctx.nameOf, viewOf: ctx.viewOf }), ctx.onMessage);
  else {
    body = element('div', 'task-pane');
    body.append(...ctx.page());
    const result = resultLine(task);
    if (result) body.append(result);
  }
  body.setAttribute('role', 'tabpanel');
  return [row, body];
}
