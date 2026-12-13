// Compare contacts and confirm local merges, distinct pairs and direct chat assignments.
import { makePersonChange } from './shared.js';
import { chatOwners, chatProof, duplicatePairs, sourceCards } from './contactlinks.js';
import { contactWork } from './contactacts.js';
import { CHANNELS, channelInfo } from './channels.js';

function el(tag, cls, text) {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(label, run, cls = 'link-button') {
  const node = el('button', cls, label);
  node.type = 'button';
  node.onclick = run;
  return node;
}
const pointLabel = (key) => key.replace(/^tg:/, 'Telegram · ').replace(/^tel:|^mail:/, '').replace(/^wa:/, 'WhatsApp · ').replace(/^viber:/, 'Viber · ');
const labelOf = (p) => [...new Set([...(p.phones ?? []), ...(p.emails ?? []), ...p.points.filter((key) => key.startsWith('tg:')).map(pointLabel)])].join(' · ');
const normalize = (s) => String(s).toLowerCase().replaceAll('ё', 'е').trim();
const matches = (text, query) => {
  const words = normalize(query).split(/\s+/);
  const target = normalize(text);
  return words.every((word) => target.includes(word)) || (/^[+\d ()-]+$/.test(query) && target.replace(/\D/g, '').includes(query.replace(/\D/g, '')));
};
const chatLabel = (chat) => {
  const proof = chatProof(chat);
  const info = channelInfo(chat.views.findLast((v) => v.id === proof?.message)?.event);
  const title = CHANNELS.find((item) => item.key === info.key)?.title;
  return [title, chat.key.replace(/^[^:]+:/, '')].filter(Boolean).join(' · ');
};

export function setupContactDialog({ feed, composer, notify, pageSize }) {
  const dialog = document.querySelector('#contact-dialog');
  const people = () => feed.people().filter((p) => p.status !== 'deleted');
  const work = (p) => contactWork(p, feed.counterparties());
  const fullName = (p) => sourceCards(p).map((part) => part.name).join(' · ');
  const personRow = (p) => ({ title: fullName(p), sub: [labelOf(p), work(p)].filter(Boolean).join(' · '), value: p });
  const chatRow = (chat) => ({ title: chat.title, sub: chatLabel(chat), value: chat });
  let saving = false;

  function show(title, ...nodes) {
    const header = el('header', 'contact-dialog-head');
    const heading = el('h2', '', title);
    heading.id = 'contact-heading';
    const close = button('×', () => dialog.close(), 'contact-close');
    close.setAttribute('aria-label', 'Закрыть');
    header.append(heading, close);
    const error = el('p', 'contact-error');
    error.setAttribute('role', 'alert');
    dialog.replaceChildren(header, ...nodes, error);
    if (!dialog.open) dialog.showModal();
    else close.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }
  function fail(text) {
    const error = dialog.querySelector('.contact-error');
    if (!dialog.open || !error) { notify(text); return; }
    error.textContent = text;
    error.scrollIntoView({ block: 'nearest' });
  }
  async function save(owner, link, message) {
    if (saving) return;
    saving = true;
    const entry = makePersonChange(owner, { op: 'update', link });
    try {
      await composer.queue(entry);
      if (dialog.open) dialog.close();
      notify(message, link.action === 'undo' ? {} : { label: 'Отменить', run: () => save(owner, { action: 'undo', target: entry.event.id }, 'Действие отменено') });
    } catch (error) { fail(error.message); } finally { saving = false; }
  }

  function picker(title, rows, choose, hint, empty, extra = null) {
    const search = el('input', 'contact-find');
    search.type = 'search';
    search.placeholder = 'Поиск по имени, номеру или почте';
    search.setAttribute('aria-label', search.placeholder);
    const list = el('div', 'contact-options');
    const draw = (count = pageSize) => {
      const shown = search.value.trim() ? rows.filter((item) => matches(item.title + ' ' + item.sub, search.value)) : rows;
      list.replaceChildren(...shown.slice(0, count).map((item) => {
        const row = button('', () => choose(item.value), 'contact-option');
        row.append(el('strong', '', item.title), el('span', '', item.sub));
        return row;
      }));
      if (shown.length > count) list.append(button('Показать ещё · ' + (shown.length - count), () => draw(count + pageSize)));
      if (!shown.length) list.append(el('p', 'hint', rows.length ? 'Ничего не найдено' : empty));
    };
    search.oninput = () => draw();
    draw();
    show(title, el('p', 'hint', hint), ...(extra ? [extra] : []), ...(rows.length ? [search] : []), list);
  }

  function preview(p, main) {
    const card = el('section', 'contact-preview' + (main ? ' main' : ''));
    card.append(el('small', '', main ? 'Основная карточка' : 'Вторая карточка'), el('strong', '', p.name));
    const details = [
      ['Другие имена', sourceCards(p).slice(1).map((item) => item.name)],
      ['Телефоны', p.phones], ['Почта', p.emails], ['Telegram', p.telegram], ['Организация', [work(p)]],
      ['Адреса', p.addresses], ['Заметка', [p.note]], ['Чаты вручную', p.bound?.map(pointLabel)],
      ['Google', p.google?.filter((item) => !item.deleted).map((item) => item.account)],
    ];
    for (const [label, values] of details) {
      const text = [...new Set(values?.filter(Boolean))].join('\n');
      if (text) card.append(el('small', '', label), el('div', '', text));
    }
    return card;
  }
  function compare(a, b, back) {
    const grid = el('div', 'contact-compare');
    grid.append(preview(a, true), preview(b, false));
    const commit = (action) => {
      if (![a, b].every((p) => people().some((next) => next.id === p.id && JSON.stringify(next) === JSON.stringify(p)))) {
        fail('Карточки изменились. Откройте сравнение заново.');
        return;
      }
      void save(a.id, { action, other: b.id }, action === 'merge' ? 'Контакты объединены' : 'Отмечены как разные люди');
    };
    const actions = el('div', 'contact-actions');
    actions.append(button('Назад', back), button('Это разные люди', () => commit('distinct')), button('Объединить', () => commit('merge'), 'primary'));
    show('Сравнение контактов', grid, button('Сделать второй контакт основным', () => compare(b, a, back)),
      el('p', 'hint', 'Останется имя основной карточки. Обе исходные записи, чаты, задачи и заметки сохранятся. Разделить можно в карточке. Google не изменится.'), actions);
  }
  function duplicates(person = null) {
    const pairs = duplicatePairs(people(), person?.id);
    const rows = pairs.map(({ a, b, reasons }) => ({ title: a.name + ' · ' + b.name, sub: reasons.map(pointLabel).join(' · '), value: [a, b] }));
    picker('Возможные дубли', rows, ([a, b]) => compare(a, b, () => duplicates(person)),
      'Совпадения по телефону, почте, Telegram и подсказкам Google. Выберите пару для сравнения.', 'Возможных дублей нет.');
  }
  function merge(p) {
    picker('Объединить с контактом', people().filter((other) => p.id !== other.id).map(personRow),
      (other) => compare(p, other, () => merge(p)), 'Выберите вторую карточку для «' + p.name + '».', 'Других контактов пока нет.');
  }
  function confirmChat(p, chat, back) {
    const actions = el('div', 'contact-actions');
    actions.append(button('Назад', back), button('Привязать', () => {
      const proof = chatProof(feed.conversations().find((item) => item.key === chat.key));
      if (!proof || chatOwners(people()).get(chat.key) || !people().some((item) => item.id === p.id)) {
        fail('Связь изменилась. Выберите чат и контакт заново.');
        return;
      }
      void save(p.id, proof, 'Чат привязан к контакту');
    }, 'primary'));
    show('Привязать чат', el('strong', '', chat.title), el('p', 'hint', chatLabel(chat)), el('strong', '', p.name),
      el('p', 'hint', labelOf(p)), el('p', 'hint', 'Связь появится только в Stream. История чата сохранится. Сообщение не отправляется.'), actions);
  }
  function chooseChat(p) {
    const owners = chatOwners(people());
    const rows = feed.conversations().filter((item) => !owners.get(item.key) && chatProof(item)).map(chatRow);
    picker('Личные чаты', rows, (chat) => confirmChat(p, chat, () => chooseChat(p)),
      'Выберите свободный чат для «' + p.name + '».', 'Нет свободных личных чатов. Если у чата уже есть карточка, сравните её через «Объединить».');
  }
  function choosePerson(chat, create) {
    const candidates = people().filter((p) => p.points.includes(chat.key));
    const rows = [...new Set([...candidates, ...people()])].map(personRow);
    picker('Кому принадлежит чат', rows, (p) => confirmChat(p, chat, () => choosePerson(chat, create)),
      chat.title + ' · ' + chatLabel(chat) + (candidates.length ? ' · Адрес есть у нескольких людей. Выберите нужного.' : ''),
      'Контактов пока нет.', create && !candidates.length ? button('Создать новый контакт', () => {
        dialog.close();
        setTimeout(create, 0);
      }) : null);
  }

  function undo(d, title) {
    const actions = el('div', 'contact-actions');
    actions.append(button('Отмена', () => dialog.close()), button('Подтвердить', () => save(d.owner, { action: 'undo', target: d.id }, 'Связь обновлена'), 'primary'));
    show(title, el('p', 'hint', 'Изменится только эта связь в Stream. Все записи сохранятся.'), actions);
  }
  function controls(p) {
    const actions = el('div', 'contact-actions');
    actions.append(button('Привязать чат', () => chooseChat(p)), button('Объединить…', () => merge(p)));
    const pairs = duplicatePairs(people(), p.id);
    if (pairs.length) actions.append(button('Возможные дубли · ' + pairs.length, () => duplicates(p)));
    for (const d of p.decisions ?? []) {
      const label = d.action === 'merge' ? 'Разделить с «' + d.name + '»' : d.action === 'bind'
        ? 'Отвязать чат · ' + pointLabel(d.chat) : 'Снова сравнивать с «' + d.name + '»';
      actions.append(button(label, () => undo(d, label)));
    }
    return [actions];
  }
  return { duplicates, controls, choosePerson };
}
