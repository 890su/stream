// The work log on the screen (CONCEPT.md §2.14): the totals, the field for a phrase, the lines — the newest on top. One
// markup for «Работы» of the task page's «Процесс» (processpane.js, without the field) and the log's own window: in a narrow box a line is two rows, in a wide one
// (works.css, a container query) the lines make a table. Drawing only; what happens is in workswire.js.
import { icon } from './icons.js';
import { partyName } from './parties.js';
import { linesByTime, moneyText, paramWords, qtyText, roleOf, totalFacts, typeOf, workTotals } from './works.js';

const clock = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const typed = new Map(); // task id → what is in the field: a redraw does not lose it

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

export function totalsRow(works, { types, step }) {
  const facts = totalFacts(workTotals(works, types, step));
  if (!facts.length) return null;
  const row = element('dl', 'works-totals');
  for (const fact of facts) {
    const item = element('div', `works-total${fact.strong ? ' strong' : ''}`);
    item.append(element('dt', '', fact.label), element('dd', '', fact.value));
    row.append(item);
  }
  return row;
}

function phraseForm(task, ctx) {
  const form = element('form', 'works-form');
  const input = Object.assign(element('textarea', 'details-input works-input'), { rows: 2, maxLength: 1000, placeholder: 'Что сделал: поставил камеру за 280, полтора часа, 40 км…', value: typed.get(task.id) ?? '' });
  input.setAttribute('aria-label', 'Запись в журнал работ');
  input.oninput = () => typed.set(task.id, input.value);
  const send = element('button', 'chip on works-send', 'Записать');
  send.type = 'submit';
  form.append(input, send);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    typed.delete(task.id);
    input.value = '';
    input.blur(); // the field in use holds redraws (holdrender.js): the new line must show
    if (!await ctx.onAdd(task, text)) { typed.set(task.id, text); if (input.isConnected) input.value = text; }
  };
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); } });
  return form;
}

export function lineRow(task, line, ctx) {
  const { types, step } = ctx;
  const type = typeOf(line, types);
  const role = roleOf(line, types);
  const row = element('div', `works-row${line.ai ? ' by-ai' : ''}`);
  const title = type?.title ?? line.type_name ?? 'Без вида';
  // In a task given to me only my own lines are mine to change (CONCEPT.md §2.16).
  const theirs = Boolean(task.given) && line.by !== undefined && line.by !== 'me';
  const open = button('works-line', '', () => ctx.onLine(task, line), `${title}: ${line.text || 'без описания'}${theirs ? '' : ' — изменить'}`);
  open.disabled = theirs;
  const cell = (name, text) => element('span', `works-cell works-${name}`, text);
  const sum = (value) => (value === undefined || value === null ? '' : moneyText(value, line.currency));
  const what = cell('what');
  what.append(element('span', 'works-text', line.text || (role === 'line' ? '—' : title)));
  const words = paramWords(line, types);
  if (words.length) what.append(element('span', 'works-params', words.join(' · ')));
  const busy = ctx.reading.has(line.id);
  if (line.by && line.by !== 'me') what.append(element('span', 'works-by', partyName(line.by)));
  if (busy || line.ai) {
    const mark = element('span', 'works-note', busy ? 'раскладываю…' : 'проверьте');
    if (!busy) mark.title = 'Строку разложил ИИ: нажмите на неё, чтобы проверить';
    what.append(mark);
  }
  // In a narrow box `meta` and `side` are one quiet row under the text; in a table their cells stand on their own (works.css).
  const meta = element('span', 'works-meta');
  meta.append(cell('type', title), cell('qty', qtyText(line, step)), cell('when', clock.format(new Date(line.at))));
  const side = element('span', 'works-side');
  side.append(cell('cost', sum(line.cost)), cell('act', role === 'line' && line.act ? 'в акт' : ''));
  open.append(what, cell('price', sum(line.price)), meta, side);
  row.append(open);
  if (ctx.onRead && !theirs && !busy && !type && !line.type_name && line.text) {
    const read = button('chip suggest works-read', '', () => ctx.onRead(task, line));
    read.append(icon('sparkle', 'chip-icon'), 'Разложить');
    row.append(read);
  }
  return row;
}

// A line under its record on the page (processpane.js): what · how much · the sum. What the record says already (`said`) is not said
// again — the kind stands for it; all the rest is in the line's window.
export function briefRow(task, line, ctx, said = '') {
  const type = typeOf(line, ctx.types);
  const title = type?.title ?? line.type_name ?? 'Без вида';
  const theirs = Boolean(task.given) && line.by !== undefined && line.by !== 'me';
  const words = (text) => text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  const heard = new Set(words(said));
  const own = line.text && line.text !== title && !words(line.text).every((word) => heard.has(word)) ? line.text : '';
  const row = button('process-row', '', () => ctx.onLine(task, line), `${title}: ${line.text || 'без описания'}${theirs ? '' : ' — изменить'}`);
  row.disabled = theirs;
  const what = element('span', 'process-row-what', title);
  const more = [own, ...paramWords(line, ctx.types)].filter(Boolean);
  if (more.length) what.append(element('span', 'process-row-more', more.join(' · ')));
  const busy = ctx.reading.has(line.id);
  if (busy || line.ai) what.append(element('span', 'works-note', busy ? 'раскладываю…' : 'проверьте'));
  const sum = line.price !== undefined && line.price !== null ? moneyText(line.price, line.currency) : line.cost !== undefined && line.cost !== null ? `мне ${moneyText(line.cost, line.currency)}` : '';
  row.append(what, element('span', 'process-row-qty', qtyText(line, ctx.step)), element('b', 'process-row-sum', sum));
  return row;
}

// → the block. ctx: { types, step, reading (ids of lines at the AI), onAdd(task, text) → Promise<boolean>, onLine(task, line | null),
// onRead(task, line) | null — no AI here, onTypes(), onExpand(task) | null, form — the phrase's field (false: «Процесс» has its own) }.
export function worksBlock(task, ctx) {
  const box = element('div', 'works');
  const works = task.works ?? [];
  const totals = totalsRow(works, ctx);
  if (totals) box.append(totals);
  const tools = element('div', 'works-tools');
  tools.append(button('link-button', '+ Строка', () => ctx.onLine(task, null)), button('link-button', 'Виды', () => ctx.onTypes()));
  if (ctx.onExpand && works.length) tools.append(button('link-button works-expand', 'Развернуть', () => ctx.onExpand(task)));
  if (ctx.form !== false) box.append(phraseForm(task, ctx));
  box.append(tools);
  if (!works.length) {
    box.append(element('p', 'drawer-empty', ctx.onRead ? 'Записей пока нет. Напишите, что сделали: ИИ разложит фразу на строки с временем и суммами.' : 'Записей пока нет. Напишите, что сделали, или добавьте строку с временем и суммой.'));
    return box;
  }
  const table = element('div', 'works-table');
  const head = element('div', 'works-head');
  head.setAttribute('aria-hidden', 'true');
  for (const title of ['Когда', 'Вид', 'Описание', 'Кол-во', 'Мне стоило', 'Клиенту', 'В акт']) head.append(element('span', 'works-cell', title));
  table.append(head, ...linesByTime(works).map((line) => lineRow(task, line, ctx)));
  box.append(table);
  return box;
}
