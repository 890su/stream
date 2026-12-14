// The work log of a task (CONCEPT.md §2.14, owner 2026-12-14): the types of its lines (registry/works.json and the owner's
// `work_type_change`), a line's words, the totals and what the closing report takes from them. Money is for the whole line;
// currencies are never added together. Pure: no DOM — tested in node.

const order = (a, b) => a.ts.localeCompare(b.ts) || (a.received_at ?? '￿').localeCompare(b.received_at ?? '￿');
export const TIME = 'min'; // the unit of time
export const DISTANCE = 'км';
export const PARAM_KINDS = { text: 'Текст', number: 'Число', minutes: 'Время', money: 'Деньги', date: 'Дата', bool: 'Да / нет' };
export const ROLES = { line: 'Работа, вещь или расход', deal: 'Договорённость о цене', payment: 'Полученные деньги' };

// The types: the registry's as created, then every change; by position, then by title. Archived ones stay for old lines.
export function foldWorkTypes(events, defaults = []) {
  const types = new Map(defaults.map((item) => [item.id, { ...item, status: 'active', own: false }]));
  for (const event of events.filter((item) => item.kind === 'work_type_change').sort(order)) {
    const id = event.payload?.ref?.id;
    const change = event.payload?.data?.work_type ?? {};
    if (!types.has(id)) {
      if (change.op !== 'create') continue;
      types.set(id, { id, title: change.title, role: 'line', unit: null, act: false, params: [], pos: 1000 + types.size, status: 'active', own: true });
    }
    const type = types.get(id);
    for (const key of ['title', 'role', 'unit', 'act', 'params', 'pos', 'status']) if (change[key] !== undefined) type[key] = change[key];
  }
  return [...types.values()].sort((a, b) => a.pos - b.pos || a.title.localeCompare(b.title, 'ru'));
}
export const activeTypes = (types) => types.filter((type) => type.status !== 'archived');
export const typeOf = (line, types) => types.find((type) => type.id === line.type) ?? null;
export const roleOf = (line, types) => typeOf(line, types)?.role ?? 'line';

// The lines, the newest first; lines of one moment keep the order they were written in.
export const linesByTime = (works = []) => works.map((line, index) => ({ line, index }))
  .sort((a, b) => Date.parse(b.line.at) - Date.parse(a.line.at) || a.index - b.index).map(({ line }) => line);

const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const number = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });
export const moneyText = (value, currency) => `${number.format(round(value))}${currency ? ` ${currency}` : ''}`;
export function minutesText(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  return hours ? `${hours} ч${total % 60 ? ` ${total % 60} мин` : ''}` : `${total} мин`;
}

// The billable minutes of a time line «в акт»: its own value, else the time rounded up to the step; null — not time, or
// nothing to bill.
export function billableOf(line, step = 15) {
  if (line.unit !== TIME || !line.act) return null;
  const own = line.fields?.billable_min;
  if (typeof own === 'number') return own;
  return line.qty > 0 ? Math.ceil(line.qty / step) * step : null;
}

// «2 шт», «64 км», «1 ч 20 мин → 1 ч 30 мин» (the billable time when it differs); '' — none.
export function qtyText(line, step = 15) {
  if (line.qty === null || line.qty === undefined) return '';
  if (line.unit !== TIME) return `${number.format(line.qty)}${line.unit ? ` ${line.unit}` : ''}`;
  const billable = billableOf(line, step);
  return `${minutesText(line.qty)}${billable !== null && billable !== line.qty ? ` → ${minutesText(billable)}` : ''}`;
}

// The filled parameters of a line in words, the billable time left out (the quantity says it). Parameters the type no
// longer has stay under their own key.
export function paramWords(line, types) {
  const params = typeOf(line, types)?.params ?? [];
  return Object.entries(line.fields ?? {}).filter(([key, value]) => key !== 'billable_min' && value !== '' && value !== false).map(([key, value]) => {
    const param = params.find((item) => item.id === key);
    const title = param?.title ?? key;
    if (value === true) return title;
    const text = param?.kind === 'minutes' ? minutesText(value) : param?.kind === 'money' ? moneyText(value, line.currency)
      : param?.kind === 'date' ? String(value).split('-').reverse().join('.') : typeof value === 'number' ? number.format(value) : value;
    return `${title}: ${text}`;
  });
}

// The totals: { count, fact, billable (minutes), km, money: [{ currency, cost, lines, deal, paid, price, left }] } — `lines` is the
// sum of the lines «в акт», `deal` the latest agreement (null — none), `price` what is to be paid, `left` what is not paid yet.
export function workTotals(works = [], types = [], step = 15) {
  const money = new Map();
  const of = (line) => {
    const key = line.currency ?? '';
    if (!money.has(key)) money.set(key, { currency: key, cost: 0, lines: 0, deal: null, dealAt: -Infinity, paid: 0 });
    return money.get(key);
  };
  const totals = { count: works.length, fact: 0, billable: 0, km: 0 };
  for (const line of works) {
    const role = roleOf(line, types);
    const price = line.price ?? null;
    if (role === 'payment') { if (price !== null) of(line).paid += price; continue; }
    if (role === 'deal') {
      const sum = price === null ? null : of(line);
      if (sum && Date.parse(line.at) >= sum.dealAt) { sum.deal = price; sum.dealAt = Date.parse(line.at); }
      continue;
    }
    if (line.unit === TIME) { totals.fact += line.qty ?? 0; totals.billable += billableOf(line, step) ?? 0; }
    if (line.unit === DISTANCE) totals.km += line.qty ?? 0;
    if (line.cost) of(line).cost += line.cost;
    if (price !== null && line.act) of(line).lines += price;
  }
  totals.km = round(totals.km);
  totals.money = [...money.values()].map(({ dealAt: _at, ...sum }) => {
    const price = sum.deal ?? sum.lines;
    return { ...sum, cost: round(sum.cost), lines: round(sum.lines), paid: round(sum.paid), price: round(price), left: round(price - sum.paid) };
  });
  return totals;
}

// The totals as facts to show: [{ label, value, strong? }]; none — an empty list.
export function totalFacts(totals) {
  const facts = [];
  if (totals.fact) facts.push({ label: 'Время', value: minutesText(totals.fact) });
  if (totals.billable && totals.billable !== totals.fact) facts.push({ label: 'Оплачиваемое', value: minutesText(totals.billable) });
  if (totals.km) facts.push({ label: 'Пробег', value: `${number.format(totals.km)} км` });
  for (const sum of totals.money) {
    if (sum.cost) facts.push({ label: 'Затраты', value: moneyText(sum.cost, sum.currency) });
    if (sum.price) facts.push({ label: sum.deal !== null ? 'Договорились' : 'К оплате', value: moneyText(sum.price, sum.currency), strong: true });
    if (sum.paid) facts.push({ label: 'Получено', value: moneyText(sum.paid, sum.currency) });
    if (sum.paid && sum.price && sum.left) facts.push({ label: sum.left > 0 ? 'Осталось' : 'Переплата', value: moneyText(Math.abs(sum.left), sum.currency), strong: sum.left > 0 });
  }
  return facts;
}

// What the closing report starts with (values for its inputs, strings): the time, the price, the costs, what was done. With
// several currencies — the one most lines are in.
export function reportFromWorks(works = [], types = [], step = 15) {
  if (!works.length) return {};
  const totals = workTotals(works, types, step);
  const uses = (currency) => works.filter((line) => (line.currency ?? '') === currency && (line.price || line.cost)).length;
  const sum = [...totals.money].sort((a, b) => uses(b.currency) - uses(a.currency))[0];
  const texts = [...works].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).filter((line) => roleOf(line, types) === 'line' && line.unit !== DISTANCE && line.text.trim()).map((line) => line.text.trim());
  const values = {};
  if (totals.fact) values.duration_min = String(totals.fact);
  if (sum?.price) values.cost = String(sum.price);
  if (sum?.cost) values.expenses = String(sum.cost);
  if (sum?.currency && (sum.price || sum.cost)) values.currency = sum.currency;
  if (texts.length) values.note = [...new Set(texts)].join('; ').slice(0, 500);
  return values;
}

// The currency a new line starts with: the last one used in the task, else in its project, else the first known.
export function currencyFor(task, tasks = [], currencies = ['PLN']) {
  const last = (list) => list.flatMap((item) => item.works ?? []).filter((line) => line.currency).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]?.currency;
  return last([task]) ?? (task.project ? last(tasks.filter((item) => item.project === task.project)) : undefined) ?? currencies[0] ?? 'PLN';
}

// A line as the AI read it → a line of the journal; nothing unsaid is kept.
export function lineOfParsed(parsed, { id, at, said, types }) {
  const type = types.find((item) => item.id === parsed.type) ?? null;
  const line = { id, at: parsed.at ?? at, type: type?.id ?? null, text: String(parsed.text ?? '').slice(0, 1000), act: parsed.act ?? type?.act ?? false, said, ai: true };
  for (const key of ['qty', 'unit', 'cost', 'price', 'currency']) if (parsed[key] !== undefined && parsed[key] !== null) line[key] = parsed[key];
  if (parsed.fields && Object.keys(parsed.fields).length) line.fields = parsed.fields;
  return line;
}

// A new untyped line of what was typed.
export const phraseLine = (text, { id, at }) => ({ id, at, type: null, text: text.slice(0, 1000), act: false, said: text.slice(0, 1000) });
