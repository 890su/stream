// One action bar for a task (task card design §3) — at the bottom of the task card and in the sheet a long press opens
// (tasksheet.js): ✓ Готово · ▶ В работу · 🕒 Когда · 👤 Поручить · 💬 Ответить · ⋯ Ещё. A second level (dates, people,
// «Ещё») shows above the icons in the same bar. Every change goes through taskquick.js with «Вернуть» in the toast.
// The sets of actions are pure and tested in node.
import { giving } from './given.js';
import { changeFor, dueChips, delegateOptions } from './taskactions.js';
import { holding } from './holdrender.js';
import { personParty } from './parties.js';
import { whenWindow } from './whenpicker.js';
import { setIcon } from './icons.js';
import { taskMoves, moveActions } from './taskmoves.js';
import { taskReports } from './reportsheet.js';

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

const CLOSED = new Set(['done', 'cancelled']);

// The bar's icons for a task: `mine` — I do it (▶ / ⏸), `hasChat` — it has a conversation to answer in.
// `compact` — the card's page (owner, 2026-12-19): ☐ and ⚡ stand in its head, «Переписка» is a tab — the bar keeps the rest.
const IN_HEAD = new Set(['done', 'verify', 'reopen', 'start', 'pause', 'reply']);
export function barActions(task, options = {}) {
  const all = allActions(task, options);
  return options.compact ? all.filter((action) => !IN_HEAD.has(action.id)) : all;
}
function allActions(task, { mine = false, hasChat = false } = {}) {
  const reply = hasChat ? [{ id: 'reply', icon: 'chat', label: 'Ответить' }] : [];
  const more = { id: 'more', icon: 'more', label: 'Ещё' };
  if (CLOSED.has(task.status)) return [{ id: 'reopen', icon: 'undo', label: 'Вернуть' }, ...reply, ...(binAction(task).length ? [more] : [])];
  const finish = task.status === 'review' && task.roles?.controller === 'me' ? { id: 'verify', icon: 'check', label: 'Проверил' } : { id: 'done', icon: 'check', label: 'Готово' };
  const work = !mine ? [] : task.status === 'doing' ? [{ id: 'pause', icon: 'pause', label: 'Пауза' }] : [{ id: 'start', icon: 'bolt', label: 'В работу' }];
  return [finish, ...work, { id: 'when', icon: 'clock', label: 'Когда' }, ...(task.given ? [] : [{ id: 'delegate', icon: 'person', label: 'Поручить' }]), ...reply, more];
}

// «Ещё»: what is used less often.
export function moreActions(task) {
  if (CLOSED.has(task.status)) return [];
  return [...(task.status === 'inbox' ? [{ id: 'accept', label: 'Принять' }] : []), { id: 'wait', label: 'Жду…' }, { id: 'defer', label: 'Отложить…' }, { id: 'cancel', label: 'Отменить' }];
}

// «Удалить» — the last of «Ещё» (owner, 2026-12-24): to the bin, from where it comes back; not a task somebody else gave me.
export const binAction = (task) => (task.trashed || task.given ? [] : [{ id: 'trash', label: 'Удалить', danger: true }]);

const morning = (day) => new Date(`${day}T09:00:00`).toISOString();

// «Когда?» as icons (the words go to the screen reader and the hint): today, tomorrow, this week.
const WHEN_ICONS = ['sun', 'sunrise', 'week'];
export function whenChoices(now = new Date()) {
  return dueChips(now).map((chip, index) => ({ ...chip, icon: WHEN_ICONS[index] }));
}

// A compact row of «Когда?» icons and a calendar for any date; `onPick(due, label)`.
export function whenRowIcons(onPick, { onClose = null } = {}) {
  const row = element('div', 'when-icons');
  for (const choice of whenChoices()) {
    const node = setIcon(button('when-icon', '', () => onPick(choice.due, choice.label), choice.label), choice.icon);
    node.title = choice.label;
    row.append(node);
  }
  // Any date: the calendar icon opens the date picker of a hidden field.
  const input = Object.assign(document.createElement('input'), { type: 'date', className: 'when-date' });
  input.setAttribute('aria-label', 'Выбрать дату');
  input.onchange = () => input.value && onPick(input.value, input.value.split('-').reverse().join('.'));
  const calendar = setIcon(button('when-icon', '', () => { try { input.showPicker(); } catch { input.focus(); input.click(); } }, 'Выбрать дату'), 'date');
  calendar.title = 'дата';
  row.append(calendar, input);
  if (onClose) row.append(button('when-icon muted', '✕', onClose, 'Закрыть'));
  return row;
}

// «Другой…»: a name or a phone number typed in.
export function personForm(onPick) {
  const form = element('form', 'details-rename');
  const input = Object.assign(document.createElement('input'), { maxLength: 115, enterKeyHint: 'done', placeholder: 'Имя или телефон' });
  input.setAttribute('aria-label', 'Кто: имя или телефон');
  form.append(input, button('link-button', 'Готово', () => form.requestSubmit()));
  form.onsubmit = (event) => {
    event.preventDefault();
    const party = personParty(input.value);
    if (party) onPick(party);
  };
  return form;
}

// ctx: { mine, hasChat, views (the task's messages), current (the task in work), quick (taskquick.js), onReply(),
//   onDone() — after an action (the sheet closes) }
export function actionBar(task, ctx) {
  const bar = element('div', 'task-bar');
  const level = element('div', 'task-bar-level');
  const icons = element('div', 'task-bar-icons');
  bar.append(level, icons);
  const finish = () => { holding(level, false); level.replaceChildren(); ctx.onDone?.(); };
  const run = (action, arg, message) => { const change = changeFor(action, task, arg); if (change) ctx.quick.act(task, change, message); finish(); };
  // A second level above the icons; the same icon again closes it.
  let open = null;
  const show = (id, nodes) => {
    if (open === id) { open = null; holding(level, false); level.replaceChildren(); return; }
    open = id;
    holding(level);
    level.replaceChildren(...nodes);
    level.querySelector('button, input')?.focus({ preventScroll: true });
  };
  const people = (action, message, withAi) => [
    ...delegateOptions(ctx.views ?? []).map(({ party, name }) => button('chip suggest', name, () => run(action, party, message))),
    ...(withAi ? [button('chip suggest', 'ИИ', () => run(action, 'ai', message))] : []),
    button('chip suggest', 'Другой…', () => show(`${action}-other`, [personForm((party) => run(action, party, message))])),
  ];
  const dates = (onPick) => [whenRowIcons(onPick)];
  const handlers = {
    done: () => { if (ctx.quick.done(task) !== false) taskReports.offer?.(task); finish(); }, // a task closed in its card offers the report
    verify: () => { if (ctx.quick.done(task) !== false) taskReports.offer?.(task); finish(); },
    reopen: () => run('reopen', undefined, `Снова в работе: «${task.title}»`),
    start: () => { ctx.quick.start(task, ctx.current); finish(); },
    pause: () => { ctx.quick.pause(task); finish(); },
    when: () => show('when', [whenWindow(task, {
      onBox: (change, label) => { if (Object.keys(change).length) ctx.quick.act(task, change, `${label}: «${task.title}»`); finish(); },
      onDue: (due, label) => { ctx.quick.act(task, { due }, `Срок «${label}»: «${task.title}»`); finish(); },
      onClose: () => show('when', []),
    })]),
    // First the people of the tasks app: they get the task itself (givesheet.js); the rest is a mark for myself.
    delegate: () => show('delegate', [...(giving.open ? giving.people().map((person) => button('chip on', person.name, () => { finish(); giving.open(task, person.id); })) : []), ...people('delegate', `Поручено: «${task.title}»`, true)]),
    reply: () => { finish(); ctx.onReply?.(); },
    more: () => show('more', [...moreActions(task), ...moveActions(task), ...binAction(task)].map((item) => button(`chip suggest${item.danger ? ' danger' : ''}`, item.label, () => {
      if (item.id === 'move') { finish(); taskMoves.move([task]); }
      else if (item.id === 'project') { finish(); taskMoves.project(task); }
      else if (item.id === 'select') { finish(); taskMoves.select(task); }
      else if (item.id === 'wait') show('wait', people('wait', `Ждём: «${task.title}»`, false));
      else if (item.id === 'cancel' && taskReports.cancel) { finish(); taskReports.cancel(task); } // «Причина?» first
      else if (item.id === 'defer') show('defer', dates((day, label) => run('defer', morning(day), `Отложено до «${label}»: «${task.title}»`)));
      else if (item.id === 'trash') run('trash', undefined, `Удалено в корзину: «${task.title}»`);
      else run(item.id, undefined, `${item.label}: «${task.title}»`);
    }))),
  };
  for (const action of barActions(task, ctx)) {
    const node = button(`task-bar-button act-${action.id}`, '', handlers[action.id], action.label);
    node.title = action.label; // icons only (owner, 2026-12-19): the name on a hover and for a screen reader
    node.append(setIcon(element('span', 'task-bar-icon'), action.icon));
    icons.append(node);
  }
  return bar;
}
