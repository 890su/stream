// Renders and edits checklist items in a task card.
import { isOpen, itemsProgress } from './taskfold.js';
import { bindItemDrag } from './itemdrag.js';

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

const line = (text) => text.replace(/\s+/g, ' ').trim().slice(0, 200);

export function checklistBlock(task, { save, saveTo, notify }) {
  const open = isOpen(task);
  const box = element('div', 'checklist');
  if (!open && !task.items?.length) return null;
  if (task.items?.length) box.append(element('p', 'picker-section', `Подзадачи · ${itemsProgress(task)}`)); // like Doit.im (2026-11-30)
  const rows = [];
  for (const item of task.items ?? []) {
    const row = element('div', `checklist-item${item.done ? ' done' : ''}`);
    // ⠿ — the manual order (itemdrag.js); only while the task is open and has more than one item.
    if (open && task.items.length > 1) row.append(button('icon-button item-handle', '⠿', () => {}, `Переместить: ${item.text} (стрелки вверх и вниз)`));
    rows.push(row);
    const tick = button('checklist-tick', item.done ? '☑' : '☐', () => save({ op: 'update', items_set: [{ id: item.id, done: !item.done }] }), item.done ? `Не сделано: ${item.text}` : `Сделано: ${item.text}`);
    tick.setAttribute('aria-pressed', String(item.done));
    row.append(tick, element('span', 'checklist-text', item.text));
    if (open && !item.done && !task.given) { // another's list is not taken apart into my tasks
      row.append(button('icon-button checklist-out', '↗', async () => {
        const id = crypto.randomUUID();
        const added = await saveTo(id, { op: 'create', title: item.text, roles: { author: 'me', responsible: 'me', executors: ['me'] }, status: 'todo', add: task.messages.slice(-1) });
        if (added === false) return;
        save({ op: 'update', items_remove: [item.id] });
        notify(`Отдельной задачей: «${item.text}»`);
      }, `Отдельной задачей: ${item.text}`));
    }
    box.append(row);
  }
  if (open && rows.length > 1) bindItemDrag(rows, task.items.map((item) => item.id), (ids) => save({ op: 'update', items_order: ids }));
  if (!open) return box;

  const form = element('form', 'checklist-add');
  const input = Object.assign(document.createElement('input'), { maxLength: 200, enterKeyHint: 'done', placeholder: 'Добавить подзадачу' });
  input.setAttribute('aria-label', 'Новая подзадача');
  const add = element('button', 'icon-button checklist-plus');
  add.type = 'submit';
  add.setAttribute('aria-label', 'Добавить подзадачу');
  add.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8m-4-4h8"/></svg>';
  add.disabled = true;
  input.oninput = () => { add.disabled = !line(input.value); };
  form.append(input, add);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const draft = input.value;
    const text = line(draft);
    if (!text) return;
    input.value = '';
    add.disabled = true;
    input.focus();
    if (await save({ op: 'update', items_add: [{ id: crypto.randomUUID(), text }] }) === false && input.isConnected && !input.value) {
      input.value = draft;
      input.oninput();
    }
  };
  box.append(form);

  return box;
}
