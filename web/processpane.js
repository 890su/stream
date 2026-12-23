// «Ход работы» of the task page (CONCEPT.md §2.14; owner 2026-12-24: one page, no «Процесс» and «Лог» tabs): one timeline, the oldest
// first — the records (comments) with the report lines read from them, the lines that stand by themselves, the task's events between
// them (tasklog.js), a long run folded. On top the totals; «Всё · Записи · Отчёт»: «Отчёт» is the lines' table (worksview.js) for
// checking and the act. Under a record a date in its words is offered to the task (foundrow.js). A phone writes in the app's input,
// a panel of a wide screen has a field of its own (`form`).
import { icon } from './icons.js';
import { commentAudience } from './sharedblock.js';
import { commentViews } from './cardtalk.js';
import { processItems, feedItems, measurable, commentText } from './process.js';
import { worksBlock, totalsRow, lineRow } from './worksview.js';
import { taskLog } from './tasklog.js';
import { offerRow } from './foundrow.js';
import { familyWorks } from './family.js';

const modes = new Map(); // task id → 'all' | 'notes' | 'works'
const opened = new Map(); // task id → the runs of events opened
const typed = new Map(); // task id → what is in the field: a redraw does not lose it

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}
const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// The records: the task's comments not deleted, its report lines.
export const processOf = (task, views) => processItems(commentViews(views).filter((view) => !view.deleted), task.works ?? []);

function commentItem(task, { view, lines }, ctx) {
  const item = element('div', 'details-message process-comment');
  item.append(ctx.bubble(view));
  const works = ctx.works;
  if (works && lines.length) {
    const box = element('div', 'works process-lines');
    box.append(...lines.map((line) => lineRow(task, line, works)));
    item.append(box);
  }
  if (works?.reading.has(view.id)) item.append(element('p', 'works-note process-reading', 'раскладываю на строки отчёта…'));
  else if (works?.onReadNote && !lines.length && view.event.author === 'me' && measurable(commentText(view), works.hint)) {
    const read = button('chip suggest works-read', '', () => works.onReadNote(task, view), 'Разложить на строки отчёта');
    read.append(icon('sparkle', 'chip-icon'), 'Разложить');
    item.append(read);
  }
  const offer = ctx.onDate ? offerRow(commentText(view), view.event.ts, task, view.id, { onPick: (found) => ctx.onDate(found), redraw: ctx.redraw }) : null;
  if (offer) item.append(offer);
  return item;
}

// Subtasks done, as events of their task.
const kidEvents = (task) => (task.kids ?? []).filter((kid) => kid.status === 'done' && kid.doneAt).map((kid) => ({ ts: kid.doneAt, who: 'вы', text: `✓ ${kid.title}` }));

function eventLine(entry, onMessage) {
  const open = entry.messageId && onMessage;
  const line = element(open ? 'button' : 'div', 'feed-event');
  if (open) { line.type = 'button'; line.onclick = () => onMessage(entry.messageId); line.title = 'Открыть сообщение'; }
  const time = element('time', '', clock.format(new Date(entry.ts)));
  time.dateTime = entry.ts;
  line.append(time, ` · ${entry.who === 'вы' ? '' : `${entry.who}: `}${entry.text}`);
  return line;
}

function inputForm(task, ctx) {
  const form = element('form', 'task-comment-form process-form');
  const input = Object.assign(element('textarea', 'details-input task-comment-input'), { rows: 2, value: typed.get(task.id) ?? '',
    placeholder: ctx.works ? 'Что сделано, что важно' : 'Запись…' });
  input.setAttribute('aria-label', 'Запись в ход работы');
  input.oninput = () => typed.set(task.id, input.value);
  const send = element('button', 'chip on', 'Записать');
  send.type = 'submit';
  form.append(input, send);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    send.disabled = true;
    typed.delete(task.id);
    input.value = '';
    input.blur(); // the field in use holds redraws (holdrender.js): the new record must show
    const ok = ctx.works ? await ctx.works.onAdd(task, text) : await ctx.onComment(text);
    if (!ok) { typed.set(task.id, text); if (input.isConnected) input.value = text; }
    send.disabled = false;
  };
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); } });
  return form;
}

// ctx: { views, bubble(view), nameOf(party), viewOf(id), onMessage(id), works — the work log's context (workswire.js) or null,
//   onComment(text) → Promise<boolean> | null, onDate(found) — sets a date found in a record, redraw(), form — a field of its own }.
export function processPane(task, ctx) {
  const box = element('section', 'task-pane task-process');
  const works = ctx.works;
  const lines = task.works ?? [];
  const mode = modes.get(task.id) ?? 'all';
  const head = element('div', 'task-part-head');
  head.append(element('h3', 'task-part-title', 'Ход работы'));
  const tabs = element('div', 'feed-modes');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Что показать');
  for (const [key, title] of [['all', 'Всё'], ['notes', 'Записи'], ...(works ? [['works', lines.length ? `Отчёт ${lines.length}` : 'Отчёт']] : [])]) {
    const chip = button(`feed-mode${mode === key ? ' on' : ''}`, title, () => { if (mode !== key) { modes.set(task.id, key); ctx.redraw(); } });
    chip.setAttribute('aria-pressed', String(mode === key));
    tabs.append(chip);
  }
  head.append(tabs);
  box.append(head);
  const totals = works ? totalsRow(familyWorks(task), works) : null; // the subtasks' lines count too
  if (totals) box.append(totals);
  if (mode === 'works' && works) {
    const block = worksBlock(task, { ...works, form: false });
    block.querySelector('.works-totals')?.remove(); // they stand on top already
    box.append(block);
  } else {
    const list = element('div', 'details-talk process-list');
    const records = processOf(task, ctx.views);
    const runs = opened.get(task.id) ?? new Set();
    const items = mode === 'notes' ? records.filter((item) => item.kind === 'comment') : feedItems(records, [...taskLog(task, { nameOf: ctx.nameOf, viewOf: ctx.viewOf, feed: true }), ...kidEvents(task)], { open: runs });
    for (const item of items) {
      if (item.kind === 'comment') list.append(commentItem(task, item, ctx));
      else if (item.kind === 'event') list.append(eventLine(item.entry, ctx.onMessage));
      else if (item.kind === 'more') list.append(button('feed-event more', `Ещё событий: ${item.count}`, () => { opened.set(task.id, new Set([...runs, item.id])); ctx.redraw(); }));
      else if (works) { const one = element('div', 'works process-lines'); one.append(lineRow(task, item.line, works)); list.append(one); }
    }
    if (!records.length) list.append(element('p', 'feed-empty', works ? 'Пишите, что сделано и что важно. Время, километры и суммы станут строками отчёта.' : 'Записей пока нет.'));
    box.append(list);
  }
  if (works) {
    const tools = element('div', 'works-tools');
    tools.append(button('link-button', '+ Строка отчёта', () => works.onLine(task, null)));
    if (mode === 'works') tools.append(button('link-button', 'Виды', () => works.onTypes()));
    if (works.onExpand && lines.length) tools.append(button('link-button works-expand', 'Развернуть', () => works.onExpand(task)));
    box.append(tools);
  }
  if (works || ctx.onComment) {
    const audience = commentAudience(task, ctx.redraw);
    if (audience) box.append(audience);
    if (ctx.form) box.append(inputForm(task, ctx));
  }
  return box;
}
