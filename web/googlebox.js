// Google Calendar on the System screen (docs/plans/2026-11-20-google-calendar-design.md, stage 1): «Подключить Google»,
// the linked accounts with their state and «Отключить», a switch per calendar — shown in «План» or not. Without the
// owner's Google client on the server it says how to set it up (deploy/GOOGLE.md). calendarToggles and googleNotice
// are pure (tested in node).

import { keyRows } from './keysbox.js';

const STATE = { ok: 'работает', login_required: 'нужен вход', error: 'ошибка' };
const GUIDE = 'https://github.com/890su/stream/blob/main/deploy/GOOGLE.md';

// By account; the account's own calendar first, then by title.
export function calendarToggles(calendars) {
  return [...calendars].sort((a, b) => a.account.localeCompare(b.account) || Number(b.id === b.account) - Number(a.id === a.account) || a.title.localeCompare(b.title, 'ru'))
    .map((item) => ({ id: item.id, title: item.title, account: item.account, on: !item.hidden }));
}

// The toast after Google's redirect back (`?google=ok|error`), or null.
export function googleNotice(search) {
  const query = new URLSearchParams(search);
  const contacts = query.get('google_contacts');
  if (contacts === 'ok') return 'Google Контакты подключены, читаю аккаунт. Результат — на «Системе».';
  if (contacts === 'scope') return 'Разрешите запрошенный доступ к контактам при повторном входе.';
  if (contacts === 'error') return 'Не удалось подключить Google Контакты. Попробуйте ещё раз на «Системе».';
  const result = query.get('google');
  if (result === 'ok') return 'Google подключён: календари появятся в «Плане» через минуту';
  if (result === 'error') return 'Не удалось подключить Google — попробуйте ещё раз на экране «Система»';
  if (result === 'expired') return 'Ссылка входа устарела — нажмите «Подключить Google» ещё раз';
  if (result === 'scope') return 'Google подключён без календаря — подключите снова и разрешите доступ к календарю';
  return null;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(className, text, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  return node;
}

async function contactsBox({ call, notify, rerender }) {
  const nodes = [element('p', 'picker-section', 'Google Контакты')];
  let data;
  try { data = await call('/api/google/contacts'); } catch (error) { return [...nodes, element('p', 'system-empty', error.message)]; }
  const mutate = async (path, init, notice) => {
    try {
      await call(path, init);
      if (notice) notify(notice);
      rerender();
    } catch (error) { notify(error.message); rerender(); }
  };
  if (data.accounts.some((a) => a.writable) && !data.accounts.some((a) => a.primary)) {
    nodes.push(element('p', 'system-detail', 'Выберите аккаунт для новых контактов. До выбора они сохраняются в Stream.'));
  }
  for (const account of data.accounts) {
    const path = `/api/google/contacts/accounts/${encodeURIComponent(account.email)}`;
    const row = element('div', 'system-row connection');
    const refresh = button('link-button', 'Обновить', async () => { refresh.disabled = true; await mutate(path, { method: 'POST' }); });
    refresh.disabled = account.pending;
    row.append(element('span', '', account.email), refresh,
      button('link-button', 'Отключить', () => {
        if (confirm(`Отключить Google Контакты для ${account.email}?`)) return mutate(path, { method: 'DELETE' }, 'Google Контакты отключены');
      }));
    nodes.push(row);
    const state = account.error || (account.pending ? 'Читаю контакты…' : account.syncedAt
      ? `Последнее чтение: ${new Date(account.syncedAt).toLocaleString('ru')}` : 'Ожидает первого чтения');
    nodes.push(element('p', 'system-detail', state + (account.writable ? ' · Синхронизация в обе стороны' : ' · Только чтение')));
    if (account.primary) nodes.push(element('strong', 'system-detail', 'Для новых контактов'));
    else if (account.writable) nodes.push(button('link-button system-google-connect', 'Сохранять новые контакты сюда',
      () => mutate(path + '/primary', { method: 'POST' }, 'Новые контакты будут сохраняться в ' + account.email)));
    if (account.queued) nodes.push(element('p', 'system-detail', 'Ожидают записи · ' + account.queued + (account.issue ? ' · ' + account.issue : '')));
  }
  nodes.push(button('link-button system-google-connect', 'Разрешить запись в Google Контакты', async () => {
    try { const { url } = await call('/api/google/contacts/connect?access=write'); location.href = url; } catch (error) { notify(error.message); }
  }));
  nodes.push(button('link-button system-google-connect', data.accounts.length ? '+ Подключить ещё аккаунт Google Контактов' : 'Подключить Google Контакты', async () => {
    try { const { url } = await call('/api/google/contacts/connect'); location.href = url; } catch (error) { notify(error.message); }
  }));
  return nodes;
}

// The block's nodes. `call(path, init)` — the System screen's authorized fetch; `notify`, `rerender()`.
export async function googleBox({ call, notify, rerender }) {
  let data;
  try { data = await call('/api/calendar'); } catch (error) { return [element('p', 'system-empty', error.message)]; }
  // The Google client's keys: entered here (or in .env); without them — how to get them.
  const keys = await keyRows(['google'], { call, notify, rerender });
  if (!data.configured) {
    const guide = Object.assign(document.createElement('a'), { className: 'link-button', href: GUIDE, target: '_blank', rel: 'noopener', textContent: 'Как получить ключи' });
    return [element('p', 'system-empty', 'Не настроен: нужен свой проект Google Cloud — его Client ID и Client secret введите ниже.'), guide, ...keys];
  }
  const nodes = [];
  for (const account of data.accounts) {
    const row = element('div', 'system-row');
    row.append(element('span', '', account.email), element('span', `state ${account.state === 'ok' ? '' : 'failed'}`, STATE[account.state] ?? account.state),
      button('link-button', 'Отключить', async () => {
        if (!confirm(`Отключить ${account.email} от Stream? Доступ можно отозвать и в настройках аккаунта Google.`)) return;
        try { await call(`/api/google/accounts/${encodeURIComponent(account.email)}`, { method: 'DELETE' }); notify('Аккаунт отключён'); rerender(); } catch (error) { notify(error.message); }
      }));
    nodes.push(row);
  }
  nodes.push(button('link-button system-google-connect', data.accounts.length ? '+ Подключить ещё аккаунт Google' : 'Подключить Google', async () => {
    try { const { url } = await call('/api/google/connect'); location.href = url; } catch (error) { notify(error.message); }
  }));
  const toggles = calendarToggles(data.calendars);
  if (toggles.length) {
    nodes.push(element('p', 'picker-section', 'Показывать в «Плане»'));
    for (const item of toggles) {
      const label = element('label', 'system-row system-calendar');
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: item.on });
      box.onchange = async () => {
        try { await call('/api/google/calendars', { method: 'POST', body: JSON.stringify({ id: item.id, hidden: !box.checked }) }); } catch (error) { box.checked = !box.checked; notify(error.message); }
      };
      label.append(box, element('span', '', item.title), element('span', 'state', item.account === item.id ? 'основной' : item.account));
      nodes.push(label);
    }
  }
  const more = document.createElement('details');
  more.className = 'system-keys';
  more.append(Object.assign(document.createElement('summary'), { className: 'picker-section', textContent: 'Ключи Google' }), ...keys);
  nodes.push(more);
  nodes.push(...await contactsBox({ call, notify, rerender }));
  return nodes;
}
