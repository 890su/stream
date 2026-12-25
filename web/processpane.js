// «Ход работы» of the task page (CONCEPT.md §2.14; owner 2026-12-24: one page, no «Процесс» and «Лог» tabs): one timeline, the oldest
// first — the records (comments) with the report lines read from them, the lines that stand by themselves, the task's events between
// them (tasklog.js), a long run folded. On top the totals; «Всё · Записи · Отчёт»: «Отчёт» is the lines' table (worksview.js) for
// checking and the act. Under a record a date in its words is offered to the task (foundrow.js). A phone writes in the app's input,
// a panel of a wide screen has a field of its own (`form`). A record is plain words under «кто, когда», its report lines a soft block
// (owner, 2026-12-24: as in the mock-up); the message's bubble stays under the look, with its menu, photos and voice.
import { icon } from './icons.js';
import { commentAudience } from './sharedblock.js';
import { clientMode, clientNodes, clientTabs } from './clientplate.js';
import { commentViews } from './cardtalk.js';
import { processItems, feedItems, joinWork, measurable, commentText } from './process.js';
import { worksBlock, totalsRow, briefRow } from './worksview.js';
import { taskLog } from './tasklog.js';
import { offerRow } from './foundrow.js';
import { familyWorks } from './family.js';
import { partyOf } from './parties.js';
import { roleOf } from './works.js';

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

const byline = (who, at, more = []) => { const line = element('small', 'process-by', [`${who}, ${clock.format(new Date(at))}`, ...more].join(' · ')); return line; };
const whoOf = (author, ctx) => (!author || author === 'me' ? 'Я' : author === 'ai' ? 'ИИ' : ctx.nameOf?.(partyOf(author) ?? author) ?? 'Участник');
function rowsBlock(task, lines, ctx, said) {
  const box = element('div', 'process-rows');
  box.append(...lines.map((line) => briefRow(task, line, ctx.works, said)));
  return box;
}

// Work written without a comment: its sentence, then what was measured in it.
function workItem(task, lines, ctx) {
  const item = element('div', 'process-comment');
  const [first] = lines;
  const text = (lines.length === 1 ? first.text : first.said) || first.said || '';
  const measured = lines.some((line) => line.qty !== undefined || line.price !== undefined || line.cost !== undefined);
  item.append(byline(whoOf(first.by, ctx), first.at, ['работа']));
  if (text) {
    const words = button('process-words', text, () => ctx.works.onLine(task, first), `${text} — изменить`);
    words.disabled = Boolean(task.given) && first.by !== undefined && first.by !== 'me';
    item.append(words);
  }
  if (measured || !text || ctx.works.reading.has(first.id) || first.ai || (roleOf(first, ctx.works.types) !== 'line')) item.append(rowsBlock(task, lines, ctx, text));
  else if (ctx.works.onRead && !first.type && !first.type_name) {
    const read = button('chip suggest works-read', '', () => ctx.works.onRead(task, first), 'Разложить на строки отчёта');
    read.append(icon('sparkle', 'chip-icon'), 'Разложить');
    item.append(read);
  }
  return item;
}

function commentItem(task, { view, lines }, ctx) {
  const item = element('div', 'details-message process-comment');
  const shared = view.event.payload?.data?.comment && view.event.author === 'me';
  item.append(byline(whoOf(view.event.author, ctx), view.event.ts, [...(shared ? ['видно участникам'] : []), ...(view.edited ? ['изменено'] : []), ...(view.pending ? ['ждёт отправки'] : [])]), ctx.bubble(view));
  const works = ctx.works;
  if (works && lines.length) {
    item.append(rowsBlock(task, lines, ctx, commentText(view)));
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
  const clientRow = clientTabs(task, ctx.redraw); // «Владелец · Клиент» of the tasks app (clientplate.js)
  box.append(...(clientRow ? [clientRow] : []), head);
  if (clientMode(task)) { // the client's correspondence instead of the records; a note stays a comment of the task
    head.hidden = true;
    box.append(...clientNodes(task));
    if (ctx.form) box.append(inputForm(task, ctx));
    return box;
  }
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
    const items = mode === 'notes' ? records.filter((item) => item.kind === 'comment') : feedItems(records, [...taskLog(task, { nameOf: ctx.nameOf, viewOf: ctx.viewOf, feed: true }), ...kidEvents(task)], { keep: 1, open: runs });
    for (const item of joinWork(items)) {
      if (item.kind === 'comment') list.append(commentItem(task, item, ctx));
      else if (item.kind === 'event') list.append(eventLine(item.entry, ctx.onMessage));
      else if (item.kind === 'more') list.append(button('feed-event more', `Ещё событий: ${item.count}`, () => { opened.set(task.id, new Set([...runs, item.id])); ctx.redraw(); }));
      else if (works) list.append(workItem(task, item.lines, ctx));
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
