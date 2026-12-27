// Renders server-authorized order commands and submits versioned requests from the task card.
import { element, button } from './dom.js';
import { getSetting } from './db.js';
import { refreshShared } from './sharedstore.js';
import { field, openLayer } from './worksheet.js';

const labels = { result: 'Что сделано', reason: 'Причина', billable_min: 'К оплате, минут', code: 'Когда сможете' };
const timeLabels = { '5m': 'Через 5 минут', '10m': 'Через 10 минут', '15m': 'Через 15 минут', '30m': 'Через 30 минут', '1h': 'Через час', '3h': 'Через 3 часа', lunch: 'После обеда', eve: 'Вечером', tmr: 'Завтра' };
const confirmActions = new Set(['release', 'nonurgent', 'need_field', 'warranty', 'decline']);
const sending = new Set();
const retries = new Map();

async function call(id, command) {
  const response = await fetch(`/api/tasks/${encodeURIComponent(id)}/actions`, {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${await getSetting('ownerToken')}`, ...(command ? { 'Content-Type': 'application/json' } : {}) },
    ...(command ? { method: 'POST', body: JSON.stringify(command) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Object.assign(new Error(result?.error || 'Сервер не подтвердил действие'), { status: response.status });
  return result;
}

export function commandParams(properties, values) {
  return Object.fromEntries(Object.entries(properties).flatMap(([key, spec]) => {
    const raw = String(values[key] ?? '').trim();
    if (!raw) return [];
    return [[key, spec.type === 'integer' ? Number(raw) : raw]];
  }));
}

function control(key, spec, required) {
  const input = element(spec.enum ? 'select' : spec.type === 'integer' ? 'input' : 'textarea', 'details-input');
  if (spec.enum) for (const value of spec.enum) input.append(Object.assign(element('option', '', timeLabels[value] ?? value), { value }));
  if (spec.type === 'integer') Object.assign(input, { type: 'number', step: '1', min: spec.minimum ?? '', max: spec.maximum ?? '' });
  if (spec.maxLength) input.maxLength = spec.maxLength;
  input.required = required;
  return input;
}

function form(action, task, run) {
  const entries = Object.entries(action.params.properties ?? {});
  if (!entries.length && !confirmActions.has(action.id)) { void run({}); return; }
  const { sheet, close } = openLayer('works-sheet', action.title);
  sheet.append(element('h2', '', action.title));
  const controls = entries.map(([key, spec]) => {
    const input = control(key, spec, action.params.required.includes(key));
    sheet.append(field(labels[key] ?? key, input));
    return [key, input];
  });
  if (action.id === 'finish' && task.remote.field && !task.remote.warranty) {
    sheet.append(element('p', 'details-meta', 'Укажите оплачиваемое время или напишите длительность в отчёте.'));
  }
  const submit = Object.assign(element('button', 'primary', action.title), { type: 'submit' });
  const message = element('p', 'details-meta');
  message.setAttribute('role', 'status');
  const buttons = element('div', 'done-card-actions');
  buttons.append(submit, button('link-button', 'Закрыть', close));
  sheet.append(message, buttons);
  sheet.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    const params = commandParams(action.params.properties, Object.fromEntries(controls.map(([key, input]) => [key, input.value])));
    const missing = action.params.required.find((key) => params[key] === undefined);
    const error = missing ? `Заполните поле «${labels[missing] ?? missing}»` : await run(params);
    if (!error) close();
    else { message.textContent = error; submit.disabled = false; }
  };
}

export function orderActionBlock(task, notify, updated) {
  const root = element('div', 'order-line');
  const status = element('p', 'details-meta', 'Проверяем доступные действия…');
  status.setAttribute('role', 'status');
  const row = element('div', 'chips');
  root.append(status, row);
  async function load() {
    row.replaceChildren();
    try {
      const current = await call(task.id);
      status.textContent = current.unavailable ?? '';
      for (const action of current.actions) {
        row.append(button('chip suggest', action.title, () => form(action, task, (params) => run(current, action, params))));
      }
    } catch (error) {
      status.textContent = error.message;
      row.append(button('chip suggest', 'Обновить действия', load));
    }
  }
  async function run(current, action, params) {
    if (sending.has(task.id)) return 'Действие уже отправляется';
    sending.add(task.id);
    row.querySelectorAll('button').forEach((item) => { item.disabled = true; });
    const signature = JSON.stringify([current.version, action.id, params]);
    const old = retries.get(task.id);
    const body = old?.signature === signature ? old.body : { id: crypto.randomUUID(), action: action.id, expected_version: current.version, params };
    retries.set(task.id, { signature, body });
    try {
      await call(task.id, body);
      retries.delete(task.id);
      notify?.('Действие выполнено');
      void refreshShared().then((changed) => { if (changed) window.dispatchEvent(new Event('queue-change')); }).catch(() => {});
      await load();
      updated?.();
      return null;
    } catch (error) {
      if (error.status >= 400 && error.status < 500) {
        retries.delete(task.id);
        if ([403, 404, 409].includes(error.status)) await load();
      }
      notify?.(error.message);
      if (error.status === 404) updated?.();
      return error.message;
    } finally {
      sending.delete(task.id);
      row.querySelectorAll('button').forEach((item) => { item.disabled = false; });
    }
  }
  void load();
  return root;
}

export function openOrderQueue(project) {
  const { sheet, close, isOpen } = openLayer('works-sheet', 'Входящие заявки', 'div');
  const content = element('div', 'done-card-form');
  const status = element('p', 'details-meta');
  status.setAttribute('role', 'status');
  const refresh = button('link-button', 'Обновить', load);
  sheet.append(element('h2', '', 'Входящие заявки'), refresh, button('link-button', 'Закрыть', close), status, content);
  async function load() {
    refresh.disabled = true;
    status.textContent = 'Загружаем заявки…';
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project)}/order-queue`, {
        cache: 'no-store', headers: { Authorization: `Bearer ${await getSetting('ownerToken')}` },
      });
      if (!response.ok) throw new Error('Не удалось загрузить входящие заявки');
      const { orders } = await response.json();
      if (!isOpen()) return;
      content.replaceChildren();
      status.textContent = orders.length ? '' : 'Свободных заявок сейчас нет';
      for (const [field, title] of [[false, 'Удалёнка'], [true, 'Выезд']]) {
        const group = orders.filter((task) => task.remote.field === field);
        if (!group.length) continue;
        content.append(element('h3', 'picker-section', title));
        for (const task of group) {
          const item = element('details', 'project-member');
          item.append(element('summary', '', `${task.remote.number} · ${task.title}`));
          item.addEventListener('toggle', () => {
            if (item.open && item.childElementCount === 1) item.append(orderActionBlock(task, (message) => { status.textContent = message; }, load));
          });
          content.append(item);
        }
      }
    } catch (error) {
      content.replaceChildren();
      status.textContent = error.message;
    } finally { refresh.disabled = false; }
  }
  void load();
}
