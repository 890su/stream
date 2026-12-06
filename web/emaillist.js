// E-mail addresses with marks on a person's or a company's card (owner, 2026-12-06: «почт на человеке может быть
// несколько и на контрагенте тоже — пометки»): each address with a short mark (рабочий, личный, бухгалтерия…), the first
// one the main; add, re-mark, make the main, remove. Saved as `emails` + `email_labels` of the contact or counterparty
// change. The data parts are pure (tested in node).

export const ADDRESS = /^[^\s@]{1,64}@[^\s@]{1,190}$/;

// [{ address, label }] in order; addresses lower case, once each.
export function emailEntries(emails = [], labels = {}) {
  const seen = new Set();
  return emails.map((item) => String(item).trim().toLowerCase()).filter((address) => address && !seen.has(address) && seen.add(address))
    .map((address) => ({ address, label: labels[address] ?? Object.entries(labels).find(([key]) => key.toLowerCase() === address)?.[1] ?? '' }));
}

// The change that saves the entries.
export function emailChange(entries) {
  const emails = entries.map((entry) => entry.address);
  const email_labels = Object.fromEntries(entries.filter((entry) => entry.label.trim()).map((entry) => [entry.address, entry.label.trim().slice(0, 40)]));
  return { emails, email_labels };
}

// «адрес · пометка» in words.
export const entryText = (entry) => `${entry.address}${entry.label ? ` · ${entry.label}` : ''}`;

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

let lists = 0;
// The block. ctx: { emails, labels, suggestions — marks to offer, onSave(change) }.
export function emailBlock({ emails = [], labels = {}, suggestions = [], onSave }) {
  const entries = emailEntries(emails, labels);
  const box = element('div', 'card-field email-list');
  box.append(element('span', 'picker-section', 'Почта'));
  const listId = `email-marks-${++lists}`;
  const marks = element('datalist');
  marks.id = listId;
  for (const value of suggestions) marks.append(Object.assign(document.createElement('option'), { value }));
  box.append(marks);
  const save = (next) => onSave(emailChange(next));
  entries.forEach((entry, index) => {
    const row = element('div', 'email-row');
    row.append(element('span', 'email-address', entry.address));
    const mark = button('chip suggest email-mark', entry.label || 'пометка', () => {
      const input = Object.assign(document.createElement('input'), { className: 'details-input email-mark-input', value: entry.label, maxLength: 40 });
      input.setAttribute('list', listId);
      input.setAttribute('aria-label', `Пометка адреса ${entry.address}`);
      const done = () => { if (input.value.trim() !== entry.label) save(entries.map((item, at) => (at === index ? { ...item, label: input.value } : item))); else input.replaceWith(mark); };
      input.onblur = done;
      input.onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } };
      mark.replaceWith(input);
      input.focus();
    }, `Пометка адреса ${entry.address}: ${entry.label || 'нет'}`);
    row.append(mark);
    if (index === 0 && entries.length > 1) row.append(element('span', 'details-meta', 'основной'));
    if (index > 0) row.append(button('link-button', 'сделать основным', () => save([entry, ...entries.filter((_, at) => at !== index)]), `Сделать основным: ${entry.address}`));
    row.append(button('icon-button email-remove', '✕', () => save(entries.filter((_, at) => at !== index)), `Убрать адрес ${entry.address}`));
    box.append(row);
  });
  const add = element('form', 'email-add');
  const address = Object.assign(document.createElement('input'), { className: 'details-input', type: 'email', placeholder: 'адрес@почта', maxLength: 254 });
  address.setAttribute('aria-label', 'Новый адрес почты');
  const label = Object.assign(document.createElement('input'), { className: 'details-input email-mark-input', placeholder: 'пометка', maxLength: 40 });
  label.setAttribute('list', listId);
  label.setAttribute('aria-label', 'Пометка нового адреса');
  const submit = element('button', 'link-button', 'Добавить'); submit.type = 'submit';
  add.append(address, label, submit);
  add.onsubmit = (event) => {
    event.preventDefault();
    const value = address.value.trim().toLowerCase();
    if (!ADDRESS.test(value)) { address.setCustomValidity('Нужен адрес вида имя@почта'); address.reportValidity(); return; }
    address.setCustomValidity('');
    if (entries.some((entry) => entry.address === value)) return;
    save([...entries, { address: value, label: label.value }]);
  };
  box.append(add);
  return box;
}
