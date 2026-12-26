# «Задачи» для людей, этап 1 — менеджер задач: план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** вернуть человеку «Сегодня», «Фокус», «Календарь» и свои задачи вне проектов поверх задач проектов и поручений, с ролями, общими полями
«когда» и выключателями возможностей у владельца и у человека.

**Architecture:** личный слой Stream (`own`) остаётся только у Stream; у приложения — отдельные возможности `focus`, `calendar`, `own_tasks`
(`web/features.js`). Набор владельца на человека хранится в `access.db` (таблица `meta`), выключенное человеком — `view_change` с id `app` в его
журнале. Ящики, календарь и страница задачи — существующие модули Stream, включаемые по возможности; поля `start someday someday_year priority`
общих задач пишутся хранителю.

**Tech Stack:** Node 24 + TypeScript (`--experimental-strip-types`), `node:sqlite`, PWA без сборщика (`web/*.js`), `node:test`.

**Spec:** [2026-12-25-tasks-app-manager-design.md](../2026-12-25-tasks-app-manager-design.md), часть «Этап 1» и «Заметки-комментарии».

## Global Constraints

- Текст интерфейса — по-русски; код, идентификаторы, коммиты — по-английски; заголовок-комментарий у нового файла; файл до ~300 строк.
- Условий `app === 'tasks'` нет: всё по `has(name)` (`test/features.test.ts` это проверяет).
- Новый `web/*.js` — в `VERSIONED` в `src/server/static.ts` и `web/sw.js`.
- Журнал только дополняется. Контракт — `contracts/event.schema.json`, новые поля — необязательные (не ломающее изменение).
- Каждое изменение работает в Stream и в «Задачах»; Stream внешне не меняется, кроме карточки человека («Приложение»).
- Возможности человека: `focus` — «Сегодня и Фокус», `calendar` — «Календарь», `own_tasks` — «Свои задачи». По умолчанию все три включены.
- Личное у человека — только свои задачи вне проекта и заметки «Только мне»; у поручённых и проектных задач `start someday someday_year priority status` — общие.
- Отдельного раздела «Заметки» в приложении нет.
- Полный набор тестов — на Linux (`lt.sh`); браузер 375 и 1440 px, владелец и вымышленный человек рядом; данные только вымышленные.

## Review Focus

1. Человек выключает возможность, экран которой сейчас открыт (календарь, «Сегодня») — приложение уходит на корневой вид, а не на пустой экран.
2. Владелец снимает «Свои задачи», а у человека они есть — задачи скрыты, не удалены и остаются в «Скачать мои данные».
3. Старая своя задача с id личного проекта (до этапа 1 приложения проекта) — показывается без проекта, верхняя строка и доска не падают.
4. Задача проекта, где у человека нет роли, не попадает в ящики, даже со сроком сегодня; на доске проекта она есть.
5. «Только мне» в поручённой задаче без сети — запись остаётся в журнале человека и не уходит хранителю после подключения.

Тесты на каждый пункт — в задачах 3 (п. 3, 4), 5 (п. 5), 1 (п. 2), 4 (п. 1, браузер).

Перед задачей 1 — тег `before-2026-12-25-tasks-manager` (откат кода).

---

### Task 1: Возможности человека — данные и сервер

**Files:**
- Modify: `web/features.js`, `registry/people.json`, `src/config.ts` (тип `peopleConfig`), `src/people/access.ts`, `src/server/people-admin.ts`, `src/server/people/me.ts`
- Test: `test/features.test.ts`, `test/access.test.ts`

**Interfaces:**
- Produces (`web/features.js`):
  - `ALL` += `'focus', 'calendar', 'own_tasks'` (у Stream включены все).
  - `export const PERSON_FEATURES = ['focus', 'calendar', 'own_tasks']`; `export const FEATURE_TITLES = { focus: 'Сегодня и Фокус', calendar: 'Календарь', own_tasks: 'Свои задачи' }`.
  - `export function setPersonFeatures({ granted, off })` — `granted: string[] | null` (null — `app.features`), `off: string[]`; включено = `app.features` без
    `PERSON_FEATURES` ∪ (`granted ?? app.features`) ∩ `PERSON_FEATURES` ∖ `off`. Без `app` (Stream) — ничего не меняет.
  - `export const grantedFeatures = () => string[]` (что выдал владелец), `export const effectiveFeatures = () => string[]`.
- Produces (сервер): `AccessStore.featuresOf(id: string): string[] | null`, `AccessStore.setFeatures(id: string, list: string[] | null): string[] | null` — ключ
  `features:<id>` в таблице `meta`, значения — только из `peopleConfig.person_features`, иначе `HttpError(422, 'Нет такой возможности')`.
  `PUT /api/people/<id>/features` `{ features: string[] | null }` → `{ features }`; `GET /api/people` — у каждого `features`.
  `GET /api/me` → ещё `features: string[]` (выданное, `null` заменён на `app.features`).
- `registry/people.json`: `"app": { "title": "Задачи", "features": ["focus", "calendar", "own_tasks"] }`, `"person_features": ["focus", "calendar", "own_tasks"]`.

- [ ] **Step 1: Write the failing tests**

```ts
test('a person\'s features: the owner\'s set less what they switched off; Stream keeps everything', () => {
  setFeatures({ title: 'Задачи', features: ['focus', 'calendar', 'own_tasks'] });
  setPersonFeatures({ granted: ['focus', 'own_tasks'], off: ['own_tasks'] });
  assert.deepEqual([has('focus'), has('calendar'), has('own_tasks'), has('own')], [true, false, false, false]);
  setPersonFeatures({ granted: null, off: [] });
  assert.deepEqual(effectiveFeatures().sort(), ['calendar', 'focus', 'own_tasks']);
  setFeatures(undefined); setPersonFeatures({ granted: ['focus'], off: ['focus'] });
  assert.ok(['own', 'focus', 'calendar', 'own_tasks', 'chat'].every(has));
});
```

`test/access.test.ts`: `setFeatures(id, ['calendar'])` → `featuresOf(id)` `['calendar']`; `setFeatures(id, ['own'])` бросает 422; `setFeatures(id, null)` → `featuresOf(id)` `null`;
удаление человека удаляет и ключ.

- [ ] **Step 2: Run — FAIL** (`node --test --experimental-strip-types test/features.test.ts test/access.test.ts`: `setPersonFeatures is not a function`).
- [ ] **Step 3: Implement** по Interfaces. `test/people-app.test.ts`: `GET /api/me` отдаёт `features`, `PUT /api/people/<id>/features` владельцем меняет его.
- [ ] **Step 4: Run — PASS**, `pnpm typecheck` — чисто.
- [ ] **Step 5: Commit** `The tasks app: a person's features, set by the owner`.

### Task 2: Общие поля «когда» у поручённых и проектных задач

**Files:**
- Modify: `web/sharefields.js`, `src/share/view.ts` (если поля не идут через `SHARE_FIELDS`), `src/share/split.ts` (только если таблица не покрывает)
- Test: `test/share.test.ts`, `test/projectshare.test.ts`, `test/given.test.ts`

**Interfaces:**
- `SHARE_FIELDS`: `start someday someday_year priority` → `{ see: 'yes', write: 'shared' }`; остальное из строки «The person's own» — как было (`'no', 'own'`).
- `PROJECT_FIELDS`: `someday someday_year priority` → `'doer'`.
- `web/given.js` `prepareChange` уже читает таблицы — изменений не требует; проверить тестом.

- [ ] **Step 1: Write the failing tests**
  - `share.test.ts`, новый тест `'start, someday and priority of a given task are shared: the keeper sees what the person set'`: человек меняет
    `{ op: 'update', start: { date: '2027-01-05', time: null }, priority: 'high', someday: false }` → у владельца `foldTasks` даёт те же значения, у человека — тоже;
    `remind_at` по-прежнему только у человека.
  - `projectshare.test.ts`: исполнитель «Только свои» ставит `priority` и `someday: true` своей задаче проекта → у владельца видно; чужой задаче — 403.
  - Тест утечек (метки во всех полях) — обновить ожидание: `start/someday/someday_year/priority` хранителя теперь видны человеку.
- [ ] **Step 2: Run — FAIL.**
- [ ] **Step 3: Implement** таблицы; `view.ts` отдаёт поля по `see: 'yes'`.
- [ ] **Step 4: Run — PASS** (три файла + `test/members.test.ts`).
- [ ] **Step 5: Commit** `Shared tasks: start, someday and priority are the task's, not the person's`.

### Task 3: Модель — свои задачи, ящики по ролям

**Files:**
- Create: `web/roleswitch.js`
- Modify: `web/projectapp.js`, `web/feedmodel.js`, `web/viewstate.js`
- Test: `test/projectapp.test.ts`, `test/roleswitch.test.ts`

**Interfaces:**
- `projectAppModel(tasks, shared, { ownTasks = false } = {})` — при `ownTasks` оставляет задачи без `given` и не из общих проектов как свои: `project: null, section: null`
  (личные проекты не возвращаются). `feedmodel.js` передаёт `{ ownTasks: has('own_tasks') }`.
- `web/viewstate.js` `whoseMatch`: в ящиках (`view.box`) `'all'` = `involvesMe(task)` (задача проекта без роли — не в ящике); новые `'gave'` — я автор
  (`roles.author === 'me'` или `createdBy === 'me'`) или контролёр, исполнители есть и это не я; `'part'` — `involvesMe`, но не `mine` и не `gave`.
- `web/roleswitch.js`: `export const APP_ROLES = [{ id: 'all', title: 'Всё' }, { id: 'mine', title: 'Делаю я' }, { id: 'gave', title: 'Поручил я' }, { id: 'part', title: 'Участвую' }]`;
  `export const APP_TODAY = Object.freeze({ when: 'all', whose: 'all', where: {}, box: 'today', filter: null })`; `export function roleChips(view, onPick): HTMLElement` —
  ряд чипов, выбранный `aria-pressed`, `onPick({ ...view, whose })`.

- [ ] **Step 1: Write the failing tests**
  - `projectapp.test.ts` `'own tasks come back with own_tasks, without their old personal projects'`: задачи `own1` (без проекта), `own2` (`project: 'p-old'`, такого проекта нет
    в `shared`), поручённая `g1`, проектная `t1` → с `ownTasks: true` в модели `own1`, `own2` с `project: null`; `g1` в `given`; без `ownTasks` — `own1`, `own2` нет.
  - `roleswitch.test.ts`: задачи — своя (`executors: ['me']`), поручённая мне, проектная где я исполнитель, проектная без роли (`given.via: 'project'`, `executors: ['user:x']`),
    проектная где я автор и исполнитель другой, где я наблюдатель; все со сроком сегодня. `applyView(tasks, APP_TODAY)` → все, кроме проектной без роли;
    `whose: 'mine'` → первые три; `'gave'` → автор; `'part'` → наблюдатель. Stream: `applyView(tasks, TODAY_VIEW)` для своих задач владельца — прежний результат.
- [ ] **Step 2: Run — FAIL.**
- [ ] **Step 3: Implement** по Interfaces.
- [ ] **Step 4: Run — PASS** + `test/listviews.test.ts`, `test/boxes.test.ts`, `test/feedmodel.test.ts`.
- [ ] **Step 5: Commit** `The tasks app: own tasks again, boxes by the person's roles`.

### Task 4: Разделы, панель, календарь, выключатели

**Files:**
- Modify: `web/bottomnav.js`, `web/drawer.js`, `web/apppanel.js`, `web/app.js`, `web/viewswitch.js`, `web/taskview.js`, `web/index.html`, `web/panels.css`, `web/peoplebox.js`,
  `web/account.js`, `web/listviews.js` (`foldViews`), `contracts/event.schema.json`, `src/server/static.ts`, `web/sw.js` (`roleswitch.js`)
- Test: `test/bottomnav.test.ts`, `test/listviews.test.ts`, `test/features.test.ts`

**Interfaces:**
- `NAV` (`bottomnav.js`): `calendar` — `feature: 'calendar'`; `mine` — `app: true, without: 'focus'`; новый `{ id: 'projects', title: 'Проекты', app: true, feature: 'focus', icon: <папка PROJECT> }`;
  `navItems()`: у `tasks` без `own` и с `focus` — `{ title: 'Сегодня', icon: <звезда из boxes> }`, без `focus` — `PROJECT` (как сейчас). `pick('projects')` → `deps.openProject(null)`
  (последний проект); `pick('tasks')` с `focus` → `APP_TODAY`. В приложении с `focus` внизу: Сегодня · Проекты · Календарь · Уведомления.
- `appPanelNodes(ctx)` (`apppanel.js`) с `ctx.boxes: { id, title, count }[]` и `ctx.onBox(id)` — сверху «Входящие», затем заголовок «Фокус» и ящики (`BOXES` из `web/boxes.js`),
  ниже проекты и «Уведомления»; `drawer.js` передаёт их при `has('focus')`, счёт — `countsFor(tasks, view, 'box')` с текущим `whose`.
- `app.js`: корень — `has('own') ? TODAY_VIEW : has('focus') ? APP_TODAY : PROJECT_ROOT_VIEW`; флаг календаря — `has('calendar')`; при старте берёт выключенное из
  `localStorage['stream.featuresOff']` и выданное из `/api/me`, после сборки модели — `featuresOff(model.listViews)`; если итог изменился — `setPersonFeatures`, сохранить
  в `localStorage` и `location.reload()`.
- `listviews.js`: `foldViews` хранит `features_off`; `export const featuresOff = (views) => views.get('app')?.features_off ?? []`.
- Контракт: `view_change` `view.features_off` — `{ "type": "array", "maxItems": 10, "items": { "enum": ["focus", "calendar", "own_tasks"] } }`; id вида `app` допустим.
- `taskview.js`: над списком ящика в приложении (`!has('own')`) — `roleChips(view, viewStore.replace)`.
- `index.html`: у кнопки календаря `data-feature="calendar"`; `panels.css`: правило «поле ввода скрыто вне задачи» — для `[data-without~="own_tasks"]` вместо `own`
  (со своими задачами поле в ящике создаёт свою задачу).
- `account.js` (⋮ → «Настройки» человека): блок «Возможности» — галочки по `grantedFeatures()` с `FEATURE_TITLES`; переключение пишет `view_change` (`ref: { type: 'view', id: 'app' }`,
  `view: { features_off }`).
- `peoplebox.js` (карточка человека в Stream, «Люди в приложении»): строка «Приложение» с галочками `FEATURE_TITLES`, `PUT /api/people/<id>/features`.

- [ ] **Step 1: Write the failing tests** — `bottomnav.test.ts`: с `setFeatures({ features: ['focus','calendar'] })` `navItems().map(i => i.title)` =
  `['Сегодня', 'Календарь', 'Уведомления', 'Проекты']` в порядке NAV (поправить порядок NAV так, чтобы вышло Сегодня · Проекты · Календарь · Уведомления); без `focus` — прежние
  `['Проект', 'Мои', 'Уведомления']`; Stream — прежние. `listviews.test.ts`: `featuresOff(foldViews([view_change app { features_off: ['calendar'] }]))` → `['calendar']`.
  Контрактный тест: событие с `features_off: ['own']` — 400.
- [ ] **Step 2: Run — FAIL.**
- [ ] **Step 3: Implement** по Interfaces.
- [ ] **Step 4: Run — PASS**; браузер «Задачи» за вымышленную Анну 375 и 1440 px: внизу четыре раздела, «Сегодня» с ролями, «Фокус» слева, «Календарь»,
  «Проекты» открывает последний проект; «Настройки» → выключить «Календарь» → кнопка пропала, открытый календарь сменился на «Сегодня» (Review Focus 1);
  владелец в Stream снял «Свои задачи» — у Анны после обновления их нет, «Скачать мои данные» их содержит (Review Focus 2). Stream 1440 px — прежний.
- [ ] **Step 5: Commit** `The tasks app: Today, Focus, Calendar and the switches of features`.

### Task 5: Страница задачи — поля, запись, «Только мне»

**Files:**
- Modify: `web/taskdetails.js`, `web/quickwrite.js`, `web/sharedblock.js`, `web/details.js`
- Test: `test/quickwrite.test.ts`, `test/given.test.ts`

**Interfaces:**
- `taskdetails.js` `without` в приложении: `['project', 'context', 'tags']` + для общей задачи (`task.given`) `['repeat', 'estimate']` + без `focus` `['start', 'priority']`.
- `quickwrite.js` `writeActions(task, seenBy)`: «сообщение первым» — только для общей задачи в приложении (`!has('own') && task.given`); своя задача — как в Stream
  (подзадача, работа, заметка). `writeHint` — так же.
- `sharedblock.js` `commentAudience`: ветка «только текст без выбора» убирается — в приложении снова чипы «Видно: …» / «Только мне».
- `details.js` верхняя строка задачи в приложении: своя задача — «Свои задачи», общая — проект или «Поручено мне» (как сейчас).

- [ ] **Step 1: Write the failing tests** — `quickwrite.test.ts`: в приложении своя задача → `['step', 'work', 'note']`, поручённая → первым `note` с «Сообщение — увидит …».
  `given.test.ts` `'«Только мне» in a given task stays with the person'`: `setCommentsShared(TASK, false)`, запись в задаче → `prepare` даёт заметку без `comment` и
  `task_change add` с личной частью; `splitChange` кладёт `add` в журнал человека, хранителю — ничего (Review Focus 5).
- [ ] **Step 2: Run — FAIL.**
- [ ] **Step 3: Implement** по Interfaces.
- [ ] **Step 4: Run — PASS**; браузер: в поручённой задаче «Только мне» → у владельца в задаче записи нет; «Видно: Владелец» → есть. Своя задача — поля
  «когда», подзадача, заметка. Старая своя задача с личным проектом открывается без падения (Review Focus 3).
- [ ] **Step 5: Commit** `The tasks app: the task page of one's own and of shared tasks, «Только мне» again`.

### Task 6: Документы, проверка, выкладка

- [ ] `CONCEPT.md` §2.16 — абзац «менеджер задач у человека»; `decisions.md` — запись 2026-12-25 (возможности, общие поля, роли); `docs/CODEMAP.md` — `roleswitch.js`,
  обновлённые строки; `docs/OWNER-CHECKS.md` — раздел; `PLAN.md` — пункт в «Задачах для людей» и Done; статус дизайна.
- [ ] Полный набор на Linux; `pnpm typecheck`.
- [ ] Коммит, push, `install.sh main`, `healthz` Stream и «Задачи», `roleswitch.js` отдаётся по версии.
