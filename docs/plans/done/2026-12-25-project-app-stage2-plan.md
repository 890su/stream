<!-- Implementation plan of stage 2 of the project app: members of a project. -->
# Приложение проекта, этап 2 — участники проекта — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** владелец добавляет человека в свой проект («Все задачи» / «Только свои», «Видит деньги», «Видит клиентов», «И вложенные»), и в приложении
у человека появляется этот проект: доска по этапам или разделам, задачи, этапы, время, отчёт, сообщения, новые задачи. Убранный теряет всё сразу.

**Architecture:** задачи по-прежнему хранятся только у владельца проекта. `ShareHub` кроме поручённых задач знает проекты с участниками
(`foldProjects` хранит `members` и `memberSince`), выдаёт задачи по `accessOf` и принимает правки по таблице полей задачи проекта. Вид задачи
(`viewFor`) получает права доступа вместо состояния поручения. Клиент приложения строит проекты из `snapshot.projects`.

**Tech Stack:** Node TS, PWA без сборщика, `node --test`.

**Spec:** [2026-12-25-project-app-design.md](../2026-12-25-project-app-design.md), этап 2.

## Global Constraints

- `project_change.members: [{ user, sees: 'all' | 'own', money: boolean, clients?: boolean, nested?: boolean }]` — целиком новым списком, необязательное, версия 1.
- Исполнитель задачи видит её клиента всегда; остальные — с `clients: true`. Передаются имя, телефон, адрес (как `share.client`).
- Участник «Все задачи» не удаляет задачи (`trashed`) и не переносит их в другой проект; `project` меняет только владелец.
- Видимость задачи начинается с момента, когда человек стал участником (`memberSince`) — от него переписка и журнал.
- Свёртку не дублировать: сервер использует `web/taskfold.js`, `web/projects.js`.
- Новый `web/*.js` — в `VERSIONED`; Stream и «Задачи» проверяются оба; данные проверок вымышленные.

## Review Focus

- Утечка: задача проекта, которую «Только свои» видеть не должен (чужая), и подпроект без `nested` — нет в `snapshot`, 404 на запись.
- Убрать из проекта — задачи исчезают из `snapshot`, запись в них — 410, комментарий — 410.
- Новая задача человека с `project` чужого (не открытого ему) проекта — 403.
- Деньги чужих строк работ скрыты без `money`; с `money` — видны.
- Владелец в Stream видит задачи, добавленные человеком, с автором-человеком; повтор той же записи не создаёт дубль.

---

### Task 1: Участники в свёртке проекта и права доступа

**Files:** Modify `web/projects.js`, `contracts/event.schema.json`; Create `src/share/members.ts`; Test `test/members.test.ts`.

**Interfaces — Produces:**
- `foldProjects` хранит `members` (`[]` по умолчанию) и `memberSince: { [user]: ts }` — время события, с которого человек стоит в списке без перерыва.
- `accessOf(task, projectsById, user) → { project, since, sees, money, clients, executor } | null` в `src/share/members.ts`: проект задачи или его
  предок с `nested: true` участника; при `sees: 'own'` — только если `user:<id>` в `executors` или `createdBy === contact:user:<id>`; корзина — null.
- `memberProjects(projects, user) → [{ project, member, nested: [ids] }]` — открытые человеку проекты (вложенные — при `nested`).

- [ ] Тест: проект с Анной `sees: own` — её задача видна, чужая нет; Пётр `sees: all` — обе; подпроект виден Петру только с `nested`; `memberSince` —
  время последнего добавления после удаления; задача в корзине — null.
- [ ] FAIL → реализация → PASS.

### Task 2: Вид задачи проекта и запись в неё

**Files:** Modify `src/share/view.ts`, `src/share/split.ts`, `web/sharefields.js`; Test `test/projectshare.test.ts` (по образцу `test/share.test.ts`, HTTP через `test/shareworld.ts`).

**Interfaces:**
- `viewFor({ ..., access })`: с `access` (участие) вместо `share.people` — `since = access.since`, `given: { keeper, state: 'accepted', via: 'project', project, client, mode: 'one' }`,
  ещё поля `project`, `section`, `kind_id`, `stage`, `start`; деньги чужих строк и отчёта — только при `access.money`; клиент — при `access.executor || access.clients`
  из карточки контрагента владельца (`title`, первый телефон, адрес).
- `PROJECT_FIELDS` в `web/sharefields.js`: `title note due section` — `all`; `kind_id stage start status items_* works_* report` — `doer` (исполнитель или «Все задачи»);
  `remind_at reminders` — `own`; `roles` — исполнители из участников проекта (`all`) или только себя (`own`); остальное — 403.
- `splitProjectChange({ change, task, user, access, members, types, own }) → { shared, personal }` в `src/share/split.ts`.

- [ ] HTTP-тест: владелец добавляет Анну (`own`) и Петра (`all`) в проект с тремя задачами; `GET /api/shared` у Анны — только её задача и проект с `sees: 'own'`;
  у Петра — все три; Пётр меняет срок и этап — у владельца в журнале с автором Петра; Анна меняет срок своей задачи — 403, этап — 201;
  Анна создаёт задачу в проекте — у владельца, автор Анна, исполнитель Анна; создаёт в чужом проекте — 403; владелец убирает Анну — у неё нет
  ни проекта, ни задач, запись — 410; сумма строки работ владельца у Анны скрыта, у Петра с `money: true` видна; метки-утечки из всех полей
  проекта и задачи в ответах людей не встречаются, кроме разрешённых.
- [ ] FAIL → реализация в `ShareHub` (индекс проектов по хранителю, кэш свёрнутых задач хранителя до следующего изменения, `#reach(user, id)`
  вместо `#find`, `snapshot.projects`, создание задачи в проекте, комментарии и файлы по `#reach`, сигналы участникам при изменении задачи
  или проекта) → PASS. Уведомления: «Вас добавили в проект», «Вас убрали из проекта», «новая задача» назначенному исполнителю, комментарий — людям в ролях задачи.

### Task 3: Участники у владельца

**Files:** Modify `web/projectview.js` (`projectEditNodes` — блок «Участники»), `web/fieldsheet.js` (`who`), `web/projectsettings.js` при необходимости;
Create `web/projectmembers.js`; Test `test/projectmembers.test.ts`.

**Interfaces:** `membersChange(project, user, patch | null) → { op: 'update', members }` (null — убрать); `visibleCount(project, tasks, member, projects) → number`.

- [ ] Тест `membersChange` и `visibleCount` (own — свои, all — все открытые, `nested` — с подпроектами).
- [ ] Блок «Участники»: строки людей с «Все задачи · Только свои · Видит деньги · Видит клиентов · И вложенные», ×, «+ Добавить человека» из людей приложения,
  под строкой — сколько задач увидит. В «Исполнитель» задачи проекта участник ставится сразу (`roles.executors = user:<id>`), без поручения.

### Task 4: Проекты у человека

**Files:** Modify `web/projectapp.js`, `web/feedmodel.js`, `web/feed.js`, `web/taskview.js`, `web/projecthead.js`, `web/given.js` (`prepareChange`), `web/sharedblock.js`; Test `test/projectapp.test.ts`.

**Interfaces:** `projectAppModel(tasks, shared) → { tasks, projects, kinds }`: проекты из `shared.projects` (`shared: true`, `lead`, `people`, `sees`, `can_add`,
секции, вид задач), «Поручено мне» — только если в нём есть задачи или других проектов нет; задача проекта — в своём проекте.

- [ ] Тест модели: две задачи проекта и одна без проекта — проекты «Сайт» и «Поручено мне», задачи на местах; без поручений без проекта — только «Сайт».
- [ ] Реализация: в верхней строке «ведёт Сергей · 3 участника», без ✎; «+ Задача» на доске — при `can_add`; правка названия и срока — по `sees`;
  «Отказаться» нет у задач проекта; первый открытый проект — первый из списка, если сохранённого нет.

### Task 5: Проверка, документы, выкладка

- [ ] `pnpm typecheck`; полный набор на Linux.
- [ ] Браузер: владелец добавляет вымышленную Анну в проект и ставит её исполнителем; Анна видит доску проекта, двигает этап, пишет отчёт и сообщение,
  добавляет задачу; владелец видит изменения; убранная Анна теряет проект. 1440 и 375 px.
- [ ] `CONCEPT.md` §2.16, `decisions.md`, `docs/CODEMAP.md`, `docs/OWNER-CHECKS.md`, `PLAN.md`; тег `before-2026-12-25-project-members`, коммит, пуш, выкладка.
