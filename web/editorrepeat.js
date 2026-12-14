// The panels of the task editor (taskeditor.js) for «Повтор» and «Напоминания» (CONCEPT.md §2.12). The words and the rules are repeats.js and
// reminders.js; nothing is written here, a choice goes to the draft. `repeatOf` is pure (tested in node).
import { fieldRow, suggestRow } from './editorrows.js';
import { MAX_EVERY, WEEKDAYS, WORKDAYS, nthWords, weekdayOf } from './repeats.js';
import { MAX_REMINDERS, isSilent, reminderOptions, reminderWords } from './reminders.js';

const MODES = [['day', 'Ежедневно'], ['week', 'Еженедельно'], ['month', 'Ежемесячно'], ['year', 'Ежегодно']];
const SHORT = { day: 'дн.', week: 'нед.', month: 'мес.', year: 'г.' };
const element = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', ...(text !== undefined ? { textContent: text } : {}) });
const button = (className, text, onClick) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; return node; };
const line = (label, ...items) => { const row = element('div', 'te-repeat-row'); row.append(element('span', 'te-repeat-label', label), ...items); return row; };
function select(label, options, value, onChange) {
  const node = element('select', 'te-select');
  node.setAttribute('aria-label', label);
  for (const [id, title] of options) node.append(Object.assign(document.createElement('option'), { value: String(id), textContent: title, selected: String(id) === String(value) }));
  node.onchange = () => onChange(node.value);
  return node;
}

// The repeat a filled panel means. `rule` — for months: 'date' | 'last' | 'nth'.
export function repeatOf({ every, n, days = [], rule = 'date', week = 1, weekday = 1, until = null }) {
  const count = Math.max(1, Math.min(MAX_EVERY, Math.round(Number(n)) || 1));
  return { every, n: count,
    ...(every === 'week' && days.length ? { days: [...days].sort((a, b) => a - b) } : {}),
    ...(every === 'month' && rule === 'last' ? { last_day: true } : {}),
    ...(every === 'month' && rule === 'nth' ? { nth: { week: Number(week), day: Number(weekday) } } : {}),
    ...(until ? { until } : {}) };
}

// `day` — the day the task stands on (or today): what «второй вторник» starts from.
export function repeatPanel(repeat, { day, onPick }) {
  const weekday = weekdayOf(day);
  const state = { every: repeat?.every ?? 'day', n: repeat?.n ?? 1, days: [...(repeat?.days ?? [])], rule: repeat?.last_day ? 'last' : repeat?.nth ? 'nth' : 'date',
    week: repeat?.nth?.week ?? Math.min(4, Math.ceil(Number(day.slice(8)) / 7)), weekday: repeat?.nth?.day ?? weekday, until: repeat?.until ?? null };
  const panel = element('div', 'te-panel te-repeat');
  const every = Object.assign(element('input', 'te-every'), { type: 'number', min: 1, max: MAX_EVERY, value: String(state.n), inputMode: 'numeric' });
  every.setAttribute('aria-label', 'Каждые');
  every.oninput = () => { state.n = every.value; };
  function draw() {
    const rows = [line('Режим', select('Режим повтора', MODES, state.every, (value) => { state.every = value; draw(); })), line('Частота', element('span', '', 'Каждые'), every, element('span', 'te-unit', SHORT[state.every]))];
    if (state.every === 'week') {
      const days = element('div', 'te-days');
      WEEKDAYS.forEach((title, index) => {
        const id = index + 1;
        const on = state.days.includes(id);
        const chip = button(`chip te-day ${on ? 'on' : 'suggest'}`, title, () => { state.days = on ? state.days.filter((item) => item !== id) : [...state.days, id]; draw(); });
        chip.setAttribute('aria-pressed', String(on));
        days.append(chip);
      });
      days.append(button('link-button', 'По будням', () => { state.days = [...WORKDAYS]; draw(); }));
      rows.push(line('Дни', days));
    }
    if (state.every === 'month') {
      rows.push(line('День', select('День месяца', [['date', 'По числу'], ['last', 'Последний день'], ['nth', 'День недели']], state.rule, (value) => { state.rule = value; draw(); })));
      if (state.rule === 'nth') rows.push(line('Какой', select('Какой по счёту', [1, 2, 3, 4, -1].map((week) => [week, nthWords({ week, day: Number(state.weekday) }).split(' ')[0]]), state.week, (value) => { state.week = value; }),
        select('День недели', WEEKDAYS.map((title, index) => [index + 1, title]), state.weekday, (value) => { state.weekday = value; draw(); })));
    }
    const until = Object.assign(element('input', 'te-time-input'), { type: 'date', value: state.until ?? '', min: day });
    until.setAttribute('aria-label', 'Повторять до');
    until.onchange = () => { state.until = until.value || null; draw(); };
    rows.push(line('До даты', until, ...(state.until ? [button('link-button', 'Без конца', () => { state.until = null; draw(); })] : [element('span', 'te-unit', 'без конца')])));
    panel.replaceChildren(...rows, button('te-ok', 'OK', () => onPick(repeatOf(state))));
  }
  draw();
  return panel;
}

const newId = () => crypto.randomUUID().slice(0, 8);
// The row «Напоминания»: chips, what can be added, a moment of one's own. `view` — the task as it is being edited; `onChange(list)`.
export function reminderRow(view, { onChange, hint = null }) {
  const list = view.reminders ?? [];
  const add = (value) => onChange([...list, { id: newId(), ...value }].slice(0, MAX_REMINDERS));
  let field = null;
  const own = { id: 'own', title: 'Своё время…', sub: '' };
  const full = list.length >= MAX_REMINDERS;
  const row = fieldRow('bell', suggestRow('bell', { placeholder: 'Напоминания', multi: true, full,
    chips: list.map((item) => ({ text: isSilent(view, item) ? `${reminderWords(item)} · нет даты` : reminderWords(item), onRemove: () => onChange(list.filter((other) => other !== item)) })),
    options: () => [...reminderOptions(view), own],
    onPick: (option) => {
      if (option.id !== 'own') { add(option.value); return; }
      field.hidden = false;
      field.querySelector('input').focus();
    } }));
  field = element('div', 'te-panel te-remind');
  field.hidden = true;
  const at = Object.assign(element('input', 'te-time-input'), { type: 'datetime-local' });
  at.setAttribute('aria-label', 'Когда напомнить');
  field.append(at, button('te-ok', 'OK', () => { const time = new Date(at.value); if (at.value && Number.isFinite(+time)) add({ at: time.toISOString() }); }));
  return [row, field, ...(list.length && hint ? [hint] : [])];
}
