// A month calendar as in Doit.im's date pickers (owner, 2026-12-02: «сделай максимально близко к Doit.im»): the month
// and two arrows on top, the weekdays, a grid of days; the chosen day is a filled circle, today is ringed. Weeks start on
// Monday. `monthGrid` and `shiftMonth` are pure (tested in node); `miniCalendar` draws it.
const pad = (value) => String(value).padStart(2, '0');
export const dayKey = (year, month, date) => `${year}-${pad(month + 1)}-${pad(date)}`;
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

// The weeks of a month (month 0–11): rows of seven cells, a day 'YYYY-MM-DD' or null before the 1st and after the last.
export function monthGrid(year, month) {
  const first = (new Date(year, month, 1).getDay() + 6) % 7; // Monday = 0
  const count = new Date(year, month + 1, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, index) => dayKey(year, month, index + 1))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

// { year, month } moved by `delta` months.
export function shiftMonth({ year, month }, delta) {
  const at = year * 12 + month + delta;
  return { year: Math.floor(at / 12), month: ((at % 12) + 12) % 12 };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// `value` — the chosen day or null; `today` — 'YYYY-MM-DD'; `onPick(day)` on a tap; `marks(day)` — optional, true
// puts a dot under a day that has things (the calendar, calview.js). → { node, set(day) }.
export function miniCalendar({ value = null, today, onPick, marks = null }) {
  let chosen = value;
  const base = value ?? today;
  let shown = { year: Number(base.slice(0, 4)), month: Number(base.slice(5, 7)) - 1 };
  const node = element('div', 'mini-cal');
  const draw = () => {
    const head = element('div', 'mini-cal-head');
    const arrow = (delta, text, label) => {
      const button = element('button', 'mini-cal-arrow', text);
      button.type = 'button';
      button.setAttribute('aria-label', label);
      button.onclick = () => { shown = shiftMonth(shown, delta); draw(); };
      return button;
    };
    head.append(arrow(-1, '‹', 'Предыдущий месяц'), element('span', 'mini-cal-title', `${MONTHS[shown.month]} ${shown.year}`), arrow(1, '›', 'Следующий месяц'));
    const grid = element('div', 'mini-cal-grid');
    grid.setAttribute('role', 'grid');
    for (const name of WEEKDAYS) grid.append(element('span', 'mini-cal-weekday', name));
    for (const week of monthGrid(shown.year, shown.month)) {
      for (const day of week) {
        if (!day) { grid.append(element('span', 'mini-cal-gap')); continue; }
        const cell = element('button', `mini-cal-day${day === chosen ? ' on' : ''}${day === today ? ' today' : ''}${marks?.(day) ? ' marked' : ''}`, String(Number(day.slice(8))));
        cell.type = 'button';
        cell.setAttribute('aria-label', day.split('-').reverse().join('.'));
        cell.setAttribute('aria-pressed', String(day === chosen));
        cell.onclick = () => { chosen = day; draw(); onPick(day); };
        grid.append(cell);
      }
    }
    node.replaceChildren(head, grid);
  };
  draw();
  return { node, set: (day) => { chosen = day; if (day) shown = { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) - 1 }; draw(); } };
}
