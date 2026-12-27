// What the app does with the work log (CONCEPT.md §2.14): what is written in «Процесс» (2026-12-19) is a comment, saved at once;
// when it holds something measurable the AI (`POST /api/tasks/works/read`) lays it out into lines pointing at it (`note`) —
// «Вернуть» takes them away, the comment stays. An old untyped line is laid out into lines that replace it. A line is edited or
// removed; the types are changed; the log opens in a window of its own («Развернуть»).
import { getSetting } from './db.js';
import { makeTaskChange, makeWorkTypeChange, nameUuid } from './shared.js';
import { holdRender } from './holdrender.js';
import { has } from './features.js';
import { worksBlock } from './worksview.js';
import { openLayer, openLineSheet } from './worksheet.js';
import { openTypesSheet } from './worktypes.js';
import { activeTypes, currencyFor, lineOfParsed, phraseLine } from './works.js';
import { measurable } from './process.js';
import { readRows, linesOfWords, linesOfWork, rowWords } from './wordrows.js';
import { element, button } from './dom.js';

// deps: { config, feed, queue(entry) → Promise, notify(text, action?), redraw() — the open task card,
//   comment(task, text) → Promise<id | null> — the comment written (taskpanes.js commentEntries) }.
export function setupWorks({ config, feed, queue, notify, redraw, comment }) {
  const hint = config.works?.measure_hint ?? '';
  const units = config.works?.units ?? ['шт', 'км', 'min'];
  const step = config.works?.billable_step_min ?? 15;
  const currencies = config.tasks?.currencies ?? ['PLN'];
  const reading = new Set(); // ids of the lines and comments at the AI now
  let shown = null; // draws the log's own window while it is open
  const refresh = () => { redraw(); shown?.(); };
  const failed = (error) => { notify(error.message); return false; };
  const write = (taskId, change) => queue(makeTaskChange(taskId, { op: 'update', ...change })).then(() => true, failed);
  const lineNow = (taskId, lineId) => feed.task(taskId)?.works?.find((line) => line.id === lineId) ?? null;
  const currency = (task) => currencyFor(task, feed.tasks(), currencies);

  async function ask(task, text) {
    const types = activeTypes(feed.workTypes()).map(({ id, title, role, unit, params }) => ({ id, title, role, unit, params }));
    const response = await fetch('/api/tasks/works/read', { method: 'POST',
      headers: { Authorization: `Bearer ${await getSetting('ownerToken')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: task.title, text, currency: currency(task), types }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(String(body.error ?? 'ИИ сейчас недоступен').replace(/^\d{3} /, '')); // the words without the HTTP status
    return body.lines ?? [];
  }

  // An untyped line laid out by the AI. The line is left alone when it changed or went away meanwhile.
  async function read(task, line) {
    if (reading.has(line.id)) return;
    if (!navigator.onLine) { notify('Записано. Разложить на строки можно, когда будет сеть'); return; }
    reading.add(line.id);
    refresh();
    try {
      const parsed = await ask(task, line.text);
      if (!parsed.length) { notify('Записано. ИИ не нашёл, что разложить: вид и суммы укажите сами'); return; }
      const now = lineNow(task.id, line.id);
      if (!now || now.type || now.text !== line.text) return;
      const round = crypto.randomUUID(); // a second reading after «Вернуть» makes lines of its own
      const lines = parsed.map((item, index) => lineOfParsed(item, { id: nameUuid(`work|${line.id}|${round}|${index}`), at: line.at, said: line.said ?? line.text, types: feed.workTypes() }));
      if (!await write(task.id, { works_set: lines, works_remove: [line.id] })) return;
      notify(`Разложено на строки: ${lines.length}`, { label: 'Вернуть', run: () => write(task.id, { works_set: [line], works_remove: lines.map((item) => item.id) }) });
    } catch (error) { notify(`Записано без разбора. ${error.message}`); } finally { reading.delete(line.id); refresh(); }
  }

  // A comment laid out into lines pointing at it. `asked` — the owner pressed «Разложить» (or wrote in the log's window): only
  // then an empty answer or a failure is said; a comment the AI finds nothing in just stays a comment.
  async function readNote(task, id, text, asked = false) {
    if (reading.has(id)) return;
    if (!navigator.onLine) { if (asked) notify('Разложить на работы можно, когда будет сеть'); return; }
    reading.add(id);
    refresh();
    try {
      const parsed = await ask(task, text);
      if (!parsed.length) { if (asked) notify('ИИ не нашёл здесь работ: строку можно добавить самому'); return; }
      const now = feed.task(task.id);
      if (!now || now.works?.some((line) => line.note === id)) return; // read already (another device, a second press)
      const at = new Date().toISOString();
      const lines = parsed.map((item, index) => ({ ...lineOfParsed(item, { id: nameUuid(`work|${id}|${index}`), at, said: text.slice(0, 1000), types: feed.workTypes() }), note: id }));
      if (!await write(task.id, { works_set: lines })) return;
      notify(`Работы: ${lines.length} ${lines.length === 1 ? 'строка' : lines.length < 5 ? 'строки' : 'строк'}`, { label: 'Вернуть', run: () => write(task.id, { works_remove: lines.map((item) => item.id) }) });
    } catch (error) { if (asked) notify(`Не разложено. ${error.message}`); } finally { reading.delete(id); refresh(); }
  }

  // What the device reads by itself (wordrows.js): the lines at once, offline and in the tasks app too. Not sure — left to the AI where it is on.
  function readHere(task, id, text) {
    const read = readRows(text);
    if (!read.rows.length || (!read.sure && has('ai'))) return false;
    const base = currency(task);
    const lines = linesOfWords(read, { id, at: new Date().toISOString(), said: text, types: feed.workTypes(), note: id, newId: (index) => nameUuid(`work|${id}|words|${index}`) })
      .map((line) => (line.cost !== undefined || line.price !== undefined ? { ...line, currency: line.currency ?? base } : line));
    void write(task.id, { works_set: lines }).then((ok) => { if (ok) notify(`Отчёт: ${read.rows.map(rowWords).join(' · ')}`, { label: 'Вернуть', run: () => write(task.id, { works_remove: lines.map((line) => line.id) }) }); });
    return true;
  }

  // A record of «Ход работы»: the comment, then its report lines when the words hold something measurable (`force` — ask the AI anyway).
  async function add(task, text, { force = false } = {}) {
    const id = await comment(task, text);
    if (!id) return false;
    await feed.render().catch(() => {}); // the comment is drawn before its lines
    if (!readHere(task, id, text) && has('ai') && (force || measurable(text, hint))) void readNote(task, id, text, force);
    return true;
  }

  // Work done, said as such (quickwrite.js): report lines by themselves, without a comment; words without a measure are a line too. What
  // the device is not sure of is one line as written, laid out by the AI where it is on.
  async function record(task, text) {
    const found = readRows(text);
    const unsure = !found.sure && has('ai') && measurable(text, hint);
    const id = crypto.randomUUID();
    const at = new Date().toISOString();
    const base = currency(task);
    const lines = unsure ? [phraseLine(text, { id, at })] : linesOfWork(found, { id, at, said: text, types: activeTypes(feed.workTypes()), newId: (index) => nameUuid(`work|${id}|words|${index}`) })
      .map((line) => (line.cost !== undefined || line.price !== undefined ? { ...line, currency: line.currency ?? base } : line));
    if (!await write(task.id, { works_set: lines })) return false;
    notify(!unsure && found.rows.length ? `Отчёт: ${found.rows.map(rowWords).join(' · ')}` : 'Работа записана', { label: 'Вернуть', run: () => write(task.id, { works_remove: lines.map((line) => line.id) }) });
    if (unsure) void feed.render().catch(() => {}).then(() => read(task, lines[0]));
    return true;
  }

  function newLine() {
    const type = activeTypes(feed.workTypes())[0] ?? null;
    return { id: crypto.randomUUID(), at: new Date().toISOString(), type: type?.id ?? null, text: '', unit: type?.unit, act: type?.act };
  }
  async function remove(task, line) {
    if (await write(task.id, { works_remove: [line.id] })) notify('Строка удалена', { label: 'Вернуть', run: () => write(task.id, { works_set: [line] }) });
  }
  const edit = (task, line) => openLineSheet(line ?? newLine(), { types: feed.workTypes(), units, currencies, currency: currency(task), notify,
    save: (next) => write(task.id, { works_set: [next] }), remove: line ? () => remove(task, line) : null });
  const types = () => openTypesSheet({ types: () => feed.workTypes(), units, notify,
    save: (id, change) => queue(makeWorkTypeChange(id, change)).then(async () => { await feed.render(); return true; }, failed) });

  const context = () => ({ types: feed.workTypes(), step, reading, hint, onAdd: add, onRecord: record, onLine: edit, onRead: has('ai') ? read : null,
    onReadNote: has('ai') ? (task, view) => readNote(task, view.id, view.text ?? '', true) : null, onTypes: types, onExpand: open });

  // The log in a window, as a table on a wide screen.
  function open(task) {
    const { sheet, close, isOpen } = openLayer('works-window', `Журнал работ: ${task.title}`, 'div');
    const head = element('div', 'works-window-head');
    head.append(element('p', 'works-window-title', task.title), button('icon-button', '×', close, 'Закрыть журнал работ'));
    const body = element('div', 'works-window-body');
    sheet.append(head, body);
    shown = holdRender(body, () => {
      if (!isOpen()) { shown = null; return; }
      const now = feed.task(task.id);
      // The window is for work: its phrase is a comment read into lines whatever the words (`force`).
      if (now) body.replaceChildren(worksBlock(now, { ...context(), onExpand: null, onAdd: (item, text) => add(item, text, { force: true }) })); else close();
    });
    shown();
    if (!task.works?.length) body.querySelector('.works-input')?.focus();
  }

  // A record written in the card's input to no chat (composer.js `composer:sent`): read into work lines like «Процесс»'s own field.
  const fromComment = (taskId, id, text) => {
    const task = feed.task(taskId);
    if (task && !readHere(task, id, text) && has('ai') && measurable(text, hint)) void readNote(task, id, text);
  };

  return { context, open, record, fromComment, render: () => shown?.() };
}
