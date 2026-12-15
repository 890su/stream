// «Поручить» a task to a person of the tasks app (CONCEPT.md §2.16): whom, and before it goes — exactly what they will see and what they
// will not. The client's name, number and address go only when ticked, each by itself. `visibleFacts` is pure (tested in node).
import { popup } from './plusmenu.js';
import { giveChange, eachCopy, GIVE_MODES } from './given.js';
import { roleOf, typeOf } from './works.js';
import { dueDay } from './taskfold.js';

const element = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', ...(text !== undefined ? { textContent: text } : {}) });
const button = (className, text, onClick) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; return node; };
const day = (value) => dueDay({ due: value }).split('-').reverse().join('.');

// → { seen: string[], hidden: string[] }, in words. `notes` — my private records in the task, `messages` — of the correspondence.
export function visibleFacts(task, { types = [], notes = 0, messages = 0 } = {}) {
  const lines = (task.works ?? []).filter((line) => (typeOf(line, types) || line.type_name) && roleOf(line, types) === 'line');
  const money = (task.works ?? []).some((line) => line.cost || line.price) || Boolean(task.report?.cost || task.report?.expenses);
  return {
    seen: [...(task.due ? [`Срок: ${day(task.due)}`] : []), ...(task.note ? [`Описание: ${task.note}`] : []),
      ...(task.items?.length ? [`Пункты: ${task.items.length}`] : []), ...(lines.length ? [`Работы без сумм: ${lines.length}`] : [])],
    hidden: [...(messages ? [`переписку (${messages})`] : []), ...(notes ? [`ваши заметки (${notes})`] : []), ...(money ? ['суммы'] : []), 'проект, метки и ваши планы'],
  };
}
// What can be told of the client: [{ key, title, value }] from the counterparty and the person the task came from.
export function clientFacts({ counterparty = null, person = null } = {}) {
  const facts = [{ key: 'name', title: 'Имя', value: counterparty?.title ?? person?.name }, { key: 'phone', title: 'Телефон', value: person?.phones?.[0] },
    { key: 'address', title: 'Адрес', value: counterparty?.address || person?.addresses?.[0] }];
  return facts.filter((fact) => String(fact.value ?? '').trim());
}

// deps: { people, types, notes, messages, client (clientFacts), myName, saveName(name), save(change) → Promise<boolean>,
// saveNew(change) → Promise<boolean> — a new task («Каждому своя»), notify(text) }. Several people may be chosen (stage 3), then how.
export function openGiveSheet(task, deps) {
  const dialog = element('dialog', 'give-dialog');
  dialog.setAttribute('aria-labelledby', 'give-title');
  const layer = popup(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  // The people chosen, in the order tapped; with several — how they share it.
  let chosenList = deps.people.length === 1 ? [deps.people[0]] : [];
  let mode = 'first';
  const ticked = new Set();
  const names = () => chosenList.map((person) => person.name).join(', ');

  const form = element('form', 'give-sheet');
  const title = Object.assign(element('h2', '', 'Поручить'), { id: 'give-title' });
  const people = element('div', 'chips');
  const modes = element('div', 'give-modes');
  const seen = element('div', 'give-seen');
  const send = Object.assign(element('button', 'primary', 'Поручить'), { type: 'submit' });
  const name = deps.myName ? null : Object.assign(document.createElement('input'), { type: 'text', maxLength: 80, required: true, autocomplete: 'name' });

  const draw = () => {
    const on = (person) => chosenList.some((item) => item.id === person.id);
    people.replaceChildren(...deps.people.map((person) => {
      const chip = button(`chip ${on(person) ? 'on' : 'suggest'}`, person.name, () => { chosenList = on(person) ? chosenList.filter((item) => item.id !== person.id) : [...chosenList, person]; draw(); });
      chip.setAttribute('aria-pressed', String(on(person)));
      return chip;
    }));
    // Several: «Кто первый» · «Вместе» · «Каждому своя», with what each means.
    const hints = { first: 'Увидят все, возьмёт первый принявший — у остальных задача исчезнет.', together: 'Одна задача на всех: общие пункты и работы, «Готово» нажимает любой.', each: 'Каждому — своя отдельная задача, вы увидите их рядом.' };
    modes.replaceChildren(...(chosenList.length > 1 ? [element('p', 'give-label', 'Как поручить'), Object.assign(element('div', 'chips'), { role: 'radiogroup' }), element('p', 'hint', hints[mode])] : []));
    modes.querySelector('.chips')?.append(...Object.entries(GIVE_MODES).map(([id, title]) => {
      const chip = button(`chip ${mode === id ? 'on' : 'suggest'}`, title, () => { mode = id; draw(); });
      chip.setAttribute('role', 'radio');
      chip.setAttribute('aria-checked', String(mode === id));
      return chip;
    }));
    send.disabled = !chosenList.length;
    const chosen = chosenList.length ? { name: names() } : null;
    const facts = visibleFacts(task, deps);
    const list = element('ul', 'give-facts');
    list.append(element('li', 'give-task', task.title), ...facts.seen.map((text) => element('li', '', text)));
    const client = deps.client.map((fact) => {
      const label = element('label', 'give-client');
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: ticked.has(fact.key) });
      box.onchange = () => { if (box.checked) ticked.add(fact.key); else ticked.delete(fact.key); };
      label.append(box, element('span', '', `${fact.title}: ${fact.value}`));
      return label;
    });
    seen.replaceChildren(element('p', 'give-label', chosen ? `${chosen.name} ${chosenList.length > 1 ? 'увидят' : 'увидит'}` : 'Будет видно'), list,
      ...(client.length ? [element('p', 'give-label', 'Передать о клиенте'), ...client] : []),
      element('p', 'hint', `Не увидит: ${facts.hidden.join(', ')}. Новое название, описание или срок тоже будут видны.`));
  };
  const actions = element('div', 'dialog-actions');
  actions.append(button('link-button', 'Отмена', () => layer.close()), send);
  form.append(title, people, modes);
  if (name) { const label = element('label', 'give-name', 'Ваше имя — его увидят люди'); label.append(name); form.append(label); }
  form.append(seen, actions);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!chosenList.length) return;
    send.disabled = true;
    try {
      if (name) await deps.saveName(name.value.trim());
      const facts = Object.fromEntries(deps.client.filter((fact) => ticked.has(fact.key)).map((fact) => [fact.key, String(fact.value).trim()]));
      const client = Object.keys(facts).length ? facts : null;
      const ids = chosenList.map((person) => person.id);
      if (chosenList.length > 1 && mode === 'each') {
        // This task goes to the first one, a copy to each of the others.
        if (!await deps.save(giveChange(task, ids[0], client))) { send.disabled = false; return; }
        for (const id of ids.slice(1)) await deps.saveNew(eachCopy(task, id, client));
      } else if (!await deps.save(giveChange(task, ids, client, mode))) { send.disabled = false; return; }
      await layer.close();
      deps.notify(`Поручено: ${names()}${chosenList.length > 1 ? ` · ${GIVE_MODES[mode].toLowerCase()}` : ''}`);
    } catch (error) { send.disabled = false; deps.notify(error.message); }
  };
  dialog.append(form);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) layer.close(); });
  draw();
  document.body.append(dialog);
  layer.show();
}

// «Отказаться»: the reason is optional. `save(reason)` → Promise<boolean>.
export function openDeclineSheet(task, { save }) {
  const dialog = element('dialog', 'give-dialog');
  dialog.setAttribute('aria-labelledby', 'decline-title');
  const layer = popup(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  const form = element('form', 'give-sheet');
  const reason = Object.assign(document.createElement('textarea'), { rows: 3, maxLength: 500, className: 'details-input' });
  const label = element('label', '', 'Причина, если хотите');
  label.append(reason);
  const actions = element('div', 'dialog-actions');
  actions.append(button('link-button', 'Назад', () => layer.close()), Object.assign(element('button', 'primary', 'Отказаться'), { type: 'submit' }));
  form.append(Object.assign(element('h2', '', 'Отказаться от задачи'), { id: 'decline-title' }), element('p', 'hint', `«${task.title}» вернётся к тому, кто её поручил.`), label, actions);
  form.onsubmit = async (event) => { event.preventDefault(); if (await save(reason.value)) await layer.close(); };
  dialog.append(form);
  document.body.append(dialog);
  layer.show();
}
