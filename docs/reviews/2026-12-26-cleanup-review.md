<!-- Cleanup review of 2026-12-26: oversized files, dead code, stale docs, and the order of the cleanup. -->
# Порядок в коде и документах — обзор 2026-12-26

Запрос владельца: найти разросшиеся файлы, неиспользуемое и места, где логику приходится собирать по всему коду.
Код проверен скриптами (импорты, экспорты, классы CSS, карта кода) и выборочно вручную. Код не менялся.
Шаг 1 сделан в тот же день: в `PLAN.md` осталась неделя Done (134 → 66 КБ), 15 планов — в `docs/plans/done/`, `README.md`, старые ветки удалены.

**Итог.** Мёртвого кода мало: две заброшенные части и десяток функций. Основные проблемы другие:
1. в документы, которые загружаются в начале каждой сессии, попадает история;
2. четыре файла клиента разрослись до 450–800 строк, и в каждом почти всё занимает одна функция;
3. карта кода — плоская таблица на 300 строк. По ней не видно, как собрана задача и чем приложение «Задачи» отличается от Stream;
4. одна и та же функция-помощник скопирована в 82 файла.

Объём: `web/` — 291 модуль и 15 стилей, `src/` — 142 файла, `test/` — 207.

## 1. Документы, загружаемые в каждую сессию

| Файл | Размер | Что не так |
|---|---|---|
| `PLAN.md` | 134 КБ, из них Done — 114 КБ | 81 запись «Done» за 3–25 декабря. Через `CLAUDE.md` они попадают в каждую сессию, хотя нужны редко |
| `CONTEXT.md` → «Сейчас» | 18 КБ на весь файл | Изменения 4–24 декабря одним абзацем вместо краткого текущего состояния |

Предложение: в `PLAN.md` оставить Done за последнюю неделю, остальное перенести в `docs/history/2026-12.md`
(в git, не загружается автоматически; ссылки из записей на планы продолжают работать). «Сейчас» сократить до
10–15 строк: что работает, что идёт сейчас, где точки отката.
`decisions.md` (427 КБ) не загружается. При желании его можно разделить по месяцам, но это не срочно.

## 2. Планы и макеты в `docs/plans/`

Планы этапов, которые выполнены (Done в `PLAN.md`), — 17 файлов:
`2026-12-03-navigation-notebook-plan`, `2026-12-04-composer-editor-plan`, `2026-12-06-context-panel-plan`,
`2026-12-06-doit-gaps-email-plan`, `2026-12-06-task-card-stage{1,2,3}-plan`, `2026-12-07-calendar-plan`,
`2026-12-14-tasks-app-stage{1,2}-plan`, `2026-12-25-project-app-stage{1,2,3}-plan`, `2026-12-25-tasks-app-manager-stage{1,2}-plan`.

Замыслы, заменённые более поздними решениями:
- `2026-12-06-task-card-tabs-design` — вкладки карточки убраны 24 декабря (кат);
- `2026-12-19-task-card-v2-design` — черновик, его заменила переработка 24 декабря;
- макеты `2026-12-24-desktop-task-prototype` и `2026-12-24-desktop-task-tabs-prototype` — вкладки заменены катом в тот же день.

Замыслы, у которых все этапы сделаны (проверить перед переносом): `2026-12-14-task-views-design`, `2026-12-15-board-design`,
`2026-12-07-calendar-design`, `2026-12-24-task-module-rework-design` (осталась приёмка).
Остаются действующими: GTD (этапы 5–7), приложение задач и менеджер задач (этап 3), чат с сайтов, П14, контакты, WhatsApp.

Предложение: перенести выполненное в `docs/plans/done/` (в git) и поправить ссылки. 3 декабря похожий перенос шёл в локальный `archive/`,
но тогда ссылки из истории `PLAN.md` ломаются, а в других копиях репозитория этих файлов нет.

## 3. Мёртвый код

Модули, которые приложение не загружает, используются только тестами:
- `web/convtasks.js` — плашки задач над беседой (тесты `conversations`, `shell`);
- `web/taskchips.js` — чипы под названием задачи, их заменил `cardfields.js` (тесты `taskchips`, `taskorder`).

Функции, которые вызывают только тесты: `cardtabs.js` — `CARD_TABS`, `cardTabKeys`, `tabOfFold` (вкладки убраны 24 декабря,
работает только `openingFold`); `taskcard.js` — `nextStep`; `boxes.js` — `boxCounts`; `goals.js` — `goalTasks`, `goalByName`;
`kinds.js` — `stageAfter`; `personcard.js` — `samePoints`, `splitList`; `projectapp.js` — `projectAppTasks`; `snooze.js` — `composeUntil`;
`taskactions.js` — `actionsFor`; `tasklist.js` — `listCount`; `contactacts.js` — `reachOptions`; `db.js` — `cachedEvents`;
`boardviewpanel.js` — `viewSummary`; `queue.js` — `SECTION_TITLES`; `tasktalk.js` — `NO_CHAT`.
Каждую нужно открыть: если функцию проверяет тест как часть правила, её можно оставить.

Экспорты, которые нигде не используются: `emaillist.entryText`, `icons.ICON_NAMES`, `projectpanel.projectLine`,
`sidetask.chatKeyOf`, `taskactions.actionLabel`, `tasklist.emptyTasks`, `src/email/types.ts` — `MailFiles`, `MailMedia`.

Прочее:
- `src/server/http.ts` — неиспользуемый импорт `composerConfig`;
- `src/tasks/topicsgone.ts` — разовая миграция от 24 ноября; запускается при каждом старте и ничего не пишет повторно.
  Её можно убрать вместе с вызовом в `src/main.ts`; на сервере она давно выполнена;
- классы CSS, которых нет в разметке: `feed.css` — `continue-link`, `continue-chip`, `danger-link`, `conv-link-icon`, `conv-add-icon`,
  `conv-tunlink-icon`; `panels.css` — `plus-item-label`, `plus-item-icon`; `screens.css` — `task-due-label`, `task-when-close`,
  `details-project-pick`, `card-description-form`, `task-internal-people`, `card-recheck-run`, `card-cut-body`;
- папка `safe/` в корне (вне git; оказалась не пустой — не открывалась).

## 4. Разросшиеся файлы

| Файл | Строк | Где резать |
|---|---|---|
| `web/app.js` | 788, 91 импорт | `main()` — около 390 строк проводки; две шапки-комментария (вторая под импортами). Швы уже отмечены комментариями: задача (отчёты, работы, виды, поручение), ввод (✨, найденные даты, «+»), навигация (нижняя панель, свайпы, ярлыки), уведомления и возвраты из Google и push |
| `web/details.js` | 696 | `setupDetails` — одна функция около 620 строк. Вынести: правую панель по контексту (основа и карточки поверх), задачу на компьютере (`side` / `page` / `talk`) |
| `web/composer.js` | 481 | `setupComposer` — около 450 строк: режимы, отправка, вложения, получатели |
| `web/feed.js` | 468 | `setupFeed` — около 410 строк |
| `web/screens.css`, `web/panels.css` | 66 КБ и 54 КБ | Стили разных экранов вперемешку. Разделить по областям, как уже сделано с `board.css`, `calendar.css`, `works.css` |
| `src/tasks/planner.ts` | 30 КБ | Инструкция ИИ — около 130 длинных строк русского текста внутри кода. Вынести в отдельный текстовый файл версии (`triage-v21`): код — схема и разбор, текст — данные (правило 4) |
| `src/server/http.ts` | 38 маршрутов | Продолжить вынос маршрутов по областям, как `orders.ts` и `shareroutes.ts` |
| `src/share/hub.ts` | 365 | `route()` — около 150 строк |

Строк длиннее 200 знаков больше всего в `app.js` (36), `planner.ts` (34) и `fieldsheet.js` (26).

## 5. Повторы

`function element(tag, className, text)` повторяется в 82 файлах, в 81 из них одинаково. `function button(...)` — в 38 файлах.
Предложение: общий `web/dom.js` (`element`, `button`, `iconButton`). Это около 800 строк меньше. Правка механическая,
но затрагивает 82 файла, поэтому её лучше сделать отдельным коммитом.

## 6. Карта кода

- Таблица клиента — 220 строк без групп. Файлы сервера стоят вперемешку: `src/exchange`, `src/orders`, `src/people`, `src/share` — в разделе `tasks/`,
  `src/push/*` — в таблице клиента.
- Повторы: `personcard.js` и `system.js` описаны по два раза.
- Устаревшее: поток данных — «Беседы · Задачи · Лента»; `details.js` — «Описание · Чеклист · Подробности» и беседа «по задаче»; `cardtabs.js` — вкладки.
- Не описаны: `web/theme.js`, `web/people.css`, `src/contracts/works.ts`, `src/tasks/counterparty.ts`, `src/tasks/topicsgone.ts`.

Предложение: сгруппировать клиент по областям (чат, страница задачи, списки и ящики, доска, календарь, контакты, заметки,
приложение «Задачи», система, общее). В начале каждой области — 3–5 строк о том, где вход и как идут данные. Нужнее всего два описания:
- **как открывается задача**: `details.js` → `taskdetails.js` → `taskpage.js`, `taskcut.js`, `sidetabs.js`, `panelinput.js`, `paneltrail.js`,
  `processpane.js`, `cardtalk.js`, `cardpick.js`, `tasktalk.js`, `cardfields.js`, `fieldsheet.js` — около 15 файлов после пяти переделок за неделю;
- **чем «Задачи» отличаются от Stream**: `features.js`, `appfeatures.js`, `projectapp.js`, `roleswitch.js`, `viewstate.js` на клиенте,
  `src/share/`, `src/people/`, `src/server/people/` на сервере.

## 7. Репозиторий на GitHub

`https://github.com/890su/stream` — публичный, `main` совпадает с локальным (`f45ec0e`), 3,1 МБ, 43 тега `before-*`.
- Нет `README.md` и описания. Снаружи не видно, что это и с чего начинать: точка входа `CONTEXT.md` написана для агентов.
  Предложение: короткий `README.md` — что это, как запустить, ссылки на `CONTEXT.md` и `CONCEPT.md`.
- Шесть старых веток на GitHub: `claude/ecstatic-bhabha-fd0b9c`, `claude/friendly-murdock-efb253`, `step1-journal-capture`
  (полностью в `main`), `cursor/archive-read-days-8975`, `cursor/queue-sections-8975`, `cursor/read-mark-8975`
  (на один коммит впереди, но то же самое уже есть в `main` в другом виде: `archive_read_days`, разделы очереди, отметка `read`).
  Локально — ещё `claude/doit-gaps`, `claude/ecstatic-bhabha-fd0b9c`, `claude/friendly-murdock-efb253`. Все можно удалить.
- Нет проверки при каждом пуше. Полный набор тестов надёжно идёт только на Linux (на Windows — тайм-ауты), сейчас его гоняют вручную
  на srv-150. Простой GitHub Actions с `pnpm typecheck` и `pnpm test` на Ubuntu делал бы это сам.
- Личное: ключей, токенов, файлов `data/`, `.env`, `*.local.*` и `.apk` нет ни в файлах, ни в истории. Номера в тестах вымышленные.
  Внутренний адрес srv-150 (`192.168.0.149`) упомянут в документах и деплое — снаружи он недоступен, это не утечка.
  В истории `PLAN.md` встречаются настоящие названия чатов (например, бухгалтерии в записи от 19 декабря) — при переносе истории
  убрать их из текста. Историю git это не меняет.

## Порядок работ

1. ✓ 2026-12-26. Документы, без выкладки: история из `PLAN.md`, «Сейчас» в `CONTEXT.md`, выполненные планы, `README.md`; удалить старые ветки.
   Проверку на GitHub Actions — по отдельному решению владельца.
2. ✓ 2026-12-26. Мёртвый код, `topicsgone.ts`, лишние классы CSS — тесты и выкладка. `boxCounts`, `listCount`, `cachedEvents` оставлены:
   через них тесты проверяют живые правила. Папка `safe/` не пустая и вне git — не тронута.
3. ✓ 2026-12-26. Карта кода по областям и два описания «как собрано» — `docs/architecture/`.
4. ✓ 2026-12-26. `web/dom.js` вместо 82 копий: заменены 111 одинаково работающих копий, особые оставлены.
5. ✓ 2026-12-26. Деление `app.js` (788 → 532 строки, шесть модулей рядом), потом `details.js` (690 → 104 строки: `detailstask.js`, `detailspanel.js`,
   `detailsside.js`) — по одному за сессию, с проверкой в браузере Stream и «Задач».
6. ✓ 2026-12-26 (владелец попросил сделать сразу). Инструкция ИИ — `registry/prompts/triage-ai-v21.txt` (строка для ИИ та же байт в байт); маршруты
   `http.ts` (295 → 176 строк: `airoutes.ts`, `settingsroutes.ts`, `recipients.ts`); `composer.js` (481 → 346: `composersend.js`, `composervoice.js`);
   `feed.js` (468 → 382: `feedrows.js`, `feedlists.js`); `screens.css` и `panels.css` по областям (`system.css`, `tasklist.css`, `navigation.css`, `chat.css`).
   Стили проверены сравнением вычисленных стилей каждого элемента до и после и разбором порядка правил. `src/share/hub.ts` `route()` не трогали.
