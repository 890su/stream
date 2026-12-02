// The task editor — Doit.im's «Edit» window (owner, 2026-12-02: «сделай максимально близко»): the title and the description
// on top; then Начало and Срок (a picker under the row: boxes, a month calendar, a time box, OK), the priority, the
// project, the context and the tags, the repeat, and «Поручить»; «Отмена» and «Сохранить» at the foot. Nothing is written
// until «Сохранить»: one `update` with only what changed (`editChange`, pure and tested in node). On a phone it fills the
// screen, on a wide one it is a dialog of 640 px.
import { backStack } from './backclose.js';
import { PRIORITIES } from './taskfold.js';
import { contextList } from './contexts.js';
import { startPanel, duePanel, startWords, dueWords } from './editorwhen.js';
import { fieldRow, dropRow, suggestRow } from './editorrows.js';

const SHORT = { day: 'дн.', week: 'нед.', month: 'мес.', year: 'г.' };
const MODES = [['day', 'Ежедневно'], ['week', 'Еженедельно'], ['month', 'Ежемесячно'], ['year', 'Ежегодно']];

// The draft of a task: what the window edits.
export const draftOf = (task) => ({ title: task.title, note: task.note ?? '', startChange: {}, due: task.due ?? null, priority: task.priority ?? 0,
  project: task.project ?? null, section: task.section ?? null, context: task.context ?? null, tags: [...(task.tags ?? [])], repeat: task.repeat ?? null, executor: task.roles?.executors?.[0] ?? 'me' });

// The one `update` a draft makes against its task: only what changed (empty — nothing to save). The title is never empty.
export function editChange(task, draft) {
  const change = {};
  const title = String(draft.title ?? '').trim();
  if (title && title !== task.title) change.title = title;
  const note = String(draft.note ?? '').trim();
  if (note !== (task.note ?? '')) change.note = note;
  Object.assign(change, draft.startChange ?? {});
  if ((draft.due ?? null) !== (task.due ?? null)) change.due = draft.due ?? null;
  if (draft.priority !== (task.priority ?? 0)) change.priority = draft.priority;
  if (draft.project !== (task.project ?? null)) { change.project = draft.project; change.section = draft.section ?? null; }
  else if ((draft.section ?? null) !== (task.section ?? null)) change.section = draft.section ?? null;
  if (draft.context !== (task.context ?? null)) change.context = draft.context;
  const own = task.tags ?? [];
  const added = draft.tags.filter((tag) => !own.includes(tag));
  const removed = own.filter((tag) => !draft.tags.includes(tag));
  if (added.length) change.tags_add = added;
  if (removed.length) change.tags_remove = removed;
  if (JSON.stringify(draft.repeat ?? null) !== JSON.stringify(task.repeat ?? null)) change.repeat = draft.repeat ?? null;
  if (draft.executor !== (task.roles?.executors?.[0] ?? 'me')) change.roles = { executors: [draft.executor ?? 'me'] };
  return change;
}

export const repeatWords = (repeat) => (!repeat ? '' : repeat.n === 1 ? MODES.find(([id]) => id === repeat.every)?.[1] ?? 'Повтор' : `Каждые ${repeat.n} ${SHORT[repeat.every] ?? ''}`.trim());

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  return node;
}

let closeOpen = null; // one window at a time

// deps: { now, projects, contexts, knownTags, assignOptions() → [{ party, title, sub }], nameOf(party), newContext(title) → Promise<id|null>,
//   save(change) → Promise }. → close().
export function openTaskEditor(task, deps) {
  closeOpen?.();
  const now = deps.now ?? new Date();
  const draft = draftOf(task);
  const backdrop = element('div', 'te-backdrop');
  const dialog = element('div', 'task-editor');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Изменить задачу');
  let release = null;
  let open = null; // the picker under a row: 'start' | 'due' | 'repeat'
  const close = () => {
    if (!dialog.isConnected) return;
    backdrop.remove();
    dialog.remove();
    release?.();
    closeOpen = null;
  };

  const title = Object.assign(document.createElement('input'), { type: 'text', className: 'te-title', value: draft.title, maxLength: 200, enterKeyHint: 'done' });
  title.setAttribute('aria-label', 'Название');
  title.oninput = () => { draft.title = title.value; };
  const note = Object.assign(document.createElement('textarea'), { className: 'te-desc', value: draft.note, maxLength: 1000, rows: 3, placeholder: 'Описание' });
  note.setAttribute('aria-label', 'Описание');
  note.oninput = () => { draft.note = note.value; };
  const groups = element('div', 'te-groups');
  const toggle = (key) => { open = open === key ? null : key; draw(); };

  function when() {
    const view = { ...task, ...draft.startChange };
    const words = startWords(view, now);
    const start = element('button', 'te-value te-start');
    start.type = 'button';
    start.onclick = () => toggle('start');
    start.append(element('span', `te-start-word${words.set ? '' : ' empty'}`, words.title), ...(words.date ? [element('span', 'te-start-date', words.date)] : []));
    const nodes = [fieldRow('clock', start)];
    if (open === 'start') nodes.push(startPanel(view, { now, onPick: (change) => { draft.startChange = { ...draft.startChange, ...change }; open = null; draw(); } }));
    const due = button(`te-value${draft.due ? '' : ' empty'}`, dueWords(draft.due) || 'Срок', () => toggle('due'));
    const dueRow = fieldRow('flag', due, { onClear: draft.due ? () => { draft.due = null; draw(); } : null, clearLabel: 'Убрать срок' });
    dueRow.classList.add('te-due-row');
    nodes.push(dueRow);
    if (open === 'due') nodes.push(duePanel(draft.due, { now, onPick: (value) => { draft.due = value; open = null; draw(); } }));
    return nodes;
  }

  function fields() {
    const nodes = [];
    nodes.push(dropRow('flag', { placeholder: PRIORITIES[0], current: PRIORITIES[draft.priority], className: `te-prio te-prio-${draft.priority}`,
      items: PRIORITIES.map((label, id) => ({ id, label, on: id === draft.priority, className: `te-prio-${id}` })), onPick: (id) => { draft.priority = id; draw(); } }));
    const project = deps.projects.find((item) => item.id === draft.project);
    nodes.push(fieldRow('folder', suggestRow('folder', { placeholder: 'Проект', chips: project ? [{ text: project.title }] : [],
      options: () => deps.projects.filter((item) => ['active', 'paused'].includes(item.status)).map((item) => ({ id: item.id, title: item.title })),
      onPick: (option) => { draft.project = option.id; draft.section = null; draw(); } }), { onClear: project ? () => { draft.project = null; draft.section = null; draw(); } : null, clearLabel: 'Без проекта' }));
    const sections = project?.sections ?? [];
    if (sections.length) nodes.push(dropRow('list', { placeholder: 'Раздел', current: sections.find((item) => item.id === draft.section)?.title ?? '',
      items: [{ id: null, label: 'Без раздела', on: !draft.section }, ...sections.map((item) => ({ id: item.id, label: item.title, on: item.id === draft.section }))], onPick: (id) => { draft.section = id; draw(); } }));
    const context = deps.contexts.find((item) => item.id === draft.context);
    nodes.push(fieldRow('pin', suggestRow('pin', { placeholder: 'Контекст', chips: context ? [{ text: context.title }] : [],
      options: () => contextList(deps.contexts).map((item) => ({ id: item.id, title: item.title })),
      onPick: (option) => { draft.context = option.id; draw(); },
      onCreate: deps.newContext ? async (text) => { const id = await deps.newContext(text); if (id) { draft.context = id; draw(); } } : null }),
    { onClear: context ? () => { draft.context = null; draw(); } : null, clearLabel: 'Без контекста' }));
    nodes.push(fieldRow('tag', suggestRow('tag', { placeholder: 'Метки', multi: true, full: draft.tags.length >= 5,
      chips: draft.tags.map((tag) => ({ text: `&${tag}`, onRemove: () => { draft.tags = draft.tags.filter((item) => item !== tag); draw(); } })),
      options: () => [...new Set(deps.knownTags)].filter((tag) => !draft.tags.includes(tag)).map((tag) => ({ id: tag, title: tag })),
      onPick: (option) => { draft.tags = [...draft.tags, option.id]; draw(); },
      onCreate: (text) => { const tag = text.replace(/^[&#]/, '').slice(0, 30); if (tag && !draft.tags.includes(tag)) { draft.tags = [...draft.tags, tag]; draw(); } } })));
    return nodes;
  }

  function repeat() {
    const value = button(`te-value${draft.repeat ? '' : ' empty'}`, repeatWords(draft.repeat) || 'Повтор', () => toggle('repeat'));
    const nodes = [fieldRow('repeat', value, { onClear: draft.repeat ? () => { draft.repeat = null; draw(); } : null, clearLabel: 'Без повтора' })];
    if (open !== 'repeat') return nodes;
    const panel = element('div', 'te-panel te-repeat');
    const mode = element('select', 'te-select');
    mode.setAttribute('aria-label', 'Режим повтора');
    for (const [id, label] of MODES) mode.append(Object.assign(document.createElement('option'), { value: id, textContent: label, selected: (draft.repeat?.every ?? 'day') === id }));
    const every = Object.assign(document.createElement('input'), { type: 'number', min: 1, max: 99, value: String(draft.repeat?.n ?? 1), className: 'te-every', inputMode: 'numeric' });
    every.setAttribute('aria-label', 'Каждые');
    const unit = element('span', 'te-unit', SHORT[mode.value]);
    mode.onchange = () => { unit.textContent = SHORT[mode.value]; };
    const line = (label, ...items) => { const row = element('div', 'te-repeat-row'); row.append(element('span', 'te-repeat-label', label), ...items); return row; };
    panel.append(line('Режим', mode), line('Частота', element('span', '', 'Каждые'), every, unit),
      button('te-ok', 'OK', () => { draft.repeat = { every: mode.value, n: Math.max(1, Math.min(99, Number(every.value) || 1)) }; open = null; draw(); }));
    nodes.push(panel);
    return nodes;
  }

  function assign() {
    const named = draft.executor && draft.executor !== 'me' ? deps.nameOf(draft.executor) : null;
    return [fieldRow('person', suggestRow('person', { placeholder: 'Поручить', chips: named ? [{ text: named }] : [],
      options: () => deps.assignOptions().map((item) => ({ id: item.party, title: item.title, sub: item.sub })),
      onPick: (option) => { draft.executor = option.id; draw(); } }), { onClear: named ? () => { draft.executor = 'me'; draw(); } : null, clearLabel: 'Не поручать' })];
  }

  function draw() {
    const part = (...nodes) => { const group = element('div', 'te-group'); group.append(...nodes.flat()); return group; };
    groups.replaceChildren(part(when()), part(fields()), part(repeat()), part(assign()));
  }

  const save = async () => {
    const change = editChange(task, draft);
    close();
    if (Object.keys(change).length) await deps.save({ op: 'update', ...change });
  };
  const foot = element('div', 'te-foot');
  foot.append(button('te-cancel', 'Отмена', close), button('te-save', 'Сохранить', save));
  const scroll = element('div', 'te-scroll');
  scroll.append(title, note, groups);
  dialog.append(scroll, foot);
  draw();
  backdrop.onclick = close;
  dialog.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  document.body.append(backdrop, dialog);
  release = backStack?.opened(close) ?? null;
  closeOpen = close;
  return close;
}

