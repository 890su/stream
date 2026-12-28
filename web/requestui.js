// Renders the project request list, detail panel, report entry and persistent active-work bar.
import { element, button } from './dom.js';
import { requestSection, requestTime, requestTiming } from './requestapi.js';

export const REQUEST_SECTIONS = ['Входящие', 'Сегодня', 'Запланировано', 'Ожидание', 'Выполнено'];
const date = (value) => value ? new Date(value).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
export function requestStatus(task) {
  if (task.status === 'review') return 'На проверке';
  if (task.remote?.status === 'cancelled' || task.status === 'cancelled') return 'Отменена';
  if (requestSection(task) === 4) return 'Выполнена';
  if (task.remote?.status === 'accepted' || task.status === 'doing') return 'В работе';
  if (task.execution?.mode === 'scheduled') return 'Назначено ' + date(task.execution.until);
  if (task.execution?.mode === 'waiting') return task.execution.reason || 'Ждём клиента';
  return task.remote?.status === 'paused' ? 'На паузе' : requestSection(task) === 0 ? 'Свободна' : 'К работе';
}
export function requestCard(task, ctx) {
  const row = element('article', 'rq-card');
  const open = button('rq-card-open', '', () => ctx.open(task.id));
  const meta = element('div', 'rq-card-meta');
  meta.append(element('span', '', task.remote?.number || 'Заявка'), element('span', '', task.remote?.field ? 'Выезд' : 'Удалённо'));
  open.append(meta, element('h3', '', task.title));
  if (task.note) open.append(element('p', 'rq-card-description', task.note));
  const foot = element('div', 'rq-card-foot');
  foot.append(element('span', 'rq-status', requestStatus(task)));
  if (task.remote?.status === 'accepted' && !task.remote.field) foot.append(element('time', 'rq-clock', requestTime(task.remote)));
  row.append(open, foot);
  const action = requestSection(task) === 0 ? 'accept' : task.remote?.status === 'paused' ? 'resume' : !task.remote && task.status === 'todo' ? 'start' : null;
  if (action) foot.append(button('rq-card-action', action === 'accept' ? 'Принять' : action === 'resume' ? 'Продолжить' : 'Начать', () => ctx.act(task.id, action)));
  return row;
}
export function requestDetail(task, state, ctx) {
  const panel = element('section', 'rq-detail');
  panel.setAttribute('aria-label', 'Заявка ' + task.title);
  const head = element('header', 'rq-detail-head');
  head.append(button('rq-icon', '←', ctx.close, 'Назад к списку'), element('span', '', task.remote?.number || 'Заявка'), button('rq-icon', '×', ctx.close, 'Закрыть заявку'));
  if (task.remote?.status === 'accepted' || task.remote?.status === 'paused' || task.status === 'doing') {
    const timer = element('time', 'rq-clock', requestTime(requestTiming(task)));
    timer.dataset.requestClock = task.id;
    head.insertBefore(timer, head.lastChild);
  }
  const body = element('div', 'rq-detail-body');
  const meta = element('div', 'rq-card-meta');
  meta.append(element('span', '', task.remote?.field ? 'С выездом' : 'Удалённо'), element('span', 'rq-status', requestStatus(task)));
  body.append(meta, element('h2', '', task.title));
  if (task.note) body.append(element('p', 'rq-description', task.note));
  const phone = task.note?.match(/\+\d[\d ()-]{7,20}\d/)?.[0];
  if (phone) body.append(Object.assign(element('a', 'rq-contact', phone), { href: 'tel:' + phone.replace(/[^+\d]/g, '') }));
  if (task.attachments?.length) {
    const files = element('div', 'rq-detail-actions');
    task.attachments.forEach((file, index) => files.append(button('rq-secondary', `Вложение ${index + 1}`, () => ctx.attachment(file))));
    body.append(files);
  }
  if (state.unavailable) body.append(element('p', 'rq-error', state.unavailable));
  const actions = element('div', 'rq-detail-actions');
  const main = ['accept', 'availability', 'decline', 'start', 'resume', 'pause', 'finish', 'schedule', 'wait'];
  for (const id of main) {
    const action = state.actions.find((item) => item.id === id);
    if (action) actions.append(button(['accept', 'start', 'resume', 'finish'].includes(id) ? 'rq-primary' : 'rq-secondary', ({ finish: 'Завершить с отчётом', wait: 'Жду клиента' })[id] || action.title, () => ctx.act(task.id, id)));
  }
  body.append(actions);
  const steps = element('section', 'rq-detail-section');
  steps.append(element('h3', '', 'Подзадачи'));
  for (const item of task.items || []) {
    const label = element('label', 'rq-step');
    const check = Object.assign(element('input'), { type: 'checkbox', checked: Boolean(item.done), disabled: !state.actions.some((action) => action.id === 'record') });
    check.onchange = () => ctx.step(task.id, { ...item, done: check.checked });
    label.append(check, element('span', item.done ? 'rq-crossed' : '', item.text));
    steps.append(label);
  }
  if (state.actions.some((action) => action.id === 'record')) {
    const form = element('form', 'rq-step-form');
    const input = Object.assign(element('input'), { placeholder: 'Что ещё сделать', maxLength: 200, required: true });
    input.setAttribute('aria-label', 'Новая подзадача');
    const done = Object.assign(element('input'), { type: 'checkbox' });
    const doneLabel = element('label', 'rq-step-done');
    doneLabel.append(done, 'Уже сделано');
    form.append(input, Object.assign(element('button', 'rq-secondary', 'Добавить'), { type: 'submit' }), doneLabel);
    form.onsubmit = async (event) => { event.preventDefault(); try { await ctx.record(task.id, input.value, done.checked ? 'done_step' : 'step'); } catch { /* The draft stays and the workspace reports the error. */ } };
    steps.append(form);
  }
  if ((task.items || []).length || state.actions.some((action) => action.id === 'record')) body.append(steps);
  const report = element('section', 'rq-detail-section');
  report.append(element('h3', '', 'Работа и отчёт'));
  if (state.actions.some((action) => action.id === 'record')) {
    const form = element('form', 'rq-record-form');
    const input = Object.assign(element('textarea'), { placeholder: 'Что сделали? Можно сразу указать время и суммы.', rows: 3, maxLength: 1000, value: ctx.draft(task.id) });
    input.setAttribute('aria-label', 'Запись в отчёт');
    input.oninput = () => ctx.saveDraft(task.id, input.value);
    const send = Object.assign(element('button', 'rq-primary', 'Записать работу'), { type: 'submit' });
    form.append(input, send);
    let busy = false;
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (!input.value.trim() || busy) return;
      busy = true; send.disabled = true;
      try { await ctx.record(task.id, input.value, 'work'); }
      catch { /* The draft stays and the workspace reports the error. */ }
      finally { busy = false; send.disabled = false; }
    };
    input.onkeydown = (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); } };
    report.append(form);
  }
  if (task.report?.note) report.append(element('p', 'rq-report-result', task.report.note));
  for (const work of [...(task.works || [])].reverse()) {
    const line = element('div', 'rq-work');
    line.append(element('time', '', date(work.at)), element('p', '', work.text));
    if (work.qty !== undefined) line.append(element('small', '', `${work.qty} ${work.unit === 'min' ? 'мин' : work.unit || ''}`));
    report.append(line);
  }
  body.append(report);
  const extra = state.actions.filter((action) => !main.includes(action.id) && action.id !== 'record');
  if (extra.length) {
    const more = element('details', 'rq-more');
    more.append(element('summary', '', 'Другие действия'));
    for (const action of extra) more.append(button(action.id === 'cancel' ? 'rq-danger' : 'rq-secondary', action.title, () => ctx.act(task.id, action.id)));
    body.append(more);
  }
  panel.append(head);
  const otherActive = (ctx.activeTasks?.() || []).filter((item) => item.id !== task.id);
  const active = requestActive(otherActive, ctx.chosen?.(), ctx);
  if (active) panel.append(active);
  panel.append(body);
  return panel;
}
export function requestActive(tasks, selected, ctx) {
  const active = tasks.filter((task) => (task.remote?.status === 'accepted' || task.remote?.status === 'paused' && !task.execution || !task.remote && task.status === 'doing'));
  if (!active.length) return null;
  const current = active.find((task) => task.id === selected) || active.at(-1);
  const bar = element('section', 'rq-active');
  bar.setAttribute('aria-label', 'Текущая работа');
  const text = button('rq-active-title', '', () => ctx.open(current.id));
  text.append(element('small', '', requestStatus(current)), element('strong', '', current.title));
  bar.append(text);
  const clock = element('time', 'rq-clock', requestTime(requestTiming(current)));
  clock.dataset.requestClock = current.id;
  bar.append(clock);
  if (active.length > 1) {
    const choice = element('select');
    choice.setAttribute('aria-label', 'Другая активная заявка');
    for (const task of active) choice.append(Object.assign(element('option', '', task.remote?.number || task.title), { value: task.id }));
    choice.value = current.id;
    choice.onchange = () => ctx.choose(choice.value);
    bar.append(choice);
  }
  bar.append(button('rq-secondary', current.remote?.status === 'paused' ? 'Продолжить' : 'Пауза', () => ctx.act(current.id, current.remote?.status === 'paused' ? 'resume' : 'pause')),
    button('rq-primary', 'Завершить', () => ctx.act(current.id, 'finish')));
  return bar;
}
