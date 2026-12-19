// Parts of the task card on a phone (owner, 2026-11-30: «ничего не влезает»): the line «когда · срок · проект» that
// lives in the screen's header instead of the bare word «Задача», the tabs «Переписка · Подзадачи · Описание · Поля»
// (one body at a time — the rest of the screen is the open tab's), the foot of «Поля» (estimate, time in work, 🗑)
// and the drawn ⚡ icon shared with task rows. metaParts is pure (tested in node).
import { boxOf, boxTitle, startDay, localDay, addDays } from './boxes.js';
import { isOpen, dueDay } from './taskfold.js';
import { workedMinutes } from './focus.js';
import { trashChange, restoreChange } from './taskactions.js';
import { icon } from './icons.js';
import { pomodoros, POMODORO_MIN } from './tasklist.js';

// The drawn icons are the app's one set (icons.js).
export { icon };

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
export function metaParts(task, { now = new Date(), projectTitle = null, contextTitle = null } = {}) {
  if (!isOpen(task)) {
    const at = task.doneAt ? new Date(task.doneAt) : null;
    return [{ key: 'start', icon: 'clock', text: `${task.status === 'done' ? 'Готово' : 'Отменено'}${at ? ` ${dayWord(localDay(at), now)} ${pad(at.getHours())}:${pad(at.getMinutes())}` : ''}`, late: false }];
  }
  const parts = [];
  const day = startDay(task);
  const box = boxOf(task, now);
  if (day) {
    const time = task.start?.time ?? (task.plan?.start && !task.start ? `${pad(new Date(task.plan.start).getHours())}:${pad(new Date(task.plan.start).getMinutes())}` : null);
    parts.push({ key: 'start', icon: 'clock', text: `${dayWord(day, now)}${time ? ` ${time}` : ''}`, late: day < localDay(now) });
  } else if (box) {
    parts.push({ key: 'start', icon: { someday: 'cloud', waiting: 'hourglass', inbox: 'inbox' }[box] ?? 'clock', text: boxTitle(box), late: false });
  }
  if (task.due) {
    const due = dueDay(task);
    parts.push({ key: 'due', icon: 'flag', text: `до ${dayWord(due, now)}`, late: due < localDay(now) });
  }
  if (projectTitle) parts.push({ key: 'project', icon: 'folder', text: projectTitle, late: false });
  else if (!task.project && task.project_options?.length) parts.push({ key: 'project', icon: 'folder', text: 'Проект?', late: false });
  if (contextTitle) parts.push({ key: 'context', icon: 'pin', text: `@${contextTitle}`, late: false });
  if (task.tags?.length) parts.push({ key: 'tags', icon: 'tag', text: task.tags.map((tag) => `&${tag}`).join(' '), late: false });
  if (task.repeat) parts.push({ key: 'repeat', icon: 'repeat', text: '', late: false });
  if (task.reminders?.length) parts.push({ key: 'reminders', icon: 'bell', text: '', late: false });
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
    item.append(icon(part.icon, 'ui-icon'), ...(part.text ? [element('span', 'card-meta-text', part.text)] : []));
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
  node.append(icon('bolt', 'bolt'));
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
    // An icon tab (owner, 2026-12-19: «только иконки»): the name is its tooltip and accessible name, the count a badge.
    if (tab.icon) {
      node.classList.add('icon-tab');
      node.title = tab.title;
      node.setAttribute('aria-label', tab.count ? `${tab.title}: ${tab.count}` : tab.title);
      node.append(icon(tab.icon, 'ui-icon'));
      if (tab.count) node.append(element('span', 'card-page-badge', tab.count));
    } else {
      node.append(element('span', 'card-page-title', tab.title));
      if (tab.count) node.append(element('span', 'card-page-count', tab.count));
    }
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
  // The same estimate in Doit's «помидорах» of 25 minutes (owner, 2026-12-02): − and + step it, the badge is the row's.
  const pomo = element('span', 'card-pomo');
  const step = (delta) => { const next = Math.max(0, (estimate > 0 ? pomodoros(estimate) : 0) * POMODORO_MIN + delta); save({ op: 'update', estimate_min: next || null }); };
  const badge = element('span', 'task-est', String(pomodoros(estimate)));
  badge.title = estimate ? `Оценка: ${estimate} мин` : 'Нет оценки';
  pomo.append(button('card-pomo-step', '−', () => step(-POMODORO_MIN), 'Меньше на помидор (25 мин)'), badge, button('card-pomo-step', '+', () => step(POMODORO_MIN), 'Больше на помидор (25 мин)'));
  foot.append(pomo);
  const worked = workedMinutes(task, now);
  if (worked) {
    const spent = element('span', 'card-worked');
    spent.append(icon('bolt', 'bolt'), document.createTextNode(worked >= 60 ? `${Math.floor(worked / 60)} ч ${worked % 60} мин` : `${worked} мин`));
    spent.title = 'В работе';
    foot.append(spent);
  }
  if (isOpen(task)) {
    const trash = button('icon-button card-trash', '', () => {
      const change = trashChange();
      if (quick?.quick) quick.quick.act(task, change, `В корзине: «${task.title}»`);
      else save({ op: 'update', ...change });
    }, 'В корзину');
    trash.append(icon('trash', 'ui-icon'));
    foot.append(trash);
  } else if (task.status === 'cancelled' && task.trashed) {
    // A task in the bin comes back as it was — to do (CONCEPT.md §2.12, stage 4).
    foot.append(button('page-button card-restore', 'Восстановить из корзины', () => {
      const change = restoreChange();
      if (quick?.quick) quick.quick.act(task, change, `Восстановлено: «${task.title}»`);
      else save({ op: 'update', ...change });
    }));
  }
  return foot;
}
