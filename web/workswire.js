// What the app does with the work log (CONCEPT.md §2.14): a phrase is saved at once as an untyped line and then laid out by the
// AI (`POST /api/tasks/works/read`) into lines that replace it — «Вернуть» puts it back, a failure leaves it as it was; a line is
// edited or removed; the types are changed; the log opens in a window of its own («Развернуть», «Записать работу»).
import { getSetting } from './db.js';
import { makeTaskChange, makeWorkTypeChange, nameUuid } from './shared.js';
import { holdRender } from './holdrender.js';
import { has } from './features.js';
import { worksBlock, element, button } from './worksview.js';
import { openLayer, openLineSheet } from './worksheet.js';
import { openTypesSheet } from './worktypes.js';
import { activeTypes, currencyFor, lineOfParsed, phraseLine } from './works.js';

// deps: { config, feed, queue(entry) → Promise, notify(text, action?), redraw() — the open task card }.
export function setupWorks({ config, feed, queue, notify, redraw }) {
  const units = config.works?.units ?? ['шт', 'км', 'min'];
  const step = config.works?.billable_step_min ?? 15;
  const currencies = config.tasks?.currencies ?? ['PLN'];
  const reading = new Set(); // ids of the lines at the AI now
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

  async function add(task, text) {
    const line = phraseLine(text, { id: crypto.randomUUID(), at: new Date().toISOString() });
    if (!await write(task.id, { works_set: [line] })) return false;
    await feed.render().catch(() => {}); // the line is in the journal before the AI's answer looks for it
    if (has('ai')) void read(task, line);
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

  const context = () => ({ types: feed.workTypes(), step, reading, onAdd: add, onLine: edit, onRead: has('ai') ? read : null, onTypes: types, onExpand: open });

  // The log in a window: from a long press on a task, or as a table on a wide screen.
  function open(task) {
    const { sheet, close, isOpen } = openLayer('works-window', `Журнал работ: ${task.title}`, 'div');
    const head = element('div', 'works-window-head');
    head.append(element('p', 'works-window-title', task.title), button('icon-button', '×', close, 'Закрыть журнал работ'));
    const body = element('div', 'works-window-body');
    sheet.append(head, body);
    shown = holdRender(body, () => {
      if (!isOpen()) { shown = null; return; }
      const now = feed.task(task.id);
      if (now) body.replaceChildren(worksBlock(now, { ...context(), onExpand: null })); else close();
    });
    shown();
    if (!task.works?.length) body.querySelector('.works-input')?.focus();
  }

  return { context, open, render: () => shown?.() };
}
