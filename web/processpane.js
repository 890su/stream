// «Процесс» of the task page (CONCEPT.md §2.14, owner 2026-12-19): the comments and the work log in one tab. On top the
// totals and «Всё · Работы»; «Всё» — the timeline, the oldest first: a comment with the work lines read from it under
// it, a line of its own at its time; «Работы» — the lines' table (worksview.js) for checking and the act. One field at
// the bottom: a comment, laid out into work lines when it holds something measurable (workswire.js).
import { icon } from './icons.js';
import { commentAudience } from './sharedblock.js';
import { commentViews } from './cardtalk.js';
import { processItems, measurable, commentText } from './process.js';
import { worksBlock, totalsRow, lineRow } from './worksview.js';

const modes = new Map(); // task id → 'all' | 'works'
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

// The timeline's entries: the task's comments not deleted, its work lines.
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
  if (works?.reading.has(view.id)) item.append(element('p', 'works-note process-reading', 'раскладываю на работы…'));
  else if (works?.onReadNote && !lines.length && view.event.author === 'me' && measurable(commentText(view), works.hint)) {
    const read = button('chip suggest works-read', '', () => works.onReadNote(task, view), 'Разложить на строки работ');
    read.append(icon('sparkle', 'chip-icon'), 'Разложить');
    item.append(read);
  }
  return item;
}

function inputForm(task, ctx) {
  const form = element('form', 'task-comment-form process-form');
  const input = Object.assign(element('textarea', 'details-input task-comment-input'), { rows: 2, value: typed.get(task.id) ?? '',
    placeholder: ctx.works ? 'Что сделано, что важно: время, км и суммы станут работами' : 'Комментарий…' });
  input.setAttribute('aria-label', 'Запись в процесс задачи');
  input.oninput = () => typed.set(task.id, input.value);
  const send = element('button', 'chip on', 'Добавить');
  send.type = 'submit';
  form.append(input, send);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    send.disabled = true;
    typed.delete(task.id);
    input.value = '';
    input.blur(); // the field in use holds redraws (holdrender.js): the new comment must show
    const ok = ctx.works ? await ctx.works.onAdd(task, text) : await ctx.onComment(text);
    if (!ok) { typed.set(task.id, text); if (input.isConnected) input.value = text; }
    send.disabled = false;
  };
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); } });
  return form;
}

// ctx: { views, bubble(view), works — the work log's context (workswire.js) or null, onComment(text) → Promise<boolean> | null, redraw(),
//   form — the tab's own field (false in the card: the app's input writes there, taskdetails.js) }.
export function processPane(task, ctx) {
  const box = element('div', 'task-pane task-process');
  const works = ctx.works;
  const lines = task.works ?? [];
  const mode = works && lines.length ? modes.get(task.id) ?? 'all' : 'all';
  if (works) {
    const totals = totalsRow(lines, works);
    if (totals) box.append(totals);
  }
  if (works && lines.length) {
    const row = element('div', 'chips process-modes');
    for (const [key, title] of [['all', 'Всё'], ['works', `Работы · ${lines.length}`]]) {
      const chip = button(`chip ${mode === key ? 'on' : 'suggest'}`, title, () => { if (mode !== key) { modes.set(task.id, key); ctx.redraw(); } });
      chip.setAttribute('aria-pressed', String(mode === key));
      row.append(chip);
    }
    box.append(row);
  }
  if (mode === 'works') {
    const block = worksBlock(task, { ...works, form: false });
    block.querySelector('.works-totals')?.remove(); // they stand on top already
    box.append(block);
  } else {
    const list = element('div', 'details-talk process-list');
    const items = processOf(task, ctx.views);
    for (const item of items) {
      if (item.kind === 'comment') list.append(commentItem(task, item, ctx));
      else if (works) { const one = element('div', 'works process-lines'); one.append(lineRow(task, item.line, works)); list.append(one); }
    }
    if (!items.length) list.append(element('p', 'drawer-empty', works ? 'Пока пусто. Пишите, что сделано и что важно: время, километры и суммы станут строками работ.' : 'Комментариев пока нет.'));
    if (works) {
      const tools = element('div', 'works-tools');
      tools.append(button('link-button', '+ Строка', () => works.onLine(task, null)), button('link-button', 'Виды', () => works.onTypes()));
      if (works.onExpand && lines.length) tools.append(button('link-button works-expand', 'Развернуть', () => works.onExpand(task)));
      list.append(tools);
    }
    box.append(list);
  }
  if (works || ctx.onComment) {
    const audience = commentAudience(task, ctx.redraw);
    if (audience) box.append(audience);
    if (ctx.form !== false) box.append(inputForm(task, ctx));
  }
  return box;
}
