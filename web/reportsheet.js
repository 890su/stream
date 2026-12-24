// The closing report (CONCEPT.md §2.9, owner 2026-12-06: «что сделано, что осталось, сколько заняло»): a window with the
// owner's free text, «✨ Разобрать» (the AI lays the text out over the fields — a preview to edit, nothing saved by
// itself), «Результат», «Что осталось» and the template's fields. Saving writes the report; the template's empty fields
// stay `missing` for the evening summary. «Что осталось» offers the next task with the same counterparty and project.
// What the report does not say yet comes from the work log (`fromWorks`, works.js): time, price, costs, what was done.
// `sheetKeys`, `reportChange` and `nextTaskChange` are pure (tested in node); `openReportSheet` draws the window.
import { reportKeys, buildReport } from './donecard.js';
import { backStack } from './backclose.js';
import { icon } from './icons.js';

// The hooks the app sets (app.js): `offer(task)` — a task closed from its card offers the report; `cancel(task)` — the
// reason of a cancel. taskbar.js calls them; null — not wired (the old behaviour).
export const taskReports = { offer: null, cancel: null };

const LEADING = ['note', 'left'];
export const COUNTED = ['duration_min', 'cost', 'expenses']; // what the report lines say (works.js reportFromWorks)

// The fields of the window: «Результат», «Что осталось», then the template's own (the free text is apart) and `extra` — the
// ones the work log filled (the price, the costs) though the template does not ask for them.
export function sheetKeys(task, tasksConfig, extra = []) {
  const fields = tasksConfig.report_fields ?? {};
  return [...new Set([...LEADING, ...reportKeys(task, tasksConfig), ...extra])].filter((key) => fields[key] && fields[key].type !== 'longtext');
}

// The task's change for what was typed: { change } or { error }. The free text goes to `text`; only the template's
// empty fields are `missing`; what was filled before and is not retyped stays.
export function reportChange(task, values, tasksConfig, extra = []) {
  const fields = tasksConfig.report_fields ?? {};
  const keys = sheetKeys(task, tasksConfig, extra);
  const built = buildReport(keys, values, fields, values.currency ?? tasksConfig.currencies?.[0] ?? 'PLN');
  if (built.error) return { error: built.error };
  const { missing: _old, ...before } = task.report ?? {};
  const template = reportKeys(task, tasksConfig);
  const report = { ...before, ...built.report };
  const text = String(values.text ?? '').trim();
  if (text && fields.text) report.text = text.slice(0, 4000);
  report.missing = template.filter((key) => !(key in report));
  return { change: { op: 'update', report } };
}

// The next task from «Что осталось»: its first line as the title, the same counterparty and project, mine to do.
export function nextTaskChange(task, left) {
  const title = String(left ?? '').trim().split('\n')[0].slice(0, 120);
  if (!title) return null;
  return { op: 'create', title, status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] }, note: `После «${task.title}»`,
    ...(task.counterparty ? { counterparty: task.counterparty } : {}), ...(task.project ? { project: task.project } : {}) };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const INPUT = { minutes: { type: 'text', inputMode: 'decimal', placeholder: '90 или 1:30' }, money: { type: 'text', inputMode: 'decimal', placeholder: '0' },
  datetime: { type: 'datetime-local' }, tags: { type: 'text', placeholder: '#метка' }, text: { type: 'text', placeholder: '' } };

// What a field shows of a saved value.
const shown = (field, value) => (value === undefined || value === null ? '' : field.type === 'tags' && Array.isArray(value) ? value.join(' ')
  : field.type === 'datetime' ? String(value).slice(0, 16) : String(value));

// deps: { config, fromWorks(task) → values for the inputs, read(task, text, keys) → Promise<values> (the AI), save(task, change) → Promise<boolean>,
//   createTask(change) → Promise, notify(text) }.
export function openReportSheet(task, deps) {
  const tasksConfig = deps.config.tasks ?? {};
  const fields = tasksConfig.report_fields ?? {};
  const works = deps.fromWorks?.(task) ?? {}; // the work log fills what the report does not say yet
  const extra = Object.keys(works);
  // The time and the money of the report lines are not typed a second time: the totals stand on top, the report takes them (2026-12-24).
  const totals = deps.totals?.(task) ?? null;
  const keys = sheetKeys(task, tasksConfig, extra).filter((key) => !totals || !COUNTED.includes(key));
  const layer = element('div', 'recipient-sheet-layer report-layer');
  const sheet = element('form', 'recipient-sheet report-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', `Отчёт по задаче ${task.title}`);
  const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
  const release = backStack?.opened(remove);
  const close = () => { remove(); release?.(); };
  const onKey = (event) => { if (event.key === 'Escape') close(); };

  sheet.append(element('p', 'recipient-sheet-title', `Отчёт: «${task.title}»`));
  const text = Object.assign(element('textarea', 'details-input report-text'), { name: 'text', rows: 4, placeholder: 'Что сделано, сколько заняло, километры и суммы…', value: task.report?.text ?? '' });
  text.setAttribute('aria-label', 'Отчёт своими словами');
  const read = element('button', 'chip suggest report-read');
  read.type = 'button';
  read.append(icon('sparkle', 'chip-icon'), 'Разобрать');
  read.title = 'ИИ разложит текст по полям — проверьте и сохраните';
  if (totals) sheet.append(totals);
  sheet.append(text);
  if (deps.read) sheet.append(read);

  const inputs = new Map();
  const grid = element('div', 'done-card-form report-fields');
  for (const key of keys) {
    const field = fields[key];
    const label = element('label', 'done-card-field');
    const input = Object.assign(document.createElement('input'), { name: key, ...INPUT[field.type], value: shown(field, task.report?.[key] ?? works[key]) });
    label.append(element('span', '', field.title), input);
    grid.append(label);
    inputs.set(key, input);
  }
  let currency = null;
  if (keys.some((key) => fields[key].type === 'money')) {
    const label = element('label', 'done-card-field');
    currency = Object.assign(document.createElement('select'), { name: 'currency' });
    for (const code of tasksConfig.currencies ?? ['PLN']) currency.append(Object.assign(document.createElement('option'), { value: code, textContent: code }));
    if (task.report?.currency ?? works.currency) currency.value = task.report?.currency ?? works.currency;
    label.append(element('span', '', 'Валюта'), currency);
    grid.append(label);
  }
  const next = Object.assign(document.createElement('input'), { type: 'checkbox', name: 'next' });
  const nextLabel = element('label', 'report-next');
  nextLabel.append(next, ' Создать следующую задачу из «Что осталось»');
  const syncNext = () => { const has = Boolean(inputs.get('left')?.value.trim()); nextLabel.hidden = !has; if (!has) next.checked = false; };
  inputs.get('left')?.addEventListener('input', () => { next.checked = Boolean(inputs.get('left').value.trim()); syncNext(); });
  syncNext();
  sheet.append(grid, nextLabel);

  read.onclick = async () => {
    if (!text.value.trim()) { deps.notify('Напишите отчёт своими словами'); text.focus(); return; }
    read.disabled = true;
    read.lastChild.textContent = 'Разбираю…';
    try {
      const values = await deps.read(task, text.value, keys);
      for (const [key, value] of Object.entries(values)) {
        if (key === 'currency' && currency) currency.value = value;
        const input = inputs.get(key);
        if (input && value) { input.value = key === 'tags' ? value.split(/\s+/).map((tag) => `#${tag.replace(/^#+/, '')}`).join(' ') : value; input.classList.add('report-filled'); }
      }
      if (values.left) { next.checked = true; }
      syncNext();
      if (!Object.keys(values).length) deps.notify('ИИ не нашёл в тексте значений полей');
    } catch (error) { deps.notify(error.message); }
    read.disabled = false;
    read.lastChild.textContent = 'Разобрать';
  };

  const save = async () => {
    const values = Object.fromEntries(new FormData(sheet));
    // The words are a record of «Ход работы», the last one; the report keeps the result and the numbers.
    const said = String(values.text ?? '').trim();
    if (deps.record && said && said !== task.report?.text) {
      submit.disabled = true;
      const added = await deps.record(task, said);
      submit.disabled = false;
      if (!added) return;
      delete values.text;
      if (!String(values.note ?? '').trim() || values.note === works.note) values.note = said.replace(/\s+/g, ' ').slice(0, 500);
      Object.assign(works, Object.fromEntries(Object.entries(deps.fromWorks(task, added)).filter(([key]) => key !== 'note')));
    }
    for (const key of [...COUNTED, 'currency']) if (works[key] && !String(values[key] ?? '').trim()) values[key] = works[key];
    const result = reportChange(task, values, tasksConfig, Object.keys(works));
    if (result.error) { deps.notify(result.error); return; }
    if (!await deps.save(task, result.change)) return;
    const following = next.checked ? nextTaskChange(task, values.left) : null;
    close();
    if (following) await deps.createTask(following);
  };
  sheet.onsubmit = (event) => { event.preventDefault(); void save(); };
  const actions = element('div', 'done-card-actions');
  const submit = element('button', 'primary', 'Сохранить');
  submit.type = 'submit';
  const later = element('button', 'link-button', 'Позже');
  later.type = 'button';
  later.onclick = close;
  actions.append(submit, later);
  sheet.append(actions, element('p', 'done-card-text', 'Пустые поля шаблона останутся в вечерней сводке.'));
  layer.onclick = (event) => { if (event.target === layer) close(); };
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  text.focus();
}
