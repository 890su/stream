// The windows of the kinds (kinds.js): the list of kinds with their stages, and one kind — its name and stages: what the stage is called, what it
// means for the lists, the words of the button that leaves it, what it needs, its subtasks and reminder. Removing a kind archives it: tasks keep it.
import { openLayer, field } from './worksheet.js';
import { BASES, NEEDS, activeKinds, kindDraftChange, stageId } from './kinds.js';

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const button = (className, text, onClick, label) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; if (label) { node.setAttribute('aria-label', label); node.title = label; } return node; };
const input = (value, placeholder, onInput, max = 40) => { const node = Object.assign(element('input', 'details-input'), { type: 'text', value: value ?? '', placeholder, maxLength: max, autocomplete: 'off' }); node.setAttribute('aria-label', placeholder); node.oninput = () => onInput(node.value); return node; };
function select(options, value, label, onChange) {
  const node = element('select', 'te-select');
  node.setAttribute('aria-label', label);
  for (const [id, title] of options) node.append(Object.assign(document.createElement('option'), { value: id, textContent: title, selected: String(id) === String(value ?? '') }));
  node.onchange = () => onChange(node.value);
  return node;
}
const REMINDERS = [['', 'не напоминать'], ['0', 'в момент начала'], ['15', 'за 15 минут'], ['60', 'за час'], ['1440', 'за день']];

function editKind(kind, deps) {
  const { sheet, close } = openLayer('works-sheet kind-sheet', kind ? `Вид «${kind.title}»` : 'Новый вид задач');
  const draft = { title: kind?.title ?? '', stages: (kind?.stages ?? []).map((stage) => ({ ...stage, steps: [...(stage.steps ?? [])] })) };
  let open = kind ? null : 0; // the stage whose details are shown
  const body = element('div', 'works-type-form');
  const move = (index, step) => { const to = index + step; if (to < 0 || to >= draft.stages.length) return; [draft.stages[index], draft.stages[to]] = [draft.stages[to], draft.stages[index]]; open = open === index ? to : open; draw(); };
  const stageNode = (stage, index) => {
    const box = element('div', 'kind-stage');
    const top = element('div', 'kind-stage-top');
    top.append(input(stage.title, 'Название этапа', (value) => { stage.title = value; }), button('icon-button', '↑', () => move(index, -1), 'Выше'), button('icon-button', '↓', () => move(index, 1), 'Ниже'),
      button('icon-button', open === index ? '−' : '…', () => { open = open === index ? null : index; draw(); }, `Подробно: ${stage.title || 'этап'}`), button('icon-button', '×', () => { draft.stages.splice(index, 1); open = null; draw(); }, `Убрать этап ${stage.title}`));
    box.append(top);
    if (open === index) {
      const steps = Object.assign(element('textarea', 'details-input works-what-input'), { value: stage.steps.join('\n'), rows: 3, placeholder: 'По одной в строке' });
      steps.setAttribute('aria-label', 'Подзадачи этапа');
      steps.oninput = () => { stage.steps = steps.value.split('\n').map((line) => line.trim()).filter(Boolean); };
      const more = element('div', 'kind-stage-more');
      more.append(field('Для списков это', select(Object.entries(BASES), stage.base, 'Состояние', (value) => { stage.base = value; })), field('Кнопка дальше', input(stage.next, 'Например: Я на месте', (value) => { stage.next = value; })),
        field('Без чего не перейти', select([['', 'ничего не нужно'], ...Object.entries(NEEDS)], stage.need, 'Что нужно', (value) => { stage.need = value || undefined; })),
        field('Напомнить о начале', select(REMINDERS, stage.remind_min, 'Напоминание', (value) => { stage.remind_min = value === '' ? undefined : Number(value); })), field('Добавить подзадачи', steps));
      box.append(more);
    }
    return box;
  };
  const draw = () => {
    body.replaceChildren(field('Название', input(draft.title, 'Например: Выезд', (value) => { draft.title = value; })), element('p', 'picker-section', draft.stages.length ? 'Этапы по порядку' : 'Без этапов: сделать и закрыть'), ...draft.stages.map(stageNode));
    if (draft.stages.length < 12) body.append(button('link-button', '+ Этап', () => { draft.stages.push({ id: stageId(draft.stages.map((stage) => stage.id).concat(kind?.stages.map((stage) => stage.id) ?? [])), title: '', base: 'todo', steps: [] }); open = draft.stages.length - 1; draw(); [...body.querySelectorAll('.kind-stage-top input')].at(-1)?.focus(); }));
  };
  draw();
  const actions = element('div', 'done-card-actions');
  const submit = Object.assign(element('button', 'primary', 'Сохранить'), { type: 'submit' });
  actions.append(submit, button('link-button', 'Закрыть', close), ...(kind ? [button('link-button works-remove', 'Убрать вид', async () => { if (await deps.save(kind.id, { op: 'update', status: 'archived' })) { close(); deps.onSaved(); } })] : []));
  sheet.append(element('p', 'recipient-sheet-title', kind ? 'Вид задач' : 'Новый вид задач'), body, actions);
  sheet.onsubmit = async (event) => {
    event.preventDefault();
    const made = kindDraftChange(kind, draft);
    if (made.error) { deps.notify(made.error); return; }
    if (made.change && !await deps.save(kind?.id ?? crypto.randomUUID(), made.change)) return;
    close();
    deps.onSaved();
  };
}

// deps: { kinds() → all of them, save(id, change) → Promise<boolean>, notify(text), onSaved? }.
export function openKindsSheet(deps) {
  const { sheet, close } = openLayer('works-sheet', 'Виды задач', 'div');
  const list = element('div', 'works-types');
  const draw = () => {
    const kinds = deps.kinds();
    const edit = (kind) => editKind(kind, { ...deps, onSaved: () => { draw(); deps.onSaved?.(); } });
    const about = (kind) => kind.stages.map((stage) => stage.title).join(' → ') || 'без этапов';
    const archived = kinds.filter((kind) => kind.status === 'archived');
    list.replaceChildren(...activeKinds(kinds).map((kind) => { const node = button('recipient-sheet-row', '', () => edit(kind)); node.append(element('span', 'works-type-name', kind.title), element('span', 'works-params', about(kind))); return node; }), button('link-button', '+ Новый вид', () => edit(null)),
      ...(archived.length ? [element('p', 'picker-section', 'Можно взять')] : []),
      ...archived.map((kind) => { const node = button('recipient-sheet-row', '', async () => { if (await deps.save(kind.id, { op: 'update', status: 'active' })) draw(); }, `Взять вид «${kind.title}»`); node.append(element('span', 'works-type-name', `+ ${kind.title}`), element('span', 'works-params', about(kind))); return node; }));
  };
  draw();
  const actions = element('div', 'done-card-actions');
  actions.append(button('primary', 'Готово', close));
  sheet.append(element('p', 'recipient-sheet-title', 'Виды задач и их этапы'), list, actions);
}
