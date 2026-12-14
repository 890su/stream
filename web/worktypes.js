// The types of work lines in a window (CONCEPT.md §2.14, owner 2026-12-14: «к каждой записи свой тип и набор параметров»): the list, and
// one type — its name, what it means, the unit, «в акт», its parameters of any kind. `typeChange` and `paramId` are pure (tested in
// node). Removing a type archives it: lines already written keep it.
import { element, button } from './worksview.js';
import { checkbox, field, openLayer, unitTitle } from './worksheet.js';
import { PARAM_KINDS, ROLES, activeTypes } from './works.js';

// A key for an own parameter that the type does not have yet.
export function paramId(taken) {
  for (let n = 1; ; n += 1) if (!taken.includes(`p${n}`)) return `p${n}`;
}

const oneLine = (text) => String(text ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);

// { change } — the event data of a draft against its type (null type — a new one; null change — nothing to save), or { error }.
export function typeChange(type, draft) {
  const title = oneLine(draft.title);
  if (!title) return { error: 'Назовите вид' };
  const line = draft.role === 'line';
  const params = draft.params.map((param) => ({ id: param.id, title: oneLine(param.title), kind: param.kind })).filter((param) => param.title);
  const next = { title, role: draft.role, unit: line ? draft.unit || null : null, act: line && Boolean(draft.act), params };
  if (!type) return { change: { op: 'create', status: 'active', ...next } };
  const change = Object.fromEntries(Object.entries(next).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(type[key] ?? null)));
  return { change: Object.keys(change).length ? { op: 'update', ...change } : null };
}

function picker(options, value, label, onChange) {
  const node = element('select', 'te-select');
  node.setAttribute('aria-label', label);
  for (const [id, title] of options) node.append(Object.assign(document.createElement('option'), { value: id, textContent: title, selected: id === value }));
  node.onchange = () => onChange(node.value);
  return node;
}

function actionsRow(close, extra = []) {
  const actions = element('div', 'done-card-actions');
  const submit = element('button', 'primary', 'Сохранить');
  submit.type = 'submit';
  actions.append(submit, button('link-button', 'Закрыть', close), ...extra);
  return actions;
}

function editType(type, deps) {
  const { sheet, close } = openLayer('works-sheet', type ? `Вид «${type.title}»` : 'Новый вид работ');
  const draft = { title: type?.title ?? '', role: type?.role ?? 'line', unit: type?.unit ?? '', act: type?.act ?? true, params: (type?.params ?? []).map((param) => ({ ...param })) };
  const done = async (id, change) => { if (!await deps.save(id, change)) return; close(); deps.onSaved(); };
  const body = element('div', 'works-type-form');
  const paramRow = (param, index) => {
    const line = element('div', 'works-param');
    const name = Object.assign(element('input', 'details-input'), { type: 'text', value: param.title, maxLength: 40, placeholder: 'Название параметра' });
    name.setAttribute('aria-label', 'Название параметра');
    name.oninput = () => { param.title = name.value; };
    line.append(name, picker(Object.entries(PARAM_KINDS), param.kind, 'Что в параметре', (value) => { param.kind = value; }),
      button('icon-button', '×', () => { draft.params.splice(index, 1); draw(); }, `Убрать параметр «${param.title}»`));
    return line;
  };
  const draw = () => {
    const title = Object.assign(element('input', 'details-input works-type-title'), { type: 'text', value: draft.title, maxLength: 40, placeholder: 'Например: Аренда техники' });
    title.oninput = () => { draft.title = title.value; };
    const nodes = [field('Название', title), field('Что это', picker(Object.entries(ROLES), draft.role, 'Что это', (value) => { draft.role = value; draw(); }))];
    if (draft.role === 'line') {
      const units = [...new Set([...deps.units, draft.unit])].filter(Boolean);
      const act = Object.assign(document.createElement('input'), { type: 'checkbox', checked: draft.act });
      act.onchange = () => { draft.act = act.checked; };
      nodes.push(field('Единица', picker([['', 'без единицы'], ...units.map((unit) => [unit, unitTitle(unit)])], draft.unit, 'Единица', (value) => { draft.unit = value; })), checkbox('Обычно выставляю в акт', act));
    }
    nodes.push(element('p', 'picker-section', 'Свои параметры'), ...draft.params.map(paramRow));
    if (draft.params.length < 20) nodes.push(button('link-button works-param-add', '+ Параметр', () => {
      draft.params.push({ id: paramId([...draft.params, ...(type?.params ?? [])].map((param) => param.id)), title: '', kind: 'text' });
      draw();
      [...body.querySelectorAll('.works-param input')].at(-1)?.focus();
    }));
    body.replaceChildren(...nodes);
  };
  draw();
  sheet.append(element('p', 'recipient-sheet-title', type ? 'Вид работ' : 'Новый вид работ'), body,
    actionsRow(close, type ? [button('link-button works-remove', 'Убрать вид', () => done(type.id, { op: 'update', status: 'archived' }))] : []));
  sheet.onsubmit = async (event) => {
    event.preventDefault();
    const made = typeChange(type, draft);
    if (made.error) { deps.notify(made.error); return; }
    if (made.change) await done(type?.id ?? crypto.randomUUID(), made.change);
    else close();
  };
  if (!type) body.querySelector('.works-type-title')?.focus();
}

// deps: { types() → all types, units, save(id, change) → Promise<boolean>, notify(text) }.
export function openTypesSheet(deps) {
  const { sheet, close } = openLayer('works-sheet', 'Виды работ', 'div');
  const list = element('div', 'works-types');
  const draw = () => {
    const types = deps.types();
    const edit = (type) => editType(type, { ...deps, onSaved: draw });
    const row = (type) => {
      const node = button('recipient-sheet-row', '', () => edit(type));
      const about = [type.role === 'line' ? type.unit && unitTitle(type.unit) : ROLES[type.role], type.act && 'в акт', ...type.params.map((param) => param.title)].filter(Boolean);
      node.append(element('span', 'works-type-name', type.title), element('span', 'works-params', about.join(' · ')));
      return node;
    };
    const archived = types.filter((type) => type.status === 'archived');
    list.replaceChildren(...activeTypes(types).map(row), button('link-button', '+ Новый вид', () => edit(null)),
      ...(archived.length ? [element('p', 'picker-section', 'Убранные')] : []),
      ...archived.map((type) => button('link-button', `Вернуть «${type.title}»`, async () => { if (await deps.save(type.id, { op: 'update', status: 'active' })) draw(); })));
  };
  draw();
  const actions = element('div', 'done-card-actions');
  actions.append(button('primary', 'Готово', close));
  sheet.append(element('p', 'recipient-sheet-title', 'Виды работ и их параметры'), list, actions);
}
