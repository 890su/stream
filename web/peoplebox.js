// The owner's side of the tasks app (CONCEPT.md §2.16): «Пригласить в приложение» on a contact and «Люди в приложении» on «Система» — a
// one-time link to send, devices, closing the access. The owner sees who uses the app, not what they write there.
import { popup } from './plusmenu.js';
import { PERSON_FEATURES, FEATURE_TITLES } from './features.js';
import { accountKeys, accountTitle } from './tgbubble.js';
import { numberAccounts } from './contactacts.js';
import { mailboxes } from './mailbox.js';
import { element, button } from './dom.js';

// Through which channels people answer a task's client (design 2026-12-25-tasks-app-manager, stage 2): the owner's settings, set at start (app.js).
let replyRules = {};
export const setReplyRules = (rules) => { replyRules = rules ?? {}; };
function replyChannels() {
  const telegram = accountKeys().map((account) => ({ key: `telegram_${account}`, title: `${accountTitle(account)} — бот и личный аккаунт` }));
  const phone = numberAccounts('+1').map((key) => ({ key, title: key === 'sms' ? 'SMS с телефона' : accountTitle(key) }));
  const mail = mailboxes().map((box) => ({ key: box.key, title: `Почта · ${box.address}` }));
  return [...telegram, ...phone, ...mail];
}
function replyBlock(call, notify) {
  const box = element('div', 'people-reply');
  box.append(element('p', 'picker-section', 'Отвечают клиентам через'), element('p', 'system-empty', 'Исполнитель задачи пишет клиенту из приложения через выбранный канал; клиент видит ваш аккаунт или бота. Подпись — его имя в конце.'));
  const save = async (next) => {
    try { await call('/api/settings/people-reply', { method: 'POST', body: JSON.stringify({ value: next }) }); replyRules = next; notify('Сохранено'); }
    catch (error) { errorOf(notify, error); }
  };
  for (const channel of replyChannels()) {
    const rule = replyRules[channel.key] ?? { reply: false, sign: false };
    const row = element('div', 'people-features');
    row.append(element('span', 'system-detail', channel.title));
    for (const [field, title] of [['reply', 'отвечают'], ['sign', 'подпись']]) {
      const label = element('label', 'feature-row');
      const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked: Boolean(rule[field]) });
      input.onchange = () => void save({ ...replyRules, [channel.key]: { ...{ reply: false, sign: false }, ...replyRules[channel.key], [field]: input.checked } });
      label.append(input, document.createTextNode(` ${title}`));
      row.append(label);
    }
    box.append(row);
  }
  return box;
}

const when = (at) => new Date(at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const STATES = { invited: 'приглашён, ещё не вошёл', active: 'пользуется', closed: 'доступ закрыт' };
// «пользуется · Android · Chrome, 14 дек., 10:20 · файлы 12 МБ»
export function personLine(person) {
  const last = [...(person.devices ?? [])].sort((a, b) => b.seen_at.localeCompare(a.seen_at))[0];
  return [STATES[person.state] ?? person.state, last ? `${last.title}, ${when(last.seen_at)}` : null, person.bytes >= 1_048_576 ? `файлы ${Math.round(person.bytes / 1_048_576)} МБ` : null].filter(Boolean).join(' · ');
}
export const inviteText = ({ link }) => `Приглашаю в приложение «Задачи». Ссылка личная, действует 3 дня и открывается один раз:\n${link}`;

function linkSheet(invitation, notify) {
  // A dialog: «Система» is one too, and a plain layer would stay under it. The back button closes it (backclose.js).
  const dialog = element('dialog', 'people-link-dialog');
  dialog.setAttribute('aria-label', `Приглашение: ${invitation.name}`);
  const sheet = element('div', 'people-link');
  dialog.append(sheet);
  dialog.addEventListener('close', () => dialog.remove());
  const layer = popup(dialog);
  const close = () => layer.close();
  const copy = async () => { try { await navigator.clipboard.writeText(inviteText(invitation)); notify('Приглашение скопировано'); } catch { notify('Не удалось скопировать: выделите ссылку сами'); } };
  const field = Object.assign(document.createElement('input'), { type: 'text', readOnly: true, value: invitation.link });
  field.setAttribute('aria-label', 'Ссылка приглашения');
  field.onfocus = () => field.select();
  const actions = element('div', 'dialog-actions');
  if (navigator.share) actions.append(button('link-button', 'Поделиться', () => navigator.share({ text: inviteText(invitation) }).catch(() => {})));
  actions.append(button('primary', 'Скопировать', copy));
  sheet.append(element('h2', '', `Приглашение: ${invitation.name}`), element('p', 'hint', `Отправьте ссылку только этому человеку: по ней входят без пароля. Действует до ${when(invitation.expires_at)}, один раз.`), field, actions, button('link-button', 'Закрыть', close));
  document.body.append(dialog);
  layer.show();
}

const errorOf = (notify, error) => notify(error.message);

function orderIdentityButton(call, notify, user) {
  return button('link-button', 'Telegram ID для заявок 890', async (event) => {
    const press = event.currentTarget;
    press.disabled = true;
    try {
      const id = user ?? (await call('/api/shared')).me;
      const route = `/api/people/${id}/order-identities/orders_by`;
      const { telegram_id } = await call(route);
      const answer = prompt('Введите числовой Telegram ID аккаунта исполнителя. Пустое поле удаляет привязку.', telegram_id ?? '');
      if (answer === null) return;
      const value = answer.trim();
      if (value && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) >= 2 ** 52)) {
        notify('Укажите числовой Telegram ID');
        return;
      }
      await call(route, { method: 'PUT', body: JSON.stringify({ telegram_id: value ? Number(value) : null }) });
      notify(value ? 'Telegram ID сохранён' : 'Привязка удалена');
    } catch (error) { errorOf(notify, error); }
    finally { press.disabled = false; }
  });
}

// «Пригласить в приложение» in a contact's card: `ids` — the contact and the records merged into it.
export function inviteButton({ name, id, ids = [id] }, { call, notify }) {
  return button('link-button', 'Пригласить в приложение', async (event) => {
    const press = event.currentTarget;
    press.disabled = true;
    try {
      const { people } = await call('/api/people');
      const known = people.find((person) => ids.includes(person.contact));
      if (known?.state === 'closed') { notify('Доступ этого человека закрыт. Открыть его можно в «Настройках»'); return; }
      if (known?.state === 'active' && !confirm(`${known.name} уже пользуется приложением. Выдать новую ссылку для входа?`)) return;
      linkSheet(await call(known ? `/api/people/${known.id}/link` : '/api/people', { method: 'POST', body: JSON.stringify(known ? {} : { name, contact: id }) }), notify);
    } catch (error) { errorOf(notify, error); } finally { press.disabled = false; }
  });
}

// The block on «Система».
// «Приложение»: what the person's app has (design 2026-12-25-tasks-app-manager); they can switch off what they do not use, not switch on more.
function featureSwitches(person, defaults, call, notify) {
  const box = element('div', 'people-features');
  box.append(element('span', 'system-detail', 'Приложение:'));
  let on = person.features ?? defaults;
  for (const name of PERSON_FEATURES) {
    const label = element('label', 'feature-row');
    const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked: on.includes(name) });
    input.onchange = async () => {
      const next = input.checked ? [...new Set([...on, name])] : on.filter((item) => item !== name);
      try { ({ features: on } = await call(`/api/people/${person.id}/features`, { method: 'PUT', body: JSON.stringify({ features: next }) })); notify('Сохранено: человек увидит при следующем открытии'); }
      catch (error) { input.checked = !input.checked; errorOf(notify, error); }
    };
    label.append(input, document.createTextNode(` ${FEATURE_TITLES[name]}`));
    box.append(label);
  }
  return box;
}

export async function peopleBlock({ call, notify, rerender }) {
  const head = element('p', 'picker-section', 'Люди в приложении «Задачи»');
  let people;
  let owner;
  let features = [];
  try { ({ people, owner, features = [] } = await call('/api/people')); } catch (error) { return [head, element('p', 'system-empty', error.message)]; }
  const act = (run, done) => async () => { try { await run(); if (done) notify(done); rerender(); } catch (error) { errorOf(notify, error); } };
  const rows = people.map((person) => {
    const row = element('details', 'app-person');
    const title = element('summary');
    title.append(element('strong', '', person.name), element('span', 'system-detail', personLine(person)));
    const actions = element('div', 'people-actions');
    if (person.state === 'active') actions.append(orderIdentityButton(call, notify, person.id));
    if (person.state !== 'closed') actions.append(button('link-button', person.devices.length ? 'Новая ссылка для входа' : 'Новая ссылка', async () => { try { linkSheet(await call(`/api/people/${person.id}/link`, { method: 'POST', body: '{}' }), notify); } catch (error) { errorOf(notify, error); } }));
    for (const device of person.devices) actions.append(button('link-button', `Отключить: ${device.title}`, act(() => call(`/api/people/${person.id}/devices/${device.id}`, { method: 'DELETE' }), 'Устройство отключено')));
    if (person.state === 'closed') actions.append(button('link-button', 'Открыть доступ', act(() => call(`/api/people/${person.id}/state`, { method: 'POST', body: JSON.stringify({ state: 'active' }) }), 'Доступ открыт')));
    else if (person.devices.length) actions.append(button('link-button danger', 'Закрыть доступ', async () => {
      if (confirm(`Закрыть доступ: ${person.name}? Задачи человека сохранятся, он сможет их скачать.`)) await act(() => call(`/api/people/${person.id}/state`, { method: 'POST', body: JSON.stringify({ state: 'closed' }) }), 'Доступ закрыт')();
    }));
    if (person.state === 'invited' && !person.devices.length) actions.append(button('link-button danger', 'Отменить приглашение', act(() => call(`/api/people/${person.id}`, { method: 'DELETE' }), 'Приглашение отменено')));
    row.append(title, featureSwitches(person, features, call, notify), actions);
    return row;
  });
  // The name they see on what the owner gives them (CONCEPT.md §2.16).
  const name = Object.assign(document.createElement('input'), { type: 'text', value: owner ?? '', maxLength: 80, placeholder: 'Как вас видят люди' });
  const label = element('label', 'people-owner', 'Ваше имя для людей');
  label.append(name);
  name.onchange = async () => { try { await call('/api/people/owner', { method: 'PUT', body: JSON.stringify({ name: name.value }) }); notify('Имя сохранено'); } catch (error) { errorOf(notify, error); } };
  return [head, orderIdentityButton(call, notify), ...(rows.length ? [label] : []), ...(rows.length ? [...rows, replyBlock(call, notify)] : [element('p', 'system-empty', 'Пока никого. Пригласить можно из карточки контакта: «Связи и управление» → «Пригласить в приложение».')])];
}
