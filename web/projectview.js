// One project in the «Задачи» view (CONCEPT.md §2.11): the next action warning, the settings (drawn by projectsettings.js), and a head
// per section with «+» to add a task right there. The project's own sections come from
// projects.js; every change goes through `actions` (feed → app: saving project and task changes).
import { KINDS, PROJECT_STATUSES, SOURCE_TITLES, projectSections, isInactive, parentChoices } from './projects.js';
import { localDay } from './boxes.js';
import { membersBlock } from './projectmembers.js';
import { accountTitle, accountKeys } from './tgbubble.js';
import { isOpen } from './taskfold.js';
import { handlerBlock } from './orderline.js';

export { projectSections };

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

const line = (text, max) => text.replace(/\s+/g, ' ').trim().slice(0, max);

// An inline one-line form: `onSubmit(text)`; Escape or an empty submit closes it.
// `keep` — adding in a row (the board, after Trello): Enter saves and leaves the field empty for the next one; Esc,
// «Готово» on an empty field or leaving an empty field closes it; `onClose()` — it closed.
export function inlineForm(placeholder, onSubmit, { value = '', max = 200, keep = false, onClose = null } = {}) {
  const form = element('form', 'project-form');
  const input = Object.assign(document.createElement('input'), { value, placeholder, maxLength: max, enterKeyHint: keep ? 'enter' : 'done' });
  input.setAttribute('aria-label', placeholder);
  const close = () => { if (!form.isConnected) return; form.remove(); onClose?.(); };
  form.append(input, button('link-button', 'Готово', () => (keep && !line(input.value, max) ? close() : form.requestSubmit())));
  form.onsubmit = (event) => {
    event.preventDefault();
    const text = line(input.value, max);
    if (keep && text) { input.value = ''; onSubmit(text); requestAnimationFrame(() => input.focus()); return; }
    close();
    if (text) onSubmit(text);
  };
  input.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  if (keep) input.addEventListener('blur', () => setTimeout(() => { if (!line(input.value, max) && !form.contains(document.activeElement)) close(); }, 150));
  requestAnimationFrame(() => input.focus());
  return form;
}

const dayWord = (day) => day.split('-').reverse().join('.');

// A labelled date field with «×» to clear it: `onChange('YYYY-MM-DD' | null)`.
export function dateField(label, value, onChange) {
  const box = element('div', 'project-date');
  const input = Object.assign(document.createElement('input'), { type: 'date', value: value ?? '' });
  input.setAttribute('aria-label', label);
  input.onchange = () => onChange(input.value || null);
  box.append(element('span', 'picker-section', label), input);
  if (value) box.append(button('icon-button', '×', () => onChange(null), `Убрать: ${label}`));
  return box;
}

// Where the project stands in words: active, not begun yet (a start ahead, someday), or its own status.
export function projectState(project, today = localDay(new Date())) {
  if (isInactive(project, today)) return project.someday ? 'неактивен · когда-нибудь' : `неактивен до ${dayWord(project.start)}`;
  return PROJECT_STATUSES[project.status] ?? project.status;
}

// actions: { saveProject(change), addTask(title, section, extra — e.g. { order } for a task on top of a board column), leave(), goals() [{ id, title }], contexts() [{ id, title }], bots() — order bots (orderline.js) }
// What the work field keeps of a project (owner, 2026-12-24: «в рабочем поле только нужная в текущей работе информация»): its name,
// place, views and settings are in the top bar (projecthead.js, projectsettings.js); here only «Нет следующего шага» when it is so.
export function projectWarn(project, tasks, actions) {
  // A goal needs a next step: say so when the «next» section is empty (CONCEPT.md §2.11).
  const next = project.sections.find((section) => section.role === 'next');
  if (!(project.kind === 'goal' && project.status === 'active' && next && !tasks.some((task) => task.section === next.id && isOpen(task)))) return null;
  const warn = element('div', 'project-warn');
  warn.append(element('span', '', `Нет следующего шага. Добавьте его в «${next.title}» или перенесите туда задачу.`),
    button('link-button', '+ Шаг', () => warn.append(inlineForm('Следующий шаг', (title) => actions.addTask(title, next.id)))));
  return warn;
}

// The settings of a project (the former «Изменить»), drawn into `host` (projectsettings.js): its forms open inside it.
export function projectEditNodes(project, actions, host) {
  const chips = (values, current, key) => {
    const row = element('div', 'chips');
    for (const [value, title] of Object.entries(values)) {
      const chip = button(`chip ${value === current ? 'on' : 'suggest'}`, title, () => actions.saveProject({ [key]: value }));
      chip.setAttribute('aria-pressed', String(value === current));
      row.append(chip);
    }
    return row;
  };
  const labelled = (heading, node) => { const box = element('div', 'project-field'); box.append(element('p', 'picker-section', heading), node); return box; };
  const name = element('div', 'project-field project-name');
  name.append(element('p', 'picker-section', 'Название'), button('project-name-text', project.title, () => name.append(inlineForm('Название проекта', (title) => actions.saveProject({ title }), { value: project.title, max: 120 })), 'Переименовать проект'));
  const nodes = [name];
  // A project inside another (owner, 2026-12-24: sites under «Сайты»): where it lies, and a new one inside it. Its tasks go with it.
  if (actions.projects) nodes.push(parentBlock(project, actions));
  // People of the tasks app the project is open to (project app stage 2, projectmembers.js).
  if (actions.appPeople) nodes.push(membersBlock(project, actions));
  nodes.push(labelled('Вид проекта', chips(KINDS, project.kind, 'kind')), labelled('Статус', chips(PROJECT_STATUSES, project.status, 'status')),
    scopeBlock(project, actions), ...beginBlock(project, actions), sourcesBlock(project, actions),
    ...[handlerBlock(project, actions.bots?.(), (handler) => actions.saveProject({ handler }))].filter(Boolean));
  const sections = element('div', 'project-field');
  sections.append(element('p', 'picker-section', 'Разделы'), element('p', 'details-meta', project.sections.map((section) => section.title).join(' · ') || 'Нет'),
    button('link-button', '+ Раздел', () => sections.append(inlineForm('Название раздела', (title) => actions.saveProject({ sections: [...project.sections, { id: crypto.randomUUID().slice(0, 8), title: line(title, 60) }] }), { max: 60 }))));
  nodes.push(sections);
  if (actions.addSubproject) {
    const sub = element('div', 'project-field project-sub');
    sub.append(element('p', 'picker-section', 'Подпроекты'), button('link-button', '+ Подпроект', () => sub.append(inlineForm('Название подпроекта', (title) => actions.addSubproject(title), { max: 120 }))));
    nodes.push(sub);
  }
  if (actions.toTask) nodes.push(button('link-button project-to-task', 'Свернуть в задачу', actions.toTask));
  host.append(...nodes);
  return host;
}

// «Внутри проекта»: the top, or any project but itself and those inside it.
function parentBlock(project, actions) {
  const row = element('div', 'chips project-parent');
  row.append(element('span', 'picker-section', 'Внутри проекта'));
  const choices = [{ id: null, title: 'Отдельно' }, ...parentChoices(actions.projects(), project.id).sort((a, b) => a.title.localeCompare(b.title, 'ru'))];
  for (const item of choices) {
    const on = (project.parent ?? null) === item.id;
    const chip = button(`chip ${on ? 'on' : 'suggest'}`, item.title, () => { if (!on) actions.saveProject({ parent: item.id }); });
    chip.setAttribute('aria-pressed', String(on));
    row.append(chip);
  }
  return row;
}

// The goal, the start («активный» from that day; before it the project is inactive), someday, the due and the context
// new tasks get (CONCEPT.md §2.12, stage 3).
function beginBlock(project, actions) {
  const pick = (heading, items, current, key, none) => {
    const row = element('div', 'chips');
    row.append(element('span', 'picker-section', heading));
    for (const item of [{ id: null, title: none }, ...items]) {
      const chip = button(`chip ${(current ?? null) === item.id ? 'on' : 'suggest'}`, item.title, () => actions.saveProject({ [key]: item.id }));
      chip.setAttribute('aria-pressed', String((current ?? null) === item.id));
      row.append(chip);
    }
    return row;
  };
  const goals = actions.goals?.() ?? [];
  const contexts = actions.contexts?.() ?? [];
  const someday = button(`chip ${project.someday ? 'on' : 'suggest'}`, 'Когда-нибудь', () => actions.saveProject({ someday: !project.someday, ...(project.someday ? {} : { start: null }) }));
  someday.setAttribute('aria-pressed', String(Boolean(project.someday)));
  return [goals.length || project.goal ? pick('Цель', goals, project.goal, 'goal', 'Без цели') : null,
    dateField('Начало проекта', project.start, (start) => actions.saveProject({ start, ...(start ? { someday: false } : {}) })), someday,
    dateField('Срок проекта', project.due, (due) => actions.saveProject({ due })),
    actions.kinds ? pick('Вид задач проекта', actions.kinds(), project.task_kind, 'task_kind', 'Обычные дела') : null,
    contexts.length ? pick('Контекст новых задач', contexts, project.context, 'context', 'Без контекста') : null].filter(Boolean);
}

// «Что сюда относится»: the project's scope in the owner's words — the triage puts a task here only when it fits
// (owner, 2026-11-20).
function scopeBlock(project, actions) {
  const box = element('div', 'project-scope');
  box.append(element('p', 'picker-section', 'Что сюда относится'),
    element('p', project.scope ? 'details-meta' : 'details-meta muted', project.scope || 'Не описано — разбор положит сюда только явные дела проекта'),
    button('link-button', project.scope ? 'Изменить описание' : 'Описать', () => box.append(inlineForm('Что относится к проекту', (scope) => actions.saveProject({ scope: scope.slice(0, 500) }), { value: project.scope ?? '', max: 500 }))));
  return box;
}

// Sources as a hint to the triage: their tasks may go here, only when they fit «Что сюда относится» (CONCEPT.md §2.11).
function sourcesBlock(project, actions) {
  const box = element('div', 'project-sources');
  box.append(element('p', 'picker-section', 'Откуда обычно дела проекта — подсказка разбору'));
  const row = element('div', 'chips');
  const sources = { ...Object.fromEntries(accountKeys().map((account) => [`tg:${account}`, accountTitle(account)])), ...SOURCE_TITLES };
  const on = new Set(project.sources ?? []);
  for (const [key, title] of Object.entries(sources)) {
    const chip = button(`chip ${on.has(key) ? 'on' : 'suggest'}`, title, () => actions.saveProject({ sources: on.has(key) ? [...on].filter((item) => item !== key) : [...on, key] }));
    chip.setAttribute('aria-pressed', String(on.has(key)));
    row.append(chip);
  }
  box.append(row);
  return box;
}

// A section head: title and count, «+» adds a task in it; a section can be renamed or removed in place.
export function projectSectionHead(section, project, actions) {
  const head = element('div', `task-section project-section${section.role ? ` ${section.role}` : ''}`);
  head.append(element('span', 'task-section-title', section.title), element('span', 'task-section-count', String(section.tasks.length)));
  if (!actions) return head; // a project nothing may be done to here (a member's without adding, project app)
  const tools = element('span', 'project-section-tools');
  tools.append(button('icon-button', '+', () => head.after(inlineForm(`Задача в «${section.title}»`, (title) => actions.addTask(title, section.id === 'loose' ? null : section.id))), `Задача в «${section.title}»`));
  if (section.id !== 'loose') {
    tools.append(button('icon-button', '✎', () => head.after(inlineForm('Название раздела', (title) => actions.saveProject({ sections: project.sections.map((item) => (item.id === section.id ? { ...item, title: line(title, 60) } : item)) }), { value: section.title, max: 60 })), `Переименовать «${section.title}»`));
    if (!section.tasks.length) tools.append(button('icon-button', '−', () => actions.saveProject({ sections: project.sections.filter((item) => item.id !== section.id) }), `Убрать пустой раздел «${section.title}»`));
  }
  head.append(tools);
  return head;
}
