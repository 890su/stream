// The subtasks on a task's page (owner, 2026-12-24): lines and tasks in one list — ⠿ order, ☐, the words, who does it. A line becomes a
// task by itself when it is opened or given to someone (family.js `growPlan`); a task in the list shows its day and records.
import { isOpen, itemsProgress, dueDay } from './taskfold.js';
import { bindItemDrag } from './itemdrag.js';
import { stepsOf, canHaveSteps } from './family.js';
import { startDay, localDay } from './boxes.js';
import { dayWord } from './cardfields.js';
import { icon } from './icons.js';

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const button = (className, text, onClick, label) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; if (label) { node.setAttribute('aria-label', label); node.title = label; } return node; };
const line = (text) => text.replace(/\s+/g, ' ').trim().slice(0, 200);
export const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0].toUpperCase()).join('') || '?';

// ctx: { save(change), nameOf(party), now, onStep(step) — opens it (a line grows first), onStepWho(step), onStepDone(kid) } → node or null.
export function subtasksBlock(task, { save, nameOf, now = new Date(), onStep, onStepWho, onStepDone }) {
  const open = isOpen(task);
  const steps = stepsOf(task);
  if (!open && !steps.length) return null;
  const mine = !task.given; // another's list is not taken apart into my tasks
  const box = element('div', 'checklist');
  const head = element('div', 'task-part-head');
  head.append(element('h3', 'task-part-title', 'Подзадачи'), element('span', 'task-part-count', itemsProgress(task).replace('/', ' из ')));
  box.append(head);
  const today = localDay(now);
  const rows = steps.map((step) => {
    const kid = step.task ?? null;
    const row = element('div', `checklist-item step${step.done ? ' done' : ''}`);
    row.dataset.step = step.id;
    const tick = button(`task-check step-check${step.done ? ' checked' : ''}`, '', () => (kid ? onStepDone(kid) : save({ op: 'update', items_set: [{ id: step.id, done: !step.done }] })), step.done ? `Не сделано: ${step.text}` : `Сделано: ${step.text}`);
    tick.setAttribute('aria-pressed', String(step.done));
    tick.append(element('span', 'task-check-ring'));
    const main = element(mine ? 'button' : 'div', 'step-main');
    main.append(element('span', 'checklist-text', step.text));
    if (mine) { main.type = 'button'; main.onclick = () => onStep(step); }
    const facts = [];
    if (kid) {
      const day = startDay(kid) ?? dueDay(kid);
      if (day && isOpen(kid)) facts.push({ text: `${startDay(kid) ? '' : 'до '}${dayWord(day, now)}${kid.start?.time ? ` ${kid.start.time}` : ''}`, late: day < today });
      if (kid.status === 'review') facts.push({ text: 'на проверке' });
      if (kid.status === 'doing') facts.push({ text: 'в работе' });
      if (kid.kids.length || kid.items.length) facts.push({ text: itemsProgress(kid).replace('/', ' из ') });
      if (kid.works?.length) facts.push({ text: `строк отчёта: ${kid.works.length}` });
    }
    if (facts.length) {
      const sub = element('span', 'step-facts');
      for (const fact of facts) sub.append(element('span', fact.late ? 'late' : '', fact.text));
      main.append(sub);
    }
    row.append(tick, main);
    if (mine) {
      const doing = (kid?.roles?.executors ?? []).filter((party) => party !== 'me');
      const name = doing.length ? doing.map(nameOf).join(', ') : '';
      if (open || name) {
        const who = button(`step-who${name ? '' : ' none'}`, name ? initials(name) : '', () => onStepWho(step), name ? `${name}: сменить исполнителя` : `Поручить: ${step.text}`);
        if (!name) who.append(icon('person', 'ui-icon'));
        row.append(who);
      }
    }
    if (open && steps.length > 1) row.append(button('icon-button item-handle', '⠿', () => {}, `Переместить: ${step.text} (стрелки вверх и вниз)`));
    box.append(row);
    return row;
  });
  if (open && rows.length > 1) bindItemDrag(rows, steps.map((step) => step.id), (ids) => save({ op: 'update', items_order: ids.slice(0, 200) }));
  if (!open || !canHaveSteps(task)) return box;

  const form = element('form', 'checklist-add');
  const input = Object.assign(element('input'), { maxLength: 200, enterKeyHint: 'done', placeholder: 'Добавить подзадачу' });
  input.setAttribute('aria-label', 'Новая подзадача');
  const add = element('button', 'icon-button checklist-plus');
  add.type = 'submit';
  add.setAttribute('aria-label', 'Добавить подзадачу');
  add.append(icon('plus', 'ui-icon'));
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
    if (await save({ op: 'update', items_add: [{ id: crypto.randomUUID(), text }] }) === false && input.isConnected && !input.value) { input.value = draft; input.oninput(); }
  };
  box.append(form);
  return box;
}
