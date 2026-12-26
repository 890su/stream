<!-- Implementation plan of stage 1 of the project app: the tasks app without the personal layer. -->
# Приложение проекта, этап 1 — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** приложение «Задачи» перестаёт быть личным менеджером: у человека разделы «Проект · Мои · Уведомления», проект «Поручено мне» с верхней
строкой и видами «Список · Канбан · Календарь»; свои прежние задачи не видны, но остаются в журнале и выгрузке. Stream не меняется.

**Architecture:** новая возможность `own` (личный слой) в `web/features.js`: у Stream есть, у приложения нет. Без неё модель журнала
(`web/feedmodel.js`) оставляет только поручённые задачи и кладёт их в виртуальный проект «Поручено мне» (`web/projectapp.js`), поэтому
верхняя строка проекта, доска и список работают прежним кодом. Новый режим центра `notices` строит «Уведомления» из истории и
комментариев видимых задач.

**Tech Stack:** PWA без сборщика (`web/`), Node TS сервер, `node --test`.

**Spec:** [2026-12-25-project-app-design.md](../2026-12-25-project-app-design.md), этап 1.

## Global Constraints

- Условий `app === 'tasks'` вне `web/features.js` нет — только `has('own')` (тест `features` это проверяет).
- Новый модуль `web/*.js` — в `VERSIONED` в `src/server/static.ts` и `web/sw.js`.
- Журнал только дополняется; добавления в контракт необязательные, версия события 1.
- Текст интерфейса по-русски, код и коммиты по-английски; один файл — одна задача, до ~300 строк, заголовок-комментарий.
- Каждая правка проверяется в Stream и в «Задачах»; данные в проверках — вымышленные.

## Review Focus

- Человек с прежними своими задачами и проектами: в приложении их нет нигде — ни в «Мои», ни в счётчиках, ни в поиске.
- Поручённая задача, которой человек сам поставил свой проект или раздел: она всё равно в «Поручено мне», а не в его прежнем проекте.
- Поручение ещё не принято (`given.state === 'offered'`): видно в «Поручено мне» и в «Уведомления», «Принять / Отказаться» на странице задачи.
- Виртуальный проект нельзя переименовать, закрыть, добавить в него раздел или подпроект: этих кнопок нет.
- Stream после правки: модель, разделы, левая панель и проекты — как прежде.

---

### Task 1: Возможность `own` и модель приложения проекта

**Files:**
- Create: `web/projectapp.js`
- Modify: `web/features.js`, `web/feedmodel.js`, `src/server/static.ts`, `web/sw.js`, `registry/people.json` (features остаются `[]`)
- Test: `test/projectapp.test.ts`, `test/features.test.ts`

**Interfaces:**
- Produces: `GIVEN_PROJECT = { id: 'given', title: 'Поручено мне', status: 'active', virtual: true, sections: [] }` (поля как у свёрнутого проекта);
  `isProjectApp(limits) → boolean` (true, когда `limits.app` есть и в `limits.app.features` нет `'own'`);
  `projectAppTasks(tasks) → tasks` — только с `task.given`, каждая копией с `project: 'given'`, `section: null`;
  `PROJECT_ROOT_VIEW = { when: 'all', whose: 'all', where: { project: 'given' }, box: null, filter: null }`.
  `features.js`: `'own'` в `ALL`.

- [ ] Тест `projectapp`: модель с одной своей задачей, своим проектом и одной поручённой при `limits.app = { features: [] }` — `tasks` только поручённая,
  с `project === 'given'`; `projects` — `[GIVEN_PROJECT]`; при `limits` без `app` — обе задачи и свой проект (Stream не меняется); поручённая,
  которой человек поставил свой `project`, — всё равно `'given'`.
- [ ] Тест `features`: `has('own')` — true без `app`, false при `features: []`; `markFeatures` пишет `own` в `data-without`.
- [ ] Запуск: `node --disable-warning=ExperimentalWarning --test test/projectapp.test.ts test/features.test.ts` — FAIL.
- [ ] `web/projectapp.js` и подключение в `buildModel`: после `markGoals` при `isProjectApp(limits)` — `tasks = projectAppTasks(tasks)`, `projects = [GIVEN_PROJECT]`.
- [ ] Те же тесты — PASS; `VERSIONED` дополнен.

### Task 2: Разделы «Проект · Мои · Уведомления»

**Files:**
- Modify: `web/bottomnav.js`, `web/index.html`, `web/styles.css`, `web/app.js`, `web/drawer.js`, `web/feed.js`, `web/viewswitch.js`
- Test: `test/bottomnav.test.ts`

**Interfaces:**
- Consumes: `has('own')`, `PROJECT_ROOT_VIEW`.
- Produces: в `NAV` — у «Календарь» и «Заметки» `feature: 'own'`; новые `{ id: 'mine', title: 'Мои', app: true }` и `{ id: 'notices', title: 'Уведомления', app: true }`
  (показываются только без `own`); у `tasks` без `own` — название «Проект» и значок папки. `navActive` возвращает `'notices'` для режима `notices`
  и `'mine'` для вида «Все мои» (`whose: 'mine'`, без `where`) без `own`. Режим центра `notices` в `MODES` у `web/feed.js`.

- [ ] Тест `bottomnav`: без `own` — `navItems()` = `tasks, mine, notices`, у `tasks` title «Проект»; со всем — прежние четыре; `navActive({ mode: 'notices' })` — `'notices'`.
- [ ] Запуск — FAIL.
- [ ] Реализация: `rootView()` без `own` и без `chat` — `'tasks'`, вид при старте — `PROJECT_ROOT_VIEW` (вместо «Сегодня»); «Проект» открывает последний
  открытый проект (пока — «Поручено мне»), «Мои» — `{ when: 'all', whose: 'mine', where: {} }` с заголовком «Мои задачи», «Уведомления» — режим `notices`.
  В левой панели (компьютер, свайп на телефоне) без `own` вместо `viewPanel` — короткий список: проекты человека с числом открытых задач, «Мои»,
  «Уведомления». Кнопки панели внизу колонки: у «Календарь» и «Заметки» `data-feature="own"`, новые «Мои» и «Уведомления» с `data-only="project-app"`
  (CSS: `[data-without~="own"] [data-feature="own"]` скрыт; `:root:not([data-without~="own"]) [data-only="project-app"]` скрыт). `viewHead('notices')` — «Уведомления».
  Удержание «Задачи» (колонка ящиков) без `own` не работает.
- [ ] Тест — PASS.

### Task 3: «Поручено мне» как проект

**Files:**
- Modify: `web/projecthead.js`, `web/taskview.js`, `web/listviews.js`, `web/boardview.js` (если колонки по разделам предлагают создать разделы), `web/agendaview.js` (только вызов)
- Test: `test/projecthead.test.ts`, `test/listviews.test.ts`

**Interfaces:**
- Consumes: `GIVEN_PROJECT.virtual`.
- Produces: `projectBarHead` у `virtual` — без «Настройки проекта», «Подпроект», «Закрыть проект», без «выше/внутри»; над названием — «задачи без проекта».
  `viewsOfList(id, { calendar })` — у проекта `['list', 'board', 'calendar']`, когда `calendar` (передаётся `!has('own')`), иначе как сейчас.
  У проекта без разделов колонки доски по умолчанию — `'status'`.

- [ ] Тест `projecthead`: `projectBarHead` для `GIVEN_PROJECT` — нет действия `project-settings`, `up === 'задачи без проекта'`, меню названия без «Подпроект».
- [ ] Тест `listviews`: `viewsOfList('project:given', { calendar: true })` — `['list','board','calendar']`; без флага — `['list','board']`; `listView` проекта без
  сохранённых колонок и без разделов — `columns: 'status'` (через параметр `sectionless: true`).
- [ ] Запуск — FAIL.
- [ ] Реализация: в `taskview.js` у `virtual` не передавать `projectActions`, не показывать `projectWarn`; список — группами по статусу в порядке доски
  («Сделать · В работе · Жду · На проверке · Готово» из `fieldColumns('status', …)`); вид `calendar` — `agendaNodes(agendaDays(shown, new Map(), { now }))`
  (дни строками: начало, иначе срок). Переключатель видов на компьютере — три значка (`view-calendar`, значок `calendar`).
- [ ] Тесты — PASS.

### Task 4: «Уведомления»

**Files:**
- Create: `web/notices.js`
- Modify: `web/feed.js`, `web/listviews.js` (`seen` в `foldViews`), `contracts/event.schema.json` (`view_change.view.seen`: строка date-time), `web/bottomnav.js` (счётчик), `web/app.js`
- Test: `test/notices.test.ts`

**Interfaces:**
- Produces: `noticeItems(tasks, commentEvents, { me = 'me' }) → [{ ts, title, body, task }]`, новые сверху: из `task.history` записи с автором не `me`
  (создание — «Новая задача», `status` → «Вернули в работу» / «Работа принята» / «Задача закрыта», `due` → «Изменён срок», `title`/`note` → «Изменена задача»),
  комментарии с автором не `me` — «<имя> написал(а)» и начало текста (до 120 знаков); `unseenCount(items, seenTs) → number`.
  Отметка «просмотрено до» — `view_change` с `ref: { type: 'view', id: 'notices' }`, `view: { seen: <ts> }`; `foldViews` хранит `seen`.

- [ ] Тест `notices`: задача с историей «создал владелец», «владелец сменил срок», «я сменил статус» и два комментария (владельца и мой) — три пункта
  в порядке убывания времени, моих нет; `unseenCount` с отметкой между ними — число более поздних.
- [ ] Запуск — FAIL.
- [ ] Реализация: режим `notices` рисует пункты строками (заголовок, текст, время), нажатие открывает задачу; открытие раздела пишет `seen` = время
  самого свежего пункта; счётчик непросмотренных — на кнопке «Уведомления» внизу и в левой колонке (`nav-badge`).
- [ ] Тест — PASS; контрактные тесты (`pnpm test` по `contracts`) — PASS.

### Task 5: Проверка, документы, выкладка

- [ ] `pnpm typecheck`; полный набор на Linux (`lt.sh`) — без падений.
- [ ] Браузер: «Задачи» за вымышленную Анну 375 и 1024 px (тёмная): разделы, «Поручено мне» в трёх видах, страница задачи, «Принять», «Уведомления»
  со счётчиком; Stream 1440 и 375 px — разделы, левая панель и проект как прежде.
- [ ] `CONCEPT.md` §2.16 (приложение проекта, этап 1), `decisions.md`, `docs/CODEMAP.md` (`projectapp.js`, `notices.js`), `docs/OWNER-CHECKS.md`, `PLAN.md` (Done, результат набора).
- [ ] Тег `before-2026-12-25-project-app`, коммит, пуш, `install.sh main`, `/healthz` Stream и «Задач».
