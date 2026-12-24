// Reports over the report lines of all tasks (CONCEPT.md §2.14, owner 2026-12-24: «отчёты с параметрами наподобие аналитик в Планфиксе»): the
// time, the kilometres and the money of a period by client, project, person or type of line, down to the tasks and to a table of lines.
// An agreed price stands for the lines of its task (as on the task's page): the lines «в акт» of a task with an agreement add nothing, the
// latest agreement counts on its day. Currencies are never added together. Pure: no DOM — tested in node.
import { TIME, DISTANCE, billableOf, roleOf, typeOf } from './works.js';
import { localDay, addDays } from './boxes.js';

export const GROUPS = { client: 'По клиентам', project: 'По проектам', who: 'По людям', type: 'По видам' };
const REST = { client: 'Без клиента', project: 'Без проекта', who: 'Я', type: 'Без вида' };
export const PERIODS = { week: 'Неделя', month: 'Месяц', last: 'Прошлый месяц', year: 'Год', all: 'Всё время' };

// The days of a period: { from, to } inclusive; null — no bound.
export function periodDays(id, now = new Date()) {
  const today = localDay(now);
  const first = (year, month) => localDay(new Date(year, month, 1));
  const [year, month] = [now.getFullYear(), now.getMonth()];
  if (id === 'week') { const monday = addDays(today, -((now.getDay() + 6) % 7)); return { from: monday, to: addDays(monday, 6) }; }
  if (id === 'month') return { from: first(year, month), to: addDays(first(year, month + 1), -1) };
  if (id === 'last') return { from: first(year, month - 1), to: addDays(first(year, month), -1) };
  if (id === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` };
  return { from: null, to: null };
}

// Every line of every task as an entry: { day, line, task, root, client, project, who, type, fact, billable, km, cost, paid, price, currency }.
// `nameOf(party)` — a person's name.
export function reportEntries(tasks, types, { step = 15, nameOf = (party) => party } = {}) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const rootOf = (task) => { let top = task; const seen = new Set(); while (top.parentTask && byId.has(top.parentTask.id) && !seen.has(top.id)) { seen.add(top.id); top = byId.get(top.parentTask.id); } return top; };
  const agreed = new Map(); // root|currency → the latest agreement
  const listed = tasks.filter((task) => !task.trashed && !task.unconfirmed && task.works?.length).map((task) => ({ task, root: rootOf(task) }));
  for (const { task, root } of listed) for (const line of task.works) {
    if (roleOf(line, types) !== 'deal' || line.price === null || line.price === undefined) continue;
    const key = `${root.id}|${line.currency ?? ''}`;
    if (!agreed.has(key) || Date.parse(line.at) >= Date.parse(agreed.get(key).at)) agreed.set(key, line);
  }
  return listed.flatMap(({ task, root }) => task.works.map((line) => {
    const role = roleOf(line, types);
    const deal = agreed.get(`${root.id}|${line.currency ?? ''}`);
    const price = line.price ?? 0;
    const worker = typeof line.fields?.who === 'string' && line.fields.who.trim() ? line.fields.who.trim() : line.by && line.by !== 'me' ? nameOf(line.by) : 'Я';
    return { day: localDay(new Date(line.at)), line, task, root,
      client: task.counterpartyTitle ?? root.counterpartyTitle ?? null, project: task.projectTitle ?? root.projectTitle ?? null, who: worker, type: typeOf(line, types)?.title ?? line.type_name ?? null,
      fact: role === 'line' && line.unit === TIME ? line.qty ?? 0 : 0, billable: role === 'line' ? billableOf(line, step) ?? 0 : 0, km: role === 'line' && line.unit === DISTANCE ? line.qty ?? 0 : 0,
      cost: role === 'line' ? line.cost ?? 0 : 0, paid: role === 'payment' ? price : 0, price: role === 'deal' ? (deal === line ? price : 0) : role === 'line' && line.act && !deal ? price : 0,
      currency: line.currency ?? null };
  }));
}

const round = (value) => Math.round(value * 100) / 100;
// { count, fact, billable, km, money: [{ currency, price, cost, paid, profit }] } of entries; `profit` — what the client pays without my costs.
export function sumOf(entries) {
  const sum = { count: entries.length, fact: 0, billable: 0, km: 0 };
  const money = new Map();
  for (const entry of entries) {
    for (const key of ['fact', 'billable', 'km']) sum[key] += entry[key];
    if (!entry.price && !entry.cost && !entry.paid) continue;
    const key = entry.currency ?? '';
    if (!money.has(key)) money.set(key, { currency: key, price: 0, cost: 0, paid: 0 });
    for (const field of ['price', 'cost', 'paid']) money.get(key)[field] += entry[field];
  }
  sum.km = round(sum.km);
  sum.money = [...money.values()].map((item) => ({ currency: item.currency, price: round(item.price), cost: round(item.cost), paid: round(item.paid), profit: round(item.price - item.cost) })).sort((a, b) => b.price - a.price);
  return sum;
}

// → { total, groups: [{ key, title, sum, tasks: [{ task, sum }] }] } of a period, the biggest first, the unnamed last.
export function report(entries, { from = null, to = null, by = 'client' } = {}) {
  const shown = entries.filter((entry) => (!from || entry.day >= from) && (!to || entry.day <= to));
  const groups = new Map();
  for (const entry of shown) { const key = entry[by] ?? ''; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(entry); }
  const weight = (sum) => sum.money.reduce((all, item) => all + item.price + item.paid, 0) * 1000 + sum.fact;
  return { total: sumOf(shown), entries: shown, groups: [...groups].map(([key, list]) => {
    const tasks = new Map();
    for (const entry of list) { if (!tasks.has(entry.root)) tasks.set(entry.root, []); tasks.get(entry.root).push(entry); }
    return { key, title: key || REST[by], sum: sumOf(list), tasks: [...tasks].map(([task, own]) => ({ task, sum: sumOf(own) })).sort((a, b) => weight(b.sum) - weight(a.sum)) };
  }).sort((a, b) => Number(!a.key) - Number(!b.key) || weight(b.sum) - weight(a.sum) || a.title.localeCompare(b.title, 'ru')) };
}

// The lines as a table for a spreadsheet: `;` between cells and a comma in numbers — how Excel in Russian and Polish reads it. A cell that begins like
// a formula is a text.
const HEAD = ['Дата', 'Клиент', 'Проект', 'Задача', 'Кто', 'Вид', 'Описание', 'Количество', 'Единица', 'Оплачиваемое, мин', 'Мне стоило', 'Клиенту', 'Получено', 'Валюта', 'В акт', 'Параметры'];
const cell = (value) => { const text = typeof value === 'number' ? String(value).replace('.', ',') : String(value ?? ''); const safe = typeof value !== 'number' && /^[=+\-@\t]/.test(text) ? `'${text}` : text; return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export function csvOf(entries, types) {
  const rows = [...entries].sort((a, b) => a.line.at.localeCompare(b.line.at)).map((entry) => {
    const { line, root, task } = entry;
    const params = Object.entries(line.fields ?? {}).filter(([key, value]) => !['billable_min', 'who'].includes(key) && value !== '' && value !== false)
      .map(([key, value]) => `${typeOf(line, types)?.params?.find((item) => item.id === key)?.title ?? key}: ${value === true ? 'да' : value}`).join(', ');
    return [entry.day.split('-').reverse().join('.'), entry.client, entry.project, root === task ? task.title : `${root.title} / ${task.title}`, entry.who, entry.type, line.text, line.qty ?? '', line.unit === TIME ? 'мин' : line.unit ?? '',
      entry.billable || '', entry.cost || '', entry.price || '', entry.paid || '', entry.currency, line.act ? 'да' : '', params];
  });
  return `\uFEFF${[HEAD, ...rows].map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}
