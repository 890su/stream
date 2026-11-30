// Parts of the task card on a phone (owner, 2026-11-30: «ничего не влезает»): the line «когда · срок · проект» that
// lives in the screen's header instead of the bare word «Задача», the tabs «Переписка · Подзадачи · Описание · Поля»
// (one body at a time — the rest of the screen is the open tab's), the foot of «Поля» (estimate, time in work, 🗑)
// and the drawn ⚡ icon shared with task rows. metaParts is pure (tested in node).
import { boxOf, boxTitle, startDay, localDay, addDays } from './boxes.js';
import { isOpen } from './taskfold.js';
import { workedMinutes } from './focus.js';

const SVG = 'http://www.w3.org/2000/svg';
const ICONS = {
  // One stroke family (1.75, round caps) like the app's other drawn icons.
  start: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  due: '<path d="M6 21V4"/><path d="M6 4h11l-2 4 2 4H6"/>',
  project: '<path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/>',
  repeat: '<path d="M17 3l3 3-3 3"/><path d="M4 11V9a3 3 0 0 1 3-3h13"/><path d="M7 21l-3-3 3-3"/><path d="M20 13v2a3 3 0 0 1-3 3H4"/>',
  someday: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8Z"/>',
  waiting: '<path d="M7 3h10M7 21h10"/><path d="M8 3c0 5 8 5 8 9s-8 4-8 9"/>',
  inbox: '<path d="M4 13l3-8h10l3 8v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z"/><path d="M4 13h5l1 2h4l1-2h5"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
};

export function icon(name, className = 'ui-icon') {
  const node = document.createElementNS(SVG, 'svg');
  node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('class', className);
  node.innerHTML = ICONS[name] ?? '';
  return node;
}

const pad = (value) => String(value).padStart(2, '0');
const short = (day) => { const [, month, date] = day.split('-'); return `${Number(date)}.${month}`; };
const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short' });

// A day in words: «сегодня», «завтра», a weekday this week, else «4.12».
function dayWord(day, now) {
  const today = localDay(now);
  if (day === today) return 'сегодня';
  if (day === addDays(today, 1)) return 'завтра';
  const days = Math.round((new Date(`${day}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86_400_000);
  return days > 0 && days < 7 ? weekday.format(new Date(`${day}T00:00:00`)) : short(day);
}

// The header line of a task: [{ key, icon, text, late }] — when to take it on (its box when it has no day), the due,
// the project, the repeat. Closed tasks say only when they were closed.
export function metaParts(task, { now = new Date(), projectTitle = null } = {}) {
  if (!isOpen(task)) {
    const at = task.doneAt ? new Date(task.doneAt) : null;
    return [{ key: 'start', icon: 'start', text: `${task.status === 'done' ? 'Готово' : 'Отменено'}${at ? ` ${dayWord(localDay(at), now)} ${pad(at.getHours())}:${pad(at.getMinutes())}` : ''}`, late: false }];
  }
  const parts = [];
  const day = startDay(task);
  const box = boxOf(task, now);
  if (day) {
    const time = task.start?.time ?? (task.plan?.start && !task.start ? `${pad(new Date(task.plan.start).getHours())}:${pad(new Date(task.plan.start).getMinutes())}` : null);
    parts.push({ key: 'start', icon: 'start', text: `${dayWord(day, now)}${time ? ` ${time}` : ''}`, late: day < localDay(now) });
  } else if (box) {
    parts.push({ key: 'start', icon: { someday: 'someday', waiting: 'waiting', inbox: 'inbox' }[box] ?? 'start', text: boxTitle(box), late: false });
  }
  if (task.due) {
    const due = String(task.due).slice(0, 10);
    parts.push({ key: 'due', icon: 'due', text: `до ${dayWord(due, now)}`, late: due < localDay(now) });
  }
  if (projectTitle) parts.push({ key: 'project', icon: 'project', text: projectTitle, late: false });
  else if (!task.project && task.project_options?.length) parts.push({ key: 'project', icon: 'project', text: 'Проект?', late: false });
  if (task.repeat) parts.push({ key: 'repeat', icon: 'repeat', text: '', late: false });
  return parts;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

// The header line: quiet, one row, each part a tap that opens «Поля».
export function metaLine(parts, onOpen) {
  const line = button('card-meta', '', onOpen, `${parts.map((part) => part.text || 'повтор').join(', ')} — изменить`);
  for (const part of parts) {
    const item = element('span', `card-meta-part${part.late ? ' late' : ''}`);
    item.append(icon(part.icon), ...(part.text ? [element('span', 'card-meta-text', part.text)] : []));
    line.append(item);
  }
  if (!parts.length) line.append(element('span', 'card-meta-part empty', 'Когда?'));
  return line;
}

// ⚡ beside the title: in work now, or a pause.
export function boltButton(task, onToggle, className = 'task-now') {
  const doing = task.status === 'doing';
  const node = button(`${className}${doing ? ' on' : ''}`, '', onToggle, doing ? `Пауза: ${task.title}` : `В работу сейчас: ${task.title}`);
  node.title = doing ? 'В работе — пауза' : 'В работу сейчас (Doit Now)';
  node.setAttribute('aria-pressed', String(doing));
  node.append(icon('bolt', 'ui-icon bolt'));
  return node;
}

// The tabs: [{ key (null — the conversation), title, count }]; `open` — the open key.
export function cardTabs(tabs, open, onPick) {
  const row = element('div', 'card-pages');
  row.setAttribute('role', 'tablist');
  for (const tab of tabs) {
    const on = (open ?? null) === tab.key;
    const node = button(`card-page${on ? ' on' : ''}`, '', () => onPick(tab.key));
    node.setAttribute('role', 'tab');
    node.setAttribute('aria-selected', String(on));
    node.append(element('span', 'card-page-title', tab.title));
    if (tab.count) node.append(element('span', 'card-page-count', tab.count));
    row.append(node);
  }
  return row;
}

// The foot of «Поля»: the estimate (hours and minutes, saved on leaving a field), the time in work, 🗑.
export function cardFoot(task, { save, quick, now = new Date() }) {
  const foot = element('div', 'card-foot');
  const estimate = task.estimate_min ?? 0;
  const field = (value, label, max) => {
    const input = Object.assign(document.createElement('input'), { type: 'number', min: 0, max, inputMode: 'numeric', className: 'details-input card-estimate', value: value ? String(value) : '' });
    input.placeholder = '0';
    input.setAttribute('aria-label', label);
    return input;
  };
  const hours = field(Math.floor(estimate / 60), 'Оценка: часы', 999);
  const minutes = field(estimate % 60, 'Оценка: минуты', 59);
  const store = () => {
    const next = Math.max(0, (Number(hours.value) || 0) * 60 + (Number(minutes.value) || 0));
    if (next !== estimate) save({ op: 'update', estimate_min: next || null });
  };
  hours.onchange = store;
  minutes.onchange = store;
  const label = element('label', 'card-estimate-label');
  label.append(element('span', 'card-foot-title', 'Оценка'), hours, element('span', '', 'ч'), minutes, element('span', '', 'мин'));
  foot.append(label);
  const worked = workedMinutes(task, now);
  if (worked) {
    const spent = element('span', 'card-worked');
    spent.append(icon('bolt', 'ui-icon bolt'), document.createTextNode(worked >= 60 ? `${Math.floor(worked / 60)} ч ${worked % 60} мин` : `${worked} мин`));
    spent.title = 'В работе';
    foot.append(spent);
  }
  if (isOpen(task)) {
    const trash = button('link-button card-trash', 'В корзину', () => {
      if (quick?.quick) quick.quick.act(task, { status: 'cancelled' }, `В корзине: «${task.title}»`);
      else save({ op: 'update', status: 'cancelled' });
    }, 'В корзину: отменить задачу');
    foot.append(trash);
  }
  return foot;
}
