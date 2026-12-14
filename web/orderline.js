// A task and its order in a bot (CONCEPT.md §2.15, owner 2026-12-14): on the task page — the order's number, who has it and a link to
// its card, or «Отдать в работу» for a task of a project handled by a bot; the window that shows what goes to the group
// before it goes; and the project's «Куда уходят задачи». `orderFacts`, `orderText` and `handlerChange` are pure (tested in node).
import { element, button } from './worksview.js';
import { checkbox, field, openLayer } from './worksheet.js';
import { isOpen } from './taskfold.js';

const STATES = { open: 'ждёт, кто примет', accepted: 'в работе', paused: 'приостановлена', done: 'выполнена', cancelled: 'отменена', deleted: 'удалена в боте' };

// «Заявка Б-12 · в работе · Иван»; null — the task has no order.
export function orderFacts(remote) {
  if (!remote) return null;
  return [`Заявка ${remote.number}`, STATES[remote.status] ?? remote.status, remote.executor ?? ''].filter(Boolean).join(' · ');
}

// What the group reads: the description, then the client and the phones the task knows and the text does not say yet.
export function orderText(task, { nameOf = (party) => party, counterparty = '' } = {}) {
  const note = String(task.note ?? '').trim();
  const digits = note.replace(/[^0-9]/g, '');
  const parties = [...new Set(Object.values(task.roles ?? {}).flat().filter((party) => typeof party === 'string' && party.startsWith('tel:')))];
  const phones = parties.filter((party) => !digits.includes(party.replace(/[^0-9]/g, '').slice(-9))).map((party) => {
    const number = party.slice(4);
    const name = nameOf(party);
    return `Телефон: ${number}${name && name !== number && name !== party ? ` (${name})` : ''}`;
  });
  return [note, counterparty && !note.includes(counterparty) ? `Клиент: ${counterparty}` : '', ...phones].filter(Boolean).join('\n');
}

// The project's handler after a choice: no bot — null; a new bot starts with taking orders and sending works, without the costs.
export function handlerChange(current, patch) {
  if (patch.connector === null) return null;
  const base = current ?? { take: true, works: true, costs: false };
  const next = { connector: patch.connector ?? base.connector, take: patch.take ?? base.take, works: patch.works ?? base.works, costs: patch.costs ?? base.costs };
  return { ...next, costs: next.works && next.costs };
}

// ctx: { project, bots [{ id, title }], busy, onSend(task) } → a node or null.
export function orderBlock(task, { project, bots = [], onSend }) {
  const facts = orderFacts(task.remote);
  if (facts) {
    const box = element('div', 'order-line');
    box.append(element('span', '', facts));
    if (task.remote.url) box.append(Object.assign(element('a', 'link-button', 'Открыть в Telegram'), { href: task.remote.url, target: '_blank', rel: 'noopener' }));
    return box;
  }
  const bot = bots.find((item) => item.id === project?.handler?.connector);
  if (!bot || !isOpen(task) || !onSend) return null;
  const box = element('div', 'order-line');
  box.append(button('chip suggest', 'Отдать в работу', () => onSend(task, bot)), element('span', 'details-meta', `в группу через «${bot.title}»`));
  return box;
}

// The window before sending: nothing goes out until «Отправить в группу». deps: { text, send({ title, text, urgent, field }) → Promise<boolean> }.
export function openOrderSheet(task, bot, deps) {
  const { sheet, close } = openLayer('works-sheet', `Отдать в работу: ${task.title}`);
  const title = Object.assign(element('input', 'details-input works-type-title'), { type: 'text', value: task.title, maxLength: 500 });
  const text = Object.assign(element('textarea', 'details-input works-what-input'), { rows: 6, maxLength: 6000, value: deps.text });
  const kind = document.createElement('select');
  for (const [id, label] of [['urgent', 'Срочно'], ['calm', 'Не срочно'], ['field', 'Выезд']]) kind.append(Object.assign(document.createElement('option'), { value: id, textContent: label }));
  kind.value = 'calm';
  const actions = element('div', 'done-card-actions');
  const submit = element('button', 'primary', 'Отправить в группу');
  submit.type = 'submit';
  actions.append(submit, button('link-button', 'Не отправлять', close));
  const grid = element('div', 'done-card-form');
  grid.append(field('Что нужно сделать', title), field('Описание — его увидят все в группе', text), field('Тема', kind));
  sheet.append(element('p', 'recipient-sheet-title', `Заявка уйдёт в рабочую группу: «${bot.title}»`), grid, actions);
  sheet.onsubmit = async (event) => {
    event.preventDefault();
    if (!title.value.trim()) { title.focus(); return; }
    submit.disabled = true; // one tap — one order
    submit.textContent = 'Отправляю…';
    if (await deps.send({ title: title.value.trim(), text: text.value.trim(), urgent: kind.value !== 'calm', field: kind.value === 'field' })) { close(); return; }
    submit.disabled = false;
    submit.textContent = 'Отправить в группу';
  };
}

// «Куда уходят задачи» in the project's «Изменить»: no bot or one of them, and what goes both ways.
export function handlerBlock(project, bots, save) {
  if (!bots?.length) return null;
  const handler = project.handler ?? null;
  const box = element('div', 'project-sources');
  const row = element('div', 'chips');
  for (const item of [{ id: null, title: 'Никуда' }, ...bots]) {
    const on = (handler?.connector ?? null) === item.id;
    const chip = button(`chip ${on ? 'on' : 'suggest'}`, item.title, () => { if (!on) save(handlerChange(handler, { connector: item.id })); });
    chip.setAttribute('aria-pressed', String(on));
    row.append(chip);
  }
  box.append(element('p', 'picker-section', 'Куда уходят задачи'), row);
  if (handler) {
    const flag = (key, title, disabled = false) => checkbox(title, Object.assign(document.createElement('input'), { type: 'checkbox', checked: handler[key], disabled, onchange: (event) => save(handlerChange(handler, { [key]: event.target.checked })) }));
    box.append(flag('take', 'Новые заявки бота делать задачами этого проекта'), flag('works', 'Отправлять журнал работ в таблицу бота'), flag('costs', 'Вместе с затратами (их увидят все, у кого есть таблица)', !handler.works));
  }
  return box;
}
