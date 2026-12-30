// One field of a task in a sheet (owner, 2026-12-24: «поля меняются нажатием»): a tap on a chip of the page (cardfields.js) opens it, a
// choice saves at once with «Вернуть» in the toast and closes the sheet; tags, reminders and people stay open for more. The
// calendars, the repeat and the reminders are the editor's own panels (editorwhen.js, editorrepeat.js).
import { openLayer } from './worksheet.js';
import { startPanel, duePanel } from './editorwhen.js';
import { repeatPanel, reminderRow } from './editorrepeat.js';
import { matches } from './editorrows.js';
import { fieldTitle, minutesWords } from './cardfields.js';
import { PRIORITIES, PRIORITY_MEANINGS, isOpen as isOpenTask } from './taskfold.js';
import { changeFor } from './taskactions.js';
import { giving, takeBackChange, watchersOf } from './given.js';
import { personParty } from './parties.js';
import { parseMinutes } from './donecard.js';
import { boxOf, boxTitle, localDay, planDay } from './boxes.js';
import { contextList } from './contexts.js';
import { counterpartyLine } from './counterpartyline.js';
import { activeKinds, kindChange } from './kinds.js';
import { canNestInto, nestChange, waitsFor } from './family.js';
import { participants, toggleRole, toggleMuted, roleLabel, rolePlaques, ROLES, ROLE_TITLES } from './participants.js';
import { icon } from './icons.js';
import { leaveChange } from './chatlinks.js';
import { element, button } from './dom.js';

function row({ title, sub = '', mark = null, on = false, className = '' }, onPick) {
  const node = element('button', `field-option${on ? ' on' : ''} ${className}`.trim());
  node.type = 'button';
  node.setAttribute('aria-pressed', String(on));
  if (mark) node.append(icon(mark, 'ui-icon'));
  const text = element('span', 'field-option-text', title);
  if (sub) text.append(element('small', '', sub));
  node.append(text);
  node.onclick = onPick;
  return node;
}

// A search over a list with an own word at its end. `options()` → [{ id, title, sub, on }].
function pickList({ options, placeholder, onPick, onCreate = null, createLabel = (text) => `+ ${text}`, search = true, limit = 60 }) {
  const box = element('div', 'field-list');
  const input = Object.assign(element('input', 'details-input'), { type: 'text', placeholder, autocomplete: 'off', enterKeyHint: 'done' });
  input.setAttribute('aria-label', placeholder);
  const list = element('div', 'field-options');
  const draw = () => {
    const typed = input.value.trim();
    const all = options();
    const found = typed ? matches(all, typed, 30) : all.slice(0, limit);
    const fresh = onCreate && typed && !all.some((item) => item.title.toLowerCase() === typed.toLowerCase());
    list.replaceChildren(...found.map((item) => row(item, () => { input.value = ''; onPick(item); })), ...(fresh ? [row({ title: createLabel(typed), className: 'create' }, () => { input.value = ''; onCreate(typed); })] : []));
    if (!list.childNodes.length) list.append(element('p', 'link-empty', typed ? 'Ничего не найдено' : 'Пока пусто'));
  };
  input.oninput = draw;
  input.onkeydown = (event) => { if (event.key !== 'Enter') return; event.preventDefault(); list.querySelector('button')?.click(); };
  if (search && (onCreate || options().length > 7)) box.append(input);
  box.append(list);
  draw();
  return box;
}

// The people of the task (owner, 2026-12-24; also «Люди» of the task's cut, taskcut.js): each is a row, a tap opens their roles and «Убрать из задачи»; under them — who to add. The one
// added opens at once: a role is the next thing to say. «Исполнитель» here is the same as «Поручить» (participants.js toggleRole).
let openPerson = null; // `<task id>|<party>` whose roles are open
let adding = null; // the task whose «+ Добавить человека» is open (on the page)
// `inline` — «Люди» of the task's page (taskcut.js): × on each row, the search behind «+ Добавить человека».
// × beside a person (owner, 2026-12-24: «не понятно как убрать участника»), with «Вернуть».
function outButton(name, onClick) {
  const out = button('icon-button person-out', '', onClick, `Убрать из задачи: ${name}`);
  out.title = `Убрать из задачи: ${name}`;
  out.append(icon('cross', 'ui-icon'));
  return out;
}

// `plaques` (the chat's task card, 2026-12-30): a row is the name, the roles as plaques and ×; the name opens the person (`onPerson`),
// a plaque the roles under the row.
export function peopleNodes(task, { act, deps, close, inline = false, plaques = false, onPerson = null }) {
  const nameOf = deps.nameOf(task);
  const listed = participants(task);
  const nodes = [];
  const stay = { stay: true };
  for (const { party, roles, muted } of listed) {
    const name = nameOf(party);
    const key = `${task.id}|${party}`;
    if (party.startsWith('user:')) { // has the task in the app: given and taken back in «Поручить»
      nodes.push(row({ title: name, sub: `${roleLabel(roles) || ROLE_TITLES.members} · в приложении «Задачи»`, mark: 'person' }, () => { close(); deps.openWho(task); }));
      continue;
    }
    const isOpen = openPerson === key;
    const toggle = () => { openPerson = isOpen ? null : key; deps.redrawSheet(); };
    const out = () => { openPerson = null; act(leaveChange(task, party, deps.chatOf?.(party) ?? null), `Убран из задачи: ${name}`, stay); };
    if (plaques) {
      const line = element('div', 'person-line person-plaques');
      const card = onPerson && party !== 'me';
      const marks = element('span', 'person-roles');
      for (const title of rolePlaques(roles)) {
        const plaque = button('chip role-plaque', title, toggle, `Роли: ${name}`);
        plaque.setAttribute('aria-expanded', String(isOpen));
        marks.append(plaque);
      }
      if (muted) marks.append(element('span', 'person-muted', 'не отвечать'));
      line.append(button('person-name', name, card ? () => onPerson(party) : toggle, card ? `Карточка: ${name}` : `Роли: ${name}`), marks);
      if (party !== 'me') line.append(outButton(name, out));
      nodes.push(line);
    } else {
      const head = row({ title: name, sub: [roleLabel(roles) || ROLE_TITLES.members, ...(muted ? ['не отвечать'] : [])].join(' · '), mark: 'person', className: 'person' }, toggle);
      head.removeAttribute('aria-pressed');
      head.setAttribute('aria-expanded', String(isOpen));
      if (inline && party !== 'me') {
        const line = element('div', 'person-line');
        line.append(head, outButton(name, out));
        nodes.push(line);
      } else nodes.push(head);
    }
    if (!isOpen) continue;
    const chips = element('div', 'chips field-roles');
    const chip = (title, on, run, className = '') => { const node = element('button', `chip ${on ? 'on' : 'suggest'} ${className}`.trim(), title); node.type = 'button'; if (!className) node.setAttribute('aria-pressed', String(on)); node.onclick = run; chips.append(node); };
    chip(ROLE_TITLES.members, !roles.length, () => { if (roles.length) act({ roles: toggleRole(task.roles, party, 'members') }, `${name}: участник`, stay); });
    for (const role of ROLES) chip(ROLE_TITLES[role], roles.includes(role), () => act({ roles: toggleRole(task.roles, party, role) }, `${name}: ${roles.includes(role) ? 'не ' : ''}${ROLE_TITLES[role].toLowerCase()}`, stay));
    if (!['me', 'ai', 'system'].includes(party)) chip(muted ? 'Отвечать' : 'Не отвечать', false, () => act({ muted: toggleMuted(task, party) }, name, stay), 'plain');
    if (party !== 'me') chip('Убрать из задачи', false, out, 'danger');
    nodes.push(chips);
  }
  const known = new Set(listed.map((item) => item.party));
  const add = (party, name) => { adding = null; openPerson = `${task.id}|${party}`; act({ roles: { members: [...new Set([...(task.roles?.members ?? []), party])] } }, `Участник: ${name}`, stay); };
  if (inline && adding !== task.id) {
    const start = () => { adding = task.id; deps.redrawSheet(); queueMicrotask(() => document.querySelector('.task-cut-people .details-input')?.focus()); };
    // The chat's task card (owner, 2026-12-30): a person with a plus, not words; chatcard.js puts it beside «Контакты».
    const more = plaques ? button('icon-button person-add person-add-icon', '', start, 'Добавить контакт') : button('link-button person-add', '+ Добавить человека', start);
    if (plaques) { more.title = 'Добавить контакт'; more.append(icon('person-add', 'ui-icon')); }
    nodes.push(more);
    return nodes;
  }
  nodes.push(element('p', 'picker-section', 'Добавить участника'), pickList({ placeholder: 'Имя или телефон', limit: inline ? 6 : 60,
    options: () => deps.assignOptions().filter((item) => !known.has(item.party)).map((item) => ({ id: item.party, title: item.title, sub: item.sub, mark: 'plus' })),
    onPick: (item) => add(item.id, item.title), onCreate: (text) => { const party = personParty(text); if (party && !known.has(party)) add(party, text); }, createLabel: (text) => `Добавить: ${text}` }));
  return nodes;
}

// Each field: (task, api) → nodes. api: { deps, act(change, message), close(), redraw(), now }.
const BODIES = {
  start: (task, { act, now, wanted }) => [startPanel(task, { now, wanted, onPick: (change) => { const box = boxOf({ ...task, ...change }, now); act(change, box ? boxTitle(box) : 'Когда'); } })],
  due: (task, { act, now }) => [duePanel(task.due ?? null, { now, onPick: (due) => act({ due }, due ? 'Срок поставлен' : 'Без срока') })],
  priority: (task, { act }) => [...PRIORITIES.keys()].reverse().map((level) => row({ title: PRIORITIES[level], sub: PRIORITY_MEANINGS[level] ?? '', mark: 'up', on: (task.priority ?? 0) === level, className: `level-${level}` },
    () => act({ priority: level }, `Приоритет: ${PRIORITIES[level].toLowerCase()}`))),
  estimate: (task, { act, deps }) => {
    const chips = element('div', 'chips');
    for (const min of [0, ...deps.durations]) {
      const chip = element('button', `chip ${(task.estimate_min ?? 0) === min ? 'on' : 'suggest'}`, min ? minutesWords(min) : 'Без оценки');
      chip.type = 'button';
      chip.onclick = () => act({ estimate_min: min || null }, min ? `Оценка: ${minutesWords(min)}` : 'Без оценки');
      chips.append(chip);
    }
    const form = element('form', 'field-own');
    const input = Object.assign(element('input', 'details-input'), { placeholder: 'Своё: 90, 1:30 или 1,5 ч', enterKeyHint: 'done', autocomplete: 'off' });
    input.setAttribute('aria-label', 'Своя оценка');
    const save = Object.assign(element('button', 'chip on', 'Готово'), { type: 'submit' });
    form.append(input, save);
    form.onsubmit = (event) => { event.preventDefault(); const min = parseMinutes(input.value); if (min === null) { input.focus(); return; } act({ estimate_min: min || null }, min ? `Оценка: ${minutesWords(min)}` : 'Без оценки'); };
    return [chips, form];
  },
  repeat: (task, { act, now }) => [...(task.repeat ? [row({ title: 'Без повтора', mark: 'cross' }, () => act({ repeat: null }, 'Без повтора'))] : []),
    repeatPanel(task.repeat ?? null, { day: planDay(task) ?? localDay(now), onPick: (repeat) => act({ repeat, ...(planDay(task) ? {} : { start: { date: localDay(now), time: null } }) }, 'Повтор настроен') })],
  remind: (task, { act, deps }) => reminderRow(task, { hint: deps.pushHint?.() ?? null, onChange: (list) => act({ reminders: list }, list.length ? 'Напоминание поставлено' : 'Без напоминаний', { stay: true }) }),
  project: (task, { act, deps }) => {
    const current = deps.projects().find((item) => item.id === task.project);
    const nodes = [];
    if (current?.sections?.length) {
      nodes.push(element('p', 'picker-section', `Раздел в «${current.title}»`));
      const chips = element('div', 'chips');
      for (const section of [{ id: null, title: 'Без раздела' }, ...current.sections]) {
        const chip = element('button', `chip ${(task.section ?? null) === section.id ? 'on' : 'suggest'}`, section.title);
        chip.type = 'button';
        chip.onclick = () => act({ section: section.id }, section.title);
        chips.append(chip);
      }
      nodes.push(chips);
    }
    const suggested = new Set(task.project ? [] : task.project_options ?? []);
    nodes.push(pickList({ placeholder: 'Найти или назвать новый проект',
      options: () => [...(current ? [{ id: null, title: 'Без проекта' }] : []),
        ...deps.projects().filter((item) => ['active', 'paused'].includes(item.status)).sort((a, b) => Number(suggested.has(b.id)) - Number(suggested.has(a.id)))
          .map((item) => ({ id: item.id, title: item.title, sub: suggested.has(item.id) ? 'похоже, сюда' : '', on: item.id === task.project, mark: 'folder' }))],
      onPick: (item) => act({ project: item.id, section: null, project_options: [] }, item.id ? `В проекте «${item.title}»` : 'Без проекта'),
      onCreate: deps.newProject ? async (title) => { const id = await deps.newProject(title); if (id) act({ project: id, section: null, project_options: [] }, `В проекте «${title}»`); } : null, createLabel: (text) => `+ Новый проект «${text}»` }));
    return nodes;
  },
  context: (task, { act, deps }) => [pickList({ placeholder: 'Найти или назвать новый контекст',
    options: () => [...(task.context ? [{ id: null, title: 'Без контекста' }] : []), ...contextList(deps.contexts()).map((item) => ({ id: item.id, title: `@${item.title}`, on: item.id === task.context }))],
    onPick: (item) => act({ context: item.id }, item.id ? item.title : 'Без контекста'),
    onCreate: deps.newContext ? async (title) => { const id = await deps.newContext(title.replace(/^@/, '')); if (id) act({ context: id }, `@${title.replace(/^@/, '')}`); } : null })],
  tags: (task, { act, deps }) => {
    const own = task.tags ?? [];
    return [pickList({ placeholder: 'Найти или добавить метку',
      options: () => [...own, ...deps.knownTags().filter((tag) => !own.includes(tag))].map((tag) => ({ id: tag, title: tag, mark: own.includes(tag) ? 'check' : 'tag', on: own.includes(tag) })),
      onPick: (item) => (item.on ? act({ tags_remove: [item.id] }, `Без метки ${item.id}`, { stay: true }) : own.length < 5 ? act({ tags_add: [item.id] }, `Метка: ${item.id}`, { stay: true }) : deps.notify('Больше пяти меток не бывает')),
      onCreate: own.length < 5 ? (text) => { const tag = text.replace(/^[&#]/, '').slice(0, 30); if (tag) act({ tags_add: [tag] }, `Метка: ${tag}`, { stay: true }); } : null })];
  },
  who: (task, { act, deps, close }) => {
    const doing = task.roles?.executors ?? [];
    const give = (party, name) => act(changeFor('delegate', task, party), `Поручено: ${name}`);
    const nodes = [row({ title: 'Делаю сам', mark: 'person', on: doing.length === 1 && doing[0] === 'me' }, () => {
      if (!watchersOf(task).length) { act({ roles: { executors: ['me'], controller: null } }, 'Делаю сам'); return; }
      const { op: _op, ...back } = takeBackChange(task);
      act(back, 'Задача снова у меня');
    })];
    const app = giving.open ? giving.people() : [];
    if (app.length) {
      nodes.push(element('p', 'picker-section', 'Увидят задачу в приложении «Задачи»'));
      // A member of the task's project gets it at once (project app stage 2): they are in the team, nothing to accept.
      const members = new Set((deps.projects().find((item) => item.id === task.project)?.members ?? []).map((member) => member.user));
      nodes.push(...app.map((person) => row({ title: person.name, sub: members.has(person.id) ? 'участник проекта' : undefined, mark: 'forward', on: doing.includes(`user:${person.id}`) }, () => {
        close(); giving.open(task, person.id); // a member of the project gets it at once there (app.js)
      })));
      if (app.length > 1) nodes.push(row({ title: 'Нескольким…', mark: 'group' }, () => { close(); giving.open(task); }));
    }
    nodes.push(element('p', 'picker-section', app.length ? 'Отметить для себя' : 'Кому'));
    nodes.push(pickList({ placeholder: 'Имя или телефон',
      options: () => [...deps.assignOptions().map((item) => ({ id: item.party, title: item.title, sub: item.sub, on: doing.includes(item.party) })), ...(deps.ai ? [{ id: 'ai', title: 'ИИ', on: doing.includes('ai') }] : [])],
      onPick: (item) => give(item.id, item.title), onCreate: (text) => { const party = personParty(text); if (party) give(party, text); }, createLabel: (text) => `Поручить: ${text}` }));
    return nodes;
  },
  people: peopleNodes,
  client: (task, { act, deps }) => [counterpartyLine(task, { ...deps.directory(), picking: Boolean(task.counterparty), save: ({ op: _op, ...change }) => act(change, 'Контрагент выбран', { stay: true }) }),
    ...(task.counterparty ? [row({ title: 'Открыть карточку', mark: 'home' }, () => deps.openClient(task.counterparty)), row({ title: 'Убрать контрагента', mark: 'cross' }, () => act({ counterparty: null }, 'Без контрагента'))] : [])],
  kind: (task, { act, deps, close }) => {
    const byProject = !task.kind_id && deps.projects().find((item) => item.id === task.project)?.task_kind;
    return [...activeKinds(deps.kinds()).map((kind) => row({ title: kind.title, sub: `${kind.stages.map((stage) => stage.title).join(' → ') || 'без этапов'}${byProject === kind.id ? ' · так в проекте' : ''}`, on: (task.kindNow?.id ?? null) === kind.id || (!task.kindNow && kind.key === 'plain') },
      () => act(kindChange(task, kind), `Вид: ${kind.title}`))), row({ title: 'Настроить виды и этапы…', mark: 'gear' }, () => { close(); deps.openKinds(); })];
  },
  rows: (task, { deps, close }) => [row({ title: 'Записать словами', sub: '«полтора часа, 36 км, договорились на 350 zł»', mark: 'edit' }, () => { close(); deps.writeRecord(); }), row({ title: 'Строка отчёта', sub: 'вид, количество, суммы', mark: 'plus' }, () => { close(); deps.newLine(task); })],
  nest: (task, { act, deps }) => [pickList({ placeholder: 'Найти задачу', options: () => deps.tasks().filter((item) => canNestInto(task, item)).sort((a, b) => Number(b.project === task.project) - Number(a.project === task.project) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .map((item) => ({ id: item.id, title: item.title, sub: item.projectTitle ?? item.counterpartyTitle ?? '' })),
    onPick: (item) => act(nestChange(deps.tasks().find((each) => each.id === item.id)), `Подзадача в «${item.title}»`) })],
  wait: (task, { act, deps }) => [element('p', 'picker-section', 'Человека'), pickList({ placeholder: 'Кого ждём: имя или телефон', options: () => deps.assignOptions().map((item) => ({ id: item.party, title: item.title, sub: item.sub })),
    onPick: (item) => act(changeFor('wait', task, item.id), `Ждём: ${item.title}`), onCreate: (text) => { const party = personParty(text); if (party) act(changeFor('wait', task, party), `Ждём: ${text}`); }, createLabel: (text) => `Ждать: ${text}` }),
    element('p', 'picker-section', 'Пока не закрыта задача'), pickList({ placeholder: 'Найти задачу', options: () => { const all = deps.tasks(); const byId = new Map(all.map((item) => [item.id, item]));
      return all.filter((item) => item.id !== task.id && isOpenTask(item) && !item.filed && !waitsFor(item, task.id, byId)).sort((a, b) => Number(b.project === task.project) - Number(a.project === task.project) || String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 200)
        .map((item) => ({ id: item.id, title: item.title, sub: item.projectTitle ?? '', on: item.id === task.after })); },
    onPick: (item) => act({ after: item.id }, `После «${item.title}»`) })],
};

// Opens a field of `task()` — read again on every draw. deps: { act(task, change, message), projects(), contexts(), knownTags(), assignOptions(),
// durations, newContext, newProject, directory(), openClient(id), nameOf(task) → (party) => a name, openWho(task), redrawSheet(), pushHint, notify, ai }. → { redraw } or null.
// `lead` — why it is asked, `skip` — { label, run } to go on without it.
export function openFieldSheet(key, task, deps, { lead = '', skip = null } = {}) {
  if (!BODIES[key] || !task()) return null;
  const title = { wait: 'Кого ждём', nest: 'Вложить в задачу', rows: 'Что записать в отчёт' }[key] ?? fieldTitle(key);
  const { sheet, close, isOpen } = openLayer('field-sheet', title, 'div');
  const head = element('p', 'field-sheet-title', title);
  const body = element('div', 'field-sheet-body');
  sheet.append(head, ...(lead ? [element('p', 'details-meta field-sheet-lead', lead)] : []), body);
  if (skip) { const go = element('button', 'link-button field-sheet-skip', skip.label); go.type = 'button'; go.onclick = () => { close(); skip.run(); }; sheet.append(go); }
  const draw = () => {
    const now = task();
    if (!isOpen()) return;
    if (!now) { close(); return; }
    const api = { deps, wanted: Boolean(lead), now: new Date(), close, redraw: draw,
      act: (change, message, { stay = false } = {}) => { if (!stay) close(); deps.act(now, change, message); } };
    body.replaceChildren(...BODIES[key](now, api));
  };
  draw();
  // A live change draws the sheet again, not over what is being typed.
  return { isOpen, close, redraw: () => { const field = document.activeElement; if (!isOpen() || (body.contains(field) && field.matches('input, textarea, select') && field.value)) return; draw(); } };
}
