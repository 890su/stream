// «+ Задача» on the task lists (review docs/reviews/2026-12-01-mobile-ui-review.md step 5, A-6; the quick add of Doit.im,
// owner 2026-12-02): a round button at the bottom right of «Задачи», or a pull of the list down, opens a sheet — the line
// with signs (`^` when, `@` context, `#` project, `!` priority, `&` tag, `до` due, `~` someday — quickparse.js), a toolbar
// of the five signs that offers the choices, a box (Входящие · Сегодня · Завтра · Следующие · Когда-нибудь), the box of
// the open list chosen; in a project's list the task goes into that project. «Добавить» keeps the sheet open for the next
// task, «Готово» closes it. The task is mine (author, responsible, executor). `addFields` is pure — tested in node.
import { boxChange } from './boxes.js';
import { icon } from './icons.js';
import { parseQuick, parsedWords, parseBatch } from './quickparse.js';
import { contextList } from './contexts.js';

export const ADD_BOXES = [
  { id: 'inbox', title: 'Входящие', icon: 'inbox' },
  { id: 'today', title: 'Сегодня', icon: 'star' },
  { id: 'tomorrow', title: 'Завтра', icon: 'sunrise' },
  { id: 'next', title: 'Следующие', icon: 'next' },
  { id: 'someday', title: 'Когда-нибудь', icon: 'cloud' },
];

// The box a new task goes to from the open list: that box when it is one of ADD_BOXES, a project's list — «Следующие»,
// anything else — «Входящие».
export function defaultBox(view) {
  if (ADD_BOXES.some((box) => box.id === view?.box)) return view.box;
  if (view?.box === 'scheduled') return 'tomorrow';
  if (view?.where?.project) return 'next';
  return 'inbox';
}

// The `task_change` create fields of a new task of mine in `box`. `parsed` — what the signs of the line set
// (quickparse.js): a start or «someday» decides the box itself; a due, priority, context, tags and project are added.
export function addFields(title, box, { now = new Date(), project = null, parsed = null, projects = [] } = {}) {
  const decided = parsed?.start ? 'dated' : parsed?.someday ? 'someday' : box;
  const base = decided === 'dated' ? { start: { date: parsed.start.date, time: parsed.start.time ?? null } } : boxChange({ status: 'todo' }, decided, { now, time: null });
  const fields = { op: 'create', title, status: 'todo', roles: { author: 'me', responsible: 'me', executors: ['me'] }, ...base };
  if (!fields.start) delete fields.start;
  const chosenProject = parsed?.project ?? project;
  if (chosenProject) fields.project = chosenProject;
  if (parsed?.due) fields.due = parsed.due;
  if (parsed?.priority) fields.priority = parsed.priority;
  if (parsed?.context) fields.context = parsed.context;
  else if (chosenProject) { const own = projects.find((item) => item.id === chosenProject)?.context; if (own) fields.context = own; } // the project's default context (stage 3)
  if (parsed?.tags?.length) fields.tags_add = parsed.tags;
  return fields;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The helper chips a toolbar sign offers: [{ label, text }] — the text goes into the line at the caret.
export function signChoices(sign, { contexts = [], projects = [], tags = [] } = {}) {
  if (sign === '^') return ['сегодня', 'завтра', 'послезавтра', 'через неделю'].map((word) => ({ label: word, text: `^${word}` }));
  if (sign === '@') return contextList(contexts).map((item) => ({ label: `@${item.title}`, text: `@${item.title.replace(/\s+/g, '')}` }));
  if (sign === '#') return projects.slice(0, 10).map((item) => ({ label: `#${item.title}`, text: `#${item.title.replace(/\s+/g, '')}` }));
  if (sign === '!') return [['!', 'Низкий'], ['!!', 'Средний'], ['!!!', 'Высокий']].map(([mark, label]) => ({ label: `${mark} ${label}`, text: mark }));
  if (sign === '&') return tags.slice(0, 8).map((tag) => ({ label: `&${tag}`, text: `&${tag.replace(/\s+/g, '')}` }));
  return [];
}

const SIGNS = [['^', 'calendar', 'Когда'], ['@', 'pin', 'Контекст'], ['#', 'folder', 'Проект'], ['!', 'flag', 'Приоритет'], ['&', 'tag', 'Метка']];

// deps: { view() → the task view, project() → the open project or null, contexts(), projects(), tags(), save(fields) → Promise, notify(text) }
// Returns { open() } — the sheet (also from the pull of the list down and the app's shortcut).
export function setupTaskAdd(deps) {
  const fab = element('button', 'task-add-fab');
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Новая задача');
  fab.append(element('span', 'task-add-plus', '+'), element('span', 'task-add-label', 'Задача'));
  document.querySelector('#messages').append(fab);

  const dialog = element('dialog', 'sheet task-add-sheet');
  dialog.setAttribute('aria-labelledby', 'task-add-heading');
  const form = element('form', 'sheet-body task-add-form');
  form.method = 'dialog';
  const heading = element('h2', 'task-add-heading', 'Новая задача');
  heading.id = 'task-add-heading';
  const input = element('input', 'details-input task-add-title');
  input.placeholder = 'Что сделать  (^завтра @дом #проект !! &метка)';
  input.maxLength = 200;
  input.setAttribute('aria-label', 'Название задачи со знаками');
  input.enterKeyHint = 'done';
  input.autocomplete = 'off';
  const batch = element('textarea', 'details-input task-add-batch');
  batch.rows = 5;
  batch.hidden = true;
  batch.placeholder = 'Каждая строка — задача. Строка с отступом или «-» — пункт списка задачи выше.';
  batch.setAttribute('aria-label', 'Пакет задач');
  const toolbar = element('div', 'task-add-signs');
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Знаки быстрого добавления');
  const helper = element('div', 'chips task-add-helper');
  const parsedLine = element('p', 'hint task-add-parsed');
  const where = element('p', 'hint task-add-where');
  const boxes = element('div', 'chips task-add-boxes');
  boxes.setAttribute('role', 'radiogroup');
  boxes.setAttribute('aria-label', 'Куда');
  const done = element('p', 'task-add-done');
  done.setAttribute('role', 'status');
  const actions = element('div', 'dialog-actions');
  const close = element('button', 'link-button', 'Готово');
  close.type = 'button';
  const packButton = element('button', 'link-button task-add-pack', 'Пакет');
  packButton.type = 'button';
  packButton.setAttribute('aria-pressed', 'false');
  const create = element('button', 'primary', 'Добавить');
  create.type = 'submit';
  actions.append(packButton, close, create);
  form.append(heading, input, batch, toolbar, helper, parsedLine, boxes, where, done, actions);
  dialog.append(form);
  document.body.append(dialog);

  let chosen = 'inbox';
  let sign = null;
  const lookup = () => ({ now: new Date(), contexts: deps.contexts?.() ?? [], projects: deps.projects?.() ?? [] });
  const parsedNow = () => parseQuick(input.value, lookup());

  const drawBoxes = () => {
    const parsed = parsedNow();
    boxes.replaceChildren(...ADD_BOXES.map((box) => {
      const decided = Boolean(parsed.start || parsed.someday);
      const chip = element('button', `chip ${!decided && box.id === chosen ? 'on' : 'suggest'}`);
      chip.type = 'button';
      chip.disabled = decided;
      chip.setAttribute('role', 'radio');
      chip.setAttribute('aria-checked', String(!decided && box.id === chosen));
      chip.append(icon(box.icon, 'chip-icon'), box.title);
      chip.onclick = () => { chosen = box.id; refresh(); input.focus(); };
      return chip;
    }));
  };
  // What the line sets, in words, and which toolbar signs are used.
  const refresh = () => {
    const parsed = parsedNow();
    const words = parsedWords(parsed, lookup());
    parsedLine.textContent = words.length ? `Поставлю: ${words.join(' · ')}` : '';
    parsedLine.hidden = !words.length;
    const used = { '^': Boolean(parsed.start || parsed.someday), '@': Boolean(parsed.context), '#': Boolean(parsed.project), '!': parsed.priority > 0, '&': parsed.tags.length > 0 };
    for (const button of toolbar.children) button.classList.toggle('used', Boolean(used[button.dataset.sign]));
    drawBoxes();
  };
  const insert = (text) => {
    const at = input.selectionStart ?? input.value.length;
    const before = input.value.slice(0, at);
    const after = input.value.slice(input.selectionEnd ?? at);
    const lead = before && !/\s$/.test(before) ? ' ' : '';
    input.value = `${before}${lead}${text} ${after}`.replace(/\s+$/, ' ');
    const caret = (before + lead + text).length + 1;
    input.setSelectionRange(caret, caret);
    input.focus();
    refresh();
  };
  const drawHelper = () => {
    const choices = sign ? signChoices(sign, { contexts: lookup().contexts, projects: lookup().projects, tags: deps.tags?.() ?? [] }) : [];
    helper.replaceChildren(...choices.map((choice) => { const chip = element('button', 'chip suggest', choice.label); chip.type = 'button'; chip.onclick = () => insert(choice.text); return chip; }));
    helper.hidden = !choices.length;
  };
  for (const [mark, name, label] of SIGNS) {
    const button = element('button', 'task-add-sign');
    button.type = 'button';
    button.dataset.sign = mark;
    button.setAttribute('aria-label', label);
    button.append(element('span', 'task-add-sign-mark', mark), icon(name));
    button.onclick = () => {
      sign = sign === mark ? null : mark;
      for (const other of toolbar.children) other.setAttribute('aria-pressed', String(other.dataset.sign === sign));
      drawHelper();
      if (sign && !signChoices(sign, { contexts: lookup().contexts, projects: lookup().projects, tags: deps.tags?.() ?? [] }).length) insert(mark); // nothing to offer: the sign itself, to be typed on
      else input.focus();
    };
    toolbar.append(button);
  }

  const open = () => {
    chosen = defaultBox(deps.view());
    const project = deps.project();
    where.textContent = project ? `В проект «${project.title}»` : '';
    where.hidden = !project;
    input.value = '';
    batch.value = '';
    pack(false);
    done.textContent = '';
    sign = null;
    for (const other of toolbar.children) other.setAttribute('aria-pressed', 'false');
    drawHelper();
    refresh();
    if (!dialog.open) dialog.showModal();
    input.focus();
  };
  // «Пакет»: many lines at once, each a task (a nested line is its checklist item); the signs work in every line.
  let packed = false;
  const pack = (on) => {
    packed = on;
    input.hidden = on;
    batch.hidden = !on;
    packButton.setAttribute('aria-pressed', String(on));
    packButton.textContent = on ? 'Одна' : 'Пакет';
    create.textContent = on ? 'Добавить все' : 'Добавить';
    (on ? batch : input).focus();
  };
  packButton.onclick = () => pack(!packed);
  fab.onclick = open;
  close.onclick = () => dialog.close();
  input.addEventListener('input', refresh);
  let timer = null;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (packed) { await addBatch(); return; }
    const parsed = parsedNow();
    const title = parsed.title.replace(/\s+/g, ' ').trim() || input.value.trim().replace(/\s+/g, ' ');
    if (!title) { input.focus(); return; }
    const project = deps.project();
    const line = input.value;
    input.value = '';
    refresh();
    try {
      await deps.save(addFields(title, chosen, { project: project?.id ?? null, projects: lookup().projects, parsed: parsed.title ? parsed : { ...parsed, title } }));
      const where = parsed.start ? 'Запланировано' : parsed.someday ? 'Когда-нибудь' : ADD_BOXES.find((box) => box.id === chosen).title;
      done.textContent = `Добавлено: ${where}`;
      clearTimeout(timer);
      timer = setTimeout(() => { done.textContent = ''; }, 2500);
    } catch (error) { input.value = line; refresh(); deps.notify(error.message); }
    input.focus();
  };
  async function addBatch() {
    const entries = parseBatch(batch.value);
    if (!entries.length) { batch.focus(); return; }
    const project = deps.project();
    let count = 0;
    try {
      for (const entry of entries) {
        const parsed = parseQuick(entry.line, lookup());
        const title = parsed.title.replace(/\s+/g, ' ').trim() || entry.line;
        const fields = addFields(title, chosen, { project: project?.id ?? null, projects: lookup().projects, parsed });
        if (entry.items.length) fields.items_add = entry.items.map((text) => ({ id: crypto.randomUUID(), text }));
        await deps.save(fields);
        count += 1;
      }
      batch.value = '';
      done.textContent = `Добавлено задач: ${count}`;
      clearTimeout(timer);
      timer = setTimeout(() => { done.textContent = ''; }, 2500);
    } catch (error) {
      // What was not saved goes back into the box, as it was typed.
      batch.value = entries.slice(count).map((entry) => [entry.line, ...entry.items.map((item) => `  ${item}`)].join('\n')).join('\n');
      deps.notify(`${error.message}. Добавлено: ${count}`);
    }
    batch.focus();
  }
  return { open };
}

// The pull of a list down (Doit's «swipe down to smart add»): at the top of the list a vertical drag of 90 px opens the
// sheet. `list` — the scrolling element; `active()` — whether the task lists are what is shown.
export function pullToAdd(list, { active, open }) {
  let start = null;
  list.addEventListener('touchstart', (event) => { start = active() && list.scrollTop <= 0 && event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null; }, { passive: true });
  list.addEventListener('touchmove', (event) => {
    if (!start) return;
    const touch = event.touches[0];
    const dy = touch.clientY - start.y;
    if (Math.abs(touch.clientX - start.x) > 40 || dy < -10) { start = null; return; }
    if (dy > 90 && list.scrollTop <= 0) { start = null; open(); }
  }, { passive: true });
  list.addEventListener('touchend', () => { start = null; }, { passive: true });
}
