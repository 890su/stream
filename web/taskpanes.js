// The task page's tabs (owner, 2026-12-06): «Задача» — the page with the result as its last line, «Процесс» — the comments
// (my records in the task with nobody chosen and the notes linked to it) and the work log in one timeline with one field
// (processpane.js, owner 2026-12-19: «Работы» and «Комментарии» were two tabs), «Лог» — what happened to the task (tasklog.js). The right panel and the phone's «Задача» tab draw the same; the tab chosen is kept
// per task while the app is open.
import { cardTabs } from './cardparts.js';
import { CARD_TABS } from './cardtabs.js';
import { taskLog, resultOf } from './tasklog.js';
import { draftOf, noteEntries } from './notes.js';
import { processPane, processOf } from './processpane.js';
import { asComment, commentsShared } from './given.js';
import { makeEntry } from './shared.js';

const panes = new Map(); // task id -> 'page' | 'process' | 'log'
const OLD = { works: 'process', comments: 'process' }; // the tabs «Процесс» took the place of
export const paneOf = (taskId) => { const key = panes.get(taskId) ?? 'page'; return OLD[key] ?? key; };
export const setPane = (taskId, key) => { panes.set(taskId, key); };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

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

// «Лог»: what happened to the task, the newest first (taskdetails.js draws it as a tab of the card too).
export const logNode = (task, ctx) => logPane(taskLog(task, { nameOf: ctx.nameOf, viewOf: ctx.viewOf }), ctx.onMessage);
export function logPane(entries, onMessage) {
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
  const open = paneOf(task.id);
  const count = processOf(task, ctx.views).length;
  const tabs = [
    { key: 'page', ...CARD_TABS.page },
    { key: 'process', ...CARD_TABS.process, count: count ? String(count) : '' },
    { key: 'log', ...CARD_TABS.log },
  ];
  const row = cardTabs(tabs, open, (key) => { if (key !== open) { setPane(task.id, key); ctx.redraw(); } });
  row.classList.add('task-pane-tabs');
  let body;
  if (open === 'process') body = processPane(task, ctx);
  else if (open === 'log') body = logPane(taskLog(task, { nameOf: ctx.nameOf, viewOf: ctx.viewOf }), ctx.onMessage);
  else {
    body = element('div', 'task-pane');
    body.append(...ctx.page());
    const result = resultLine(task);
    if (result) body.append(result);
  }
  body.setAttribute('role', 'tabpanel');
  return [row, body];
}
