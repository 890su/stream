// The editor of the owner's own filter (CONCEPT.md §2.12, stage 4, 2026-12-02, after Doit.im's «Custom Filter»): a title, what
// to show (the base view), the conditions «поле — есть / нет — значение» with «+ Условие», a grouping, an order and a live
// count of the tasks that fit. Nothing is written until «Сохранить»; `filterDraft` / `draftChange` are pure (tested in node).
// Like the task editor (taskeditor.js) it is the whole screen on a phone and a dialog of 640 px on a wide one.
import { backStack } from './backclose.js';
import { GROUPINGS } from './tasklist.js';
import { SORTS } from './grouping.js';
import { WHEN, WHOSE } from './viewstate.js';
import { FIELD_DEFS, OPS, NO_VALUE, fieldDef, optionsOf, blankCondition, cleanConditions, describeCondition } from './userfilters.js';

// The «Показывать» choices: the states a filter can start from.
const SHOW = [['all', 'Все открытые'], ['any', 'Любые, и закрытые'], ['done', 'Законченные'], ['cancelled', 'Отменённые'], ['trash', 'Корзина']];

// The draft of a filter: what the window edits. A new one starts from all open tasks I take part in.
export const filterDraft = (filter) => ({
  title: filter?.title ?? '', base: { when: filter?.base?.when ?? 'all', whose: filter?.base?.whose ?? 'all', box: filter?.base?.box ?? null, where: { ...(filter?.base?.where ?? {}) } },
  match: filter?.any?.length && !filter?.all?.length ? 'any' : 'all', conditions: JSON.parse(JSON.stringify(filter?.any?.length && !filter?.all?.length ? filter.any : filter?.all ?? [])),
  group: filter?.group ?? null, order: filter?.order ?? null,
});

// The data of the filter a draft makes: only the finished conditions, in `all` or `any`.
export function draftData(draft) {
  const list = cleanConditions(draft.conditions);
  return { title: draft.title.trim() || 'Мой фильтр', base: draft.base, all: draft.match === 'all' ? list : [], any: draft.match === 'any' ? list : [], group: draft.group, order: draft.order };
}

// The change that saves a draft over the filter it came from: only what differs (everything for a new one).
export function draftChange(filter, draft) {
  const next = draftData(draft);
  if (!filter) return { op: 'create', status: 'active', ...next };
  const change = {};
  for (const key of Object.keys(next)) if (JSON.stringify(next[key]) !== JSON.stringify(filter[key] ?? (key === 'all' || key === 'any' ? [] : null))) change[key] = next[key];
  return Object.keys(change).length ? { op: 'update', ...change } : {};
}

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

function select(options, value, onChange, label) {
  const node = element('select', 'te-select');
  node.setAttribute('aria-label', label);
  for (const [id, title] of options) node.append(Object.assign(document.createElement('option'), { value: String(id), textContent: title, selected: String(id) === String(value) }));
  node.onchange = () => onChange(node.value);
  return node;
}

let closeOpen = null; // one window at a time

// deps: { env() → { projects, contexts, goals, counterparties, people, tags }, count(data) → number, save(change) → Promise,
//   archive() → Promise | null }. → close().
export function openFilterEditor(filter, deps) {
  closeOpen?.();
  const draft = filterDraft(filter);
  const backdrop = element('div', 'te-backdrop');
  const dialog = element('div', 'task-editor filter-editor');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', filter ? 'Изменить фильтр' : 'Новый фильтр');
  let release = null;
  const close = () => {
    if (!dialog.isConnected) return;
    backdrop.remove();
    dialog.remove();
    release?.();
    closeOpen = null;
  };
  const title = Object.assign(document.createElement('input'), { type: 'text', className: 'te-title', value: draft.title, maxLength: 60, placeholder: 'Название фильтра', enterKeyHint: 'done' });
  title.setAttribute('aria-label', 'Название фильтра');
  title.oninput = () => { draft.title = title.value; };
  const body = element('div', 'fe-body');
  const count = element('p', 'fe-count');
  const refreshCount = () => { count.textContent = `Подходит задач: ${deps.count(draftData(draft))}`; };

  function valueControl(condition, def, env) {
    const options = optionsOf(def, env);
    if (def.kind === 'text') {
      const input = Object.assign(document.createElement('input'), { type: 'text', className: 'te-input fe-text', value: condition.value ?? '', placeholder: 'слово или слова', maxLength: 80 });
      input.setAttribute('aria-label', 'Текст');
      input.oninput = () => { condition.value = input.value.trim().split(/\s+/).filter(Boolean); refreshCount(); };
      input.value = Array.isArray(condition.value) ? condition.value.join(' ') : condition.value ?? '';
      return input;
    }
    if (def.kind === 'enum') {
      const wrap = element('div', 'fe-chips');
      const chosen = new Set((condition.value ?? []).map(String));
      for (const option of options) {
        const chip = button(`te-box fe-chip${chosen.has(String(option.id)) ? ' on' : ''}`, option.title, () => {
          if (chosen.has(String(option.id))) chosen.delete(String(option.id)); else chosen.add(String(option.id));
          condition.value = options.filter((item) => chosen.has(String(item.id))).map((item) => (typeof item.id === 'number' ? item.id : String(item.id)));
          chip.classList.toggle('on', chosen.has(String(option.id)));
          chip.setAttribute('aria-pressed', String(chosen.has(String(option.id))));
          refreshCount();
        });
        chip.setAttribute('aria-pressed', String(chosen.has(String(option.id))));
        wrap.append(chip);
      }
      return wrap;
    }
    const node = select([['', def.kind === 'range' ? 'Выберите промежуток' : 'Выберите'], ...options.map((item) => [item.id, item.title])], condition.value ?? '', (value) => { condition.value = value || null; refreshCount(); }, def.title);
    return node;
  }

  function conditionRow(condition, index) {
    const env = deps.env();
    const def = fieldDef(condition.field) ?? FIELD_DEFS[0];
    const row = element('div', 'fe-cond');
    const head = element('div', 'fe-cond-head');
    head.append(
      select(FIELD_DEFS.map((item) => [item.id, item.title]), def.id, (id) => { draft.conditions[index] = blankCondition(id); draw(); }, 'Поле'),
      select(def.ops.map((op) => [op, OPS[op]]), condition.op, (op) => { condition.op = op; if (NO_VALUE.has(op)) delete condition.value; else if (condition.value === undefined) condition.value = def.kind === 'enum' ? [] : null; draw(); }, 'Условие'),
      button('fe-remove', '×', () => { draft.conditions.splice(index, 1); draw(); }, 'Убрать условие'));
    row.append(head);
    if (!NO_VALUE.has(condition.op)) row.append(valueControl(condition, def, env));
    return row;
  }

  function draw() {
    const showing = SHOW.some(([id]) => id === draft.base.when) ? draft.base.when : 'all';
    const kept = draft.base.box || Object.values(draft.base.where).some(Boolean);
    const nodes = [element('h3', 'fe-head', 'Показывать')];
    const show = element('div', 'fe-pair');
    show.append(select(SHOW, showing, (value) => { draft.base.when = value; refreshCount(); }, 'Какие задачи'),
      select(WHOSE.map((item) => [item.id, item.title]), draft.base.whose, (value) => { draft.base.whose = value; refreshCount(); }, 'Чьи задачи'));
    nodes.push(show);
    if (kept) nodes.push(button('fe-kept', 'Основа сохранена из прежнего вида · убрать', () => { draft.base.box = null; draft.base.where = {}; draw(); }));
    nodes.push(element('h3', 'fe-head', 'Условия'));
    if (draft.conditions.length > 1) nodes.push(select([['all', 'Должны выполняться все'], ['any', 'Достаточно любого']], draft.match, (value) => { draft.match = value; refreshCount(); }, 'Сочетание условий'));
    draft.conditions.forEach((condition, index) => nodes.push(conditionRow(condition, index)));
    nodes.push(button('fe-add', '+ Условие', () => { draft.conditions.push(blankCondition('due_day')); draw(); }));
    nodes.push(element('h3', 'fe-head', 'Список'));
    const lists = element('div', 'fe-pair');
    lists.append(select([['', 'Группы: как у списка'], ...Object.entries(GROUPINGS).filter(([id]) => id !== 'due').map(([id, label]) => [id, label])], draft.group ?? '', (value) => { draft.group = value || null; }, 'Группировка'),
      select(Object.entries(SORTS), draft.order ?? 'manual', (value) => { draft.order = value === 'manual' ? null : value; refreshCount(); }, 'Порядок'));
    nodes.push(lists, count);
    body.replaceChildren(...nodes);
    refreshCount();
  }

  const save = async () => {
    const change = draftChange(filter, draft);
    close();
    if (Object.keys(change).length) await deps.save(change);
  };
  const foot = element('div', 'te-foot');
  if (filter && deps.archive) foot.append(button('te-cancel fe-archive', 'В архив', async () => { close(); await deps.archive(); }));
  foot.append(button('te-cancel', 'Отмена', close), button('te-save', 'Сохранить', save));
  const scroll = element('div', 'te-scroll');
  scroll.append(title, body);
  dialog.append(scroll, foot);
  draw();
  backdrop.onclick = close;
  dialog.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  document.body.append(backdrop, dialog);
  release = backStack?.opened(close) ?? null;
  closeOpen = close;
  if (!filter) title.focus();
  return close;
}

export { describeCondition };
