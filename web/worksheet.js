// One line of the work log in a window (CONCEPT.md §2.14): its type, what, when, how much, what it cost me, what the client pays,
// «в акт» and the type's own parameters. `lineOf` makes the line from what was typed — pure, tested in node; saving and removing
// are the caller's. An agreement and a payment ask only the sum. `openLayer` is the window the log's other sheets use too.
import { backStack } from './backclose.js';
import { parseMinutes } from './donecard.js';
import { element, button } from './worksview.js';
import { TIME, activeTypes } from './works.js';

const numberOf = (raw) => Number(String(raw).replace(/[\s ]/g, '').replace(',', '.'));
const empty = (raw) => !String(raw ?? '').trim();
const clockOf = (minutes) => (typeof minutes === 'number' ? `${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, '0')}` : '');

// { line } or { error }: the line `base` with the typed `values` ({ text, at, qty, unit, cost, price, currency, act, fields }).
export function lineOf(base, type, values) {
  const at = new Date(values.at);
  if (Number.isNaN(at.getTime())) return { error: 'Укажите дату и время' };
  const line = { id: base.id, at: at.toISOString(), type: type?.id ?? null, text: String(values.text ?? '').trim().slice(0, 1000), act: false };
  if (base.said) line.said = base.said;
  const role = type?.role ?? 'line';
  if (role === 'line') {
    line.act = Boolean(values.act);
    if (!empty(values.qty)) {
      const time = values.unit === TIME;
      const qty = time ? parseMinutes(String(values.qty)) : numberOf(values.qty);
      if (qty === null || !Number.isFinite(qty) || qty < 0) return { error: time ? 'Время: например 90, 1:30 или 1,5 ч' : 'Количество — числом' };
      line.qty = qty;
      if (values.unit) line.unit = values.unit;
    }
  }
  for (const [key, title] of role === 'line' ? [['cost', 'Мне стоило'], ['price', 'Клиенту']] : [['price', 'Сумма']]) {
    if (empty(values[key])) continue;
    const sum = numberOf(values[key]);
    if (!Number.isFinite(sum)) return { error: `«${title}» — сумма числом` };
    line[key] = sum;
  }
  if (role !== 'line' && line.price === undefined) return { error: 'Укажите сумму' };
  if (line.cost !== undefined || line.price !== undefined) line.currency = values.currency;
  const fields = {};
  // Parameters an earlier type left stay: nothing is lost by a change of the type.
  for (const [key, value] of Object.entries(base.fields ?? {})) if (!type?.params.some((param) => param.id === key)) fields[key] = value;
  for (const param of type?.params ?? []) {
    const raw = values.fields?.[param.id];
    if (param.kind === 'bool') { if (raw) fields[param.id] = true; continue; }
    if (empty(raw)) continue;
    const value = param.kind === 'minutes' ? parseMinutes(String(raw)) : param.kind === 'number' || param.kind === 'money' ? numberOf(raw) : String(raw).trim().slice(0, 500);
    if (value === null || (typeof value === 'number' && !Number.isFinite(value))) return { error: `«${param.title}» заполнено неверно` };
    fields[param.id] = value;
  }
  if (Object.keys(fields).length) line.fields = fields;
  if (!line.text && line.qty === undefined && line.cost === undefined && line.price === undefined) return { error: 'Опишите, что сделано, или укажите количество' };
  return { line };
}

const pad = (value) => String(value).padStart(2, '0');
const localInput = (iso) => { const at = new Date(iso); return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`; };
export const unitTitle = (unit) => (unit === TIME ? 'время' : unit || 'без единицы');

export function field(title, input) {
  const label = element('label', 'done-card-field');
  label.append(element('span', '', title), input);
  return label;
}
export function checkbox(title, input) {
  const label = element('label', 'works-check');
  label.append(input, ` ${title}`);
  return label;
}
const textInput = (value, extra = {}) => Object.assign(document.createElement('input'), { type: 'text', value: value ?? '', ...extra });
function select(options, value) {
  const node = document.createElement('select');
  for (const [id, title] of options) node.append(Object.assign(document.createElement('option'), { value: id, textContent: title }));
  node.value = value ?? '';
  return node;
}

// A layer with a sheet that the back button, Escape and a tap outside close; only the top one hears Escape. `tag` — 'form', or
// 'div' for a window with a form of its own inside.
export function openLayer(className, label, tag = 'form') {
  const layer = element('div', 'recipient-sheet-layer works-layer');
  const sheet = element(tag, `recipient-sheet ${className}`);
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', label);
  const onKey = (event) => { if (event.key === 'Escape' && !layer.nextElementSibling?.classList.contains('recipient-sheet-layer')) { event.stopImmediatePropagation(); close(); } };
  const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
  const release = backStack?.opened(remove);
  const close = () => { if (!layer.isConnected) return; remove(); release?.(); };
  layer.onclick = (event) => { if (event.target === layer) close(); };
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  return { sheet, close, isOpen: () => layer.isConnected };
}

// deps: { types, units, currencies, currency, save(line) → Promise<boolean>, remove() | null, notify(text) }.
export function openLineSheet(line, deps) {
  const { types, units, currencies, notify } = deps;
  const { sheet, close } = openLayer('works-sheet', deps.remove ? 'Строка журнала работ' : 'Новая строка журнала работ');
  const known = activeTypes(types);
  const current = types.find((item) => item.id === line.type) ?? null;
  if (current && !known.includes(current)) known.unshift(current);
  let type = current;
  const at = Object.assign(document.createElement('input'), { type: 'datetime-local', value: localInput(line.at) });
  const text = Object.assign(element('textarea', 'details-input works-what-input'), { rows: 2, maxLength: 1000, value: line.text ?? '', placeholder: 'Что сделано или что это' });
  text.setAttribute('aria-label', 'Описание');
  const typePick = select([['', 'Без вида'], ...known.map((item) => [item.id, item.title])], line.type ?? '');
  const unitIds = [...new Set([...units, ...types.map((item) => item.unit), line.unit])].filter(Boolean);
  const unit = select([['', 'без единицы'], ...unitIds.map((item) => [item, unitTitle(item)])], line.unit ?? '');
  const qty = textInput(line.unit === TIME ? clockOf(line.qty) : line.qty, { inputMode: 'decimal' });
  const cost = textInput(line.cost, { inputMode: 'decimal' });
  const price = textInput(line.price, { inputMode: 'decimal' });
  const currency = select(currencies.map((code) => [code, code]), line.currency ?? deps.currency);
  const act = Object.assign(document.createElement('input'), { type: 'checkbox', checked: Boolean(line.act) });
  const inputs = new Map(); // the parameters' inputs, kept while the type changes
  const grid = element('div', 'done-card-form works-fields');

  const paramInput = (param) => {
    if (inputs.has(param.id)) return inputs.get(param.id);
    const value = line.fields?.[param.id];
    const input = param.kind === 'bool' ? Object.assign(document.createElement('input'), { type: 'checkbox', checked: value === true })
      : param.kind === 'date' ? Object.assign(document.createElement('input'), { type: 'date', value: value ?? '' })
        : textInput(param.kind === 'minutes' ? clockOf(value) : value, { inputMode: param.kind === 'text' ? 'text' : 'decimal', placeholder: param.kind === 'minutes' ? '1:30' : '' });
    inputs.set(param.id, input);
    return input;
  };
  const draw = () => {
    const role = type?.role ?? 'line';
    const time = unit.value === TIME;
    const params = type?.params ?? [];
    qty.placeholder = time ? '90 или 1:30' : '';
    const nodes = [field('Вид', typePick), field('Когда', at)];
    if (role === 'line') nodes.push(field(time ? 'Сколько времени' : 'Количество', qty), field('Единица', unit), field('Мне стоило', cost), field('Клиенту', price), field('Валюта', currency));
    else nodes.push(field('Сумма', price), field('Валюта', currency));
    nodes.push(...params.filter((param) => param.kind !== 'bool').map((param) => field(param.title, paramInput(param))));
    if (role === 'line') nodes.push(checkbox('Выставить в акт', act));
    nodes.push(...params.filter((param) => param.kind === 'bool').map((param) => checkbox(param.title, paramInput(param))));
    grid.replaceChildren(...nodes);
  };
  typePick.onchange = () => {
    type = types.find((item) => item.id === typePick.value) ?? null;
    if (type && empty(qty.value)) unit.value = type.unit ?? '';
    if (type) act.checked = type.act;
    draw();
  };
  unit.onchange = draw;
  draw();

  const actions = element('div', 'done-card-actions');
  const submit = element('button', 'primary', 'Сохранить');
  submit.type = 'submit';
  actions.append(submit, button('link-button', 'Закрыть', close));
  if (deps.remove) actions.append(button('link-button works-remove', 'Удалить', () => { close(); deps.remove(); }));
  sheet.append(text, grid, actions);
  if (line.said && line.said !== line.text) sheet.append(element('p', 'done-card-text', `Вы написали: «${line.said}»`));
  sheet.onsubmit = async (event) => {
    event.preventDefault();
    const fields = Object.fromEntries((type?.params ?? []).map((param) => [param.id, param.kind === 'bool' ? paramInput(param).checked : paramInput(param).value]));
    const made = lineOf(line, type, { text: text.value, at: at.value, qty: qty.value, unit: unit.value, cost: cost.value, price: price.value, currency: currency.value, act: act.checked, fields });
    if (made.error) { notify(made.error); return; }
    if (await deps.save(made.line)) close();
  };
  if (!deps.remove) text.focus();
}
