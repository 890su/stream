// The window «Отчёты» (reports.js; owner 2026-12-24): a period, a grouping, the table; a row opens its tasks, a task — its page; «В таблицу» saves the
// lines for a spreadsheet. The choice is kept while the app is open.
import { openLayer } from './worksheet.js';
import { GROUPS, PERIODS, periodDays, report, reportEntries, csvOf } from './reports.js';
import { minutesText, moneyText } from './works.js';

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const button = (className, text, onClick, label) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; if (label) node.setAttribute('aria-label', label); return node; };
const state = { period: 'month', by: 'client', from: null, to: null, open: new Set() };
const dmy = (day) => day.split('-').reverse().join('.');

const moneyCell = (sum, key) => { const cell = element('span', 'rp-money'); const shown = sum.money.filter((item) => item[key]); cell.append(...(shown.length ? shown.map((item) => element('span', '', moneyText(item[key], item.currency))) : ['—'])); return cell; };
function row(title, sum, className, onClick, expanded) {
  const node = element(onClick ? 'button' : 'div', `rp-row ${className}`);
  if (onClick) { node.type = 'button'; node.onclick = onClick; if (expanded !== undefined) node.setAttribute('aria-expanded', String(expanded)); }
  node.append(element('span', 'rp-title', title), element('span', '', sum.fact ? minutesText(sum.fact) : '—'), element('span', '', sum.km ? String(sum.km).replace('.', ',') : '—'), moneyCell(sum, 'price'), moneyCell(sum, 'cost'), moneyCell(sum, 'paid'));
  return node;
}

// deps: { tasks(), types(), step, nameOf(party), openTask(id), notify(text) }
export function openReports(deps) {
  const { sheet, close, isOpen } = openLayer('works-window reports-window', 'Отчёты', 'div');
  const head = element('div', 'works-window-head');
  head.append(element('p', 'works-window-title', 'Отчёты'), button('icon-button', '×', close, 'Закрыть отчёты'));
  const body = element('div', 'works-window-body');
  sheet.append(head, body);
  const draw = () => {
    if (!isOpen()) return;
    const now = new Date();
    const days = state.period === 'own' ? { from: state.from, to: state.to } : periodDays(state.period, now);
    const types = deps.types();
    const result = report(reportEntries(deps.tasks(), types, { step: deps.step, nameOf: deps.nameOf }), { ...days, by: state.by });
    const chips = (items, current, pick, label) => { const line = element('div', 'chips rp-chips'); line.setAttribute('role', 'group'); line.setAttribute('aria-label', label); for (const [id, title] of Object.entries(items)) { const chip = button(`chip ${current === id ? 'on' : 'suggest'}`, title, () => { pick(id); draw(); }); chip.setAttribute('aria-pressed', String(current === id)); line.append(chip); } return line; };
    const own = element('div', 'rp-dates');
    for (const [key, label] of [['from', 'С'], ['to', 'По']]) {
      const input = Object.assign(element('input', 'details-input'), { type: 'date', value: days[key] ?? '', id: `report-${key}` });
      input.onchange = () => { state.from = days.from; state.to = days.to; state[key] = input.value || null; state.period = 'own'; draw(); };
      const field = element('label', '', label);
      field.append(input);
      own.append(field);
    }
    const table = element('div', 'rp-table');
    const top = element('div', 'rp-row rp-head');
    top.append(element('span', 'rp-title'), ...['Время', 'Км', 'Клиенту', 'Расход', 'Получено'].map((title) => element('span', '', title)));
    table.append(top);
    for (const group of result.groups) {
      const open = state.open.has(`${state.by}|${group.key}`);
      table.append(row(group.title, group.sum, 'rp-group', () => { const key = `${state.by}|${group.key}`; if (open) state.open.delete(key); else state.open.add(key); draw(); }, open));
      if (open) for (const { task, sum } of group.tasks) table.append(row(task.title, sum, 'rp-task', () => { close(); deps.openTask(task.id); }));
    }
    if (result.groups.length) table.append(row('Всего', result.total, 'rp-total'));
    const tools = element('div', 'works-tools');
    tools.append(button('link-button', 'В таблицу (CSV)', () => {
      const url = URL.createObjectURL(new Blob([csvOf(result.entries, types)], { type: 'text/csv;charset=utf-8' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: `Отчёт ${days.from ? dmy(days.from) : ''}${days.to ? `–${dmy(days.to)}` : ''}.csv`.replace('Отчёт .', 'Отчёт.') });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      deps.notify(`Строк в таблице: ${result.entries.length}`);
    }));
    body.replaceChildren(chips(PERIODS, state.period, (id) => { state.period = id; }, 'Период'), own, chips(GROUPS, state.by, (id) => { state.by = id; }, 'Группировка'),
      ...(result.groups.length ? [table, tools] : [element('p', 'drawer-empty', 'За это время строк отчёта нет. Они появляются из записей в задачах: «полтора часа, 36 км».')]));
  };
  draw();
  return { redraw: draw, isOpen };
}
