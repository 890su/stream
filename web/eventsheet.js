// One Google Calendar event from the plan (owner, 2026-12-06: «править любые события Google»): change its title and
// time, delete it, open it in Google; or a new event on a day in a calendar I may write to. The form's values become
// the body of /api/calendar/events (src/server/google.ts). `eventBody` is pure (tested in node).

const pad = (n) => String(n).padStart(2, '0');
const localDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const localTime = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
const nextDay = (day) => { const date = new Date(`${day}T12:00`); date.setDate(date.getDate() + 1); return localDate(date); };

// The form's starting values of an event (or of a new one on `day`, at `at` — { from, to } — else 10:00–11:00).
export function formOf(event, day, at = null) {
  if (!event) return { title: '', date: day, from: at?.from ?? '10:00', to: at?.to ?? '11:00', allDay: false };
  if (event.allDay) return { title: event.title, date: event.start, from: '10:00', to: '11:00', allDay: true, length: Math.max(1, Math.round((Date.parse(`${event.end}T12:00`) - Date.parse(`${event.start}T12:00`)) / 86_400_000)) };
  const start = new Date(event.start);
  const end = new Date(event.end);
  return { title: event.title, date: localDate(start), from: localTime(start), to: localTime(end), allDay: false };
}

// The request body: an all-day event keeps its length in days, a timed one ends on the same day (past midnight — the next).
export function eventBody({ title, date, from, to, allDay, length = 1 }) {
  if (allDay) {
    let end = date;
    for (let index = 0; index < length; index += 1) end = nextDay(end);
    return { title: title.trim(), allDay: true, start: date, end };
  }
  const start = new Date(`${date}T${from}`);
  let end = new Date(`${date}T${to}`);
  if (end <= start) end = new Date(end.getTime() + 86_400_000);
  return { title: title.trim(), allDay: false, start: start.toISOString(), end: end.toISOString() };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function field(label, input) { const box = element('label', 'event-field'); box.append(element('span', 'details-meta', label), input); return box; }

// ctx: { event (null — a new one), day, calendars — [{ id, title }] I may write to, calendarTitle, onSave(body,
// calendar) → Promise<boolean>, onDelete() → Promise<boolean> }.
export function eventSheet({ event = null, day, at = null, calendars, calendarTitle = '', onSave, onDelete }) {
  const values = formOf(event, day, at);
  const dialog = element('dialog', 'sheet event-sheet');
  dialog.setAttribute('aria-label', event ? 'Событие календаря' : 'Новое событие');
  const head = element('div', 'sheet-head');
  const close = element('button', 'icon-button sheet-close', '✕'); close.type = 'button'; close.setAttribute('aria-label', 'Закрыть'); close.onclick = () => dialog.close();
  head.append(element('h2', 'sheet-title', event ? 'Событие' : 'Новое событие'), close);
  const body = element('form', 'sheet-body event-form');
  const title = Object.assign(document.createElement('input'), { value: values.title, maxLength: 200, required: true, placeholder: 'Название' });
  const date = Object.assign(document.createElement('input'), { type: 'date', value: values.date, required: true });
  const from = Object.assign(document.createElement('input'), { type: 'time', value: values.from });
  const to = Object.assign(document.createElement('input'), { type: 'time', value: values.to });
  const allDay = Object.assign(document.createElement('input'), { type: 'checkbox', checked: values.allDay });
  const times = element('div', 'event-times');
  times.append(field('С', from), field('До', to));
  const paint = () => { times.hidden = allDay.checked; };
  allDay.onchange = paint;
  paint();
  const whole = element('label', 'switch-row');
  whole.append(allDay, element('span', '', 'Весь день'));
  body.append(field('Название', title), field('День', date), whole, times);
  let calendar = null;
  if (event) body.append(element('p', 'details-meta', `Календарь: ${calendarTitle}${event.recurring ? ' · повторяется — меняется только этот раз' : ''}`));
  else {
    calendar = document.createElement('select');
    for (const item of calendars) calendar.append(Object.assign(document.createElement('option'), { value: item.id, textContent: item.title }));
    body.append(field('Календарь', calendar));
  }
  const save = element('button', 'primary', event ? 'Сохранить' : 'Добавить'); save.type = 'submit';
  const actions = element('div', 'event-actions');
  actions.append(save);
  if (event) {
    const remove = element('button', 'link-button danger', 'Удалить'); remove.type = 'button';
    remove.onclick = async () => { remove.disabled = true; if (await onDelete()) dialog.close(); else remove.disabled = false; };
    actions.append(remove);
    if (event.link) actions.append(Object.assign(element('a', 'link-button', 'Открыть в Google'), { href: event.link, target: '_blank', rel: 'noopener' }));
  }
  body.append(actions);
  body.onsubmit = async (submit) => {
    submit.preventDefault();
    if (!title.value.trim() || !date.value) return;
    save.disabled = true;
    const ok = await onSave(eventBody({ title: title.value, date: date.value, from: from.value || '10:00', to: to.value || '11:00', allDay: allDay.checked, length: values.length ?? 1 }), calendar?.value ?? event?.calendar);
    if (ok) dialog.close(); else save.disabled = false;
  };
  dialog.append(head, body);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  title.focus();
  return dialog;
}
