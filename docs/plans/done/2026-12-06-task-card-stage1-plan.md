<!-- Implementation plan of stage 1 of the task card design: whole chats by roles, the link menu, no message-link controls. -->
# Этап 1: целые чаты в задаче, «Связать», ✎ — план реализации

Основание: [дизайн](2026-12-06-task-card-tabs-design.md). Исполнение — в этой сессии, без субагентов.

**Цель:** переписка задачи — целые чаты людей в её ролях; связь задачи с перепиской — по контакту в роли;
кнопки привязки отдельных сообщений убраны; «Изменить» — иконка, «Связать» — меню.

## Ограничения
- Журнал и контракты не меняются: роли (`members` и др.) и `task_change` `add`/`remove` уже есть.
- Очередь «Чата» (`conversation.tasks`, `queue.js`) не меняется. Разбор ИИ не меняется.
- Текст интерфейса — по-русски; новый модуль `web/*.js` — в `VERSIONED` (`src/server/static.ts`, `web/sw.js`).

## Задачи

### 1. Переписка задачи без ленты «По задаче»
Файлы: `web/tasktalk.js`, `web/cardtalk.js`, `web/taskdetails.js`, `web/cardpick.js`, `test/tasktalk.test.ts`.
- `talkResolve` всегда возвращает `scope: 'chat'`; `talkNext` `scope` → всегда `chat`; при открытии — чат
  последнего писавшего с чатом, иначе комментарии (`party: null`).
- Удалить `taskThread`, `threadLabel`, `broadcastGroups`, `threadWithComments` и их тесты; рассылка нескольким —
  больше не из карточки.
- `talkPane`: без ветки «по задаче», без переключателей «Лента задачи / Вся переписка с …», без отметки
  `task-linked` и без «×» у сообщений. Чат — целиком (как и было в режиме чата).
- Плитка «Лента» → «Комментарии» (выбрана, когда `party === null`); `cardpick.feed()` → `party: null`, `scope: 'chat'`.
- Тесты: `talkResolve` открывает чат последнего писавшего (`scope === 'chat'`); `scope: 'task'` из старого
  состояния становится `chat`.

### 2. ✎ и «Связать»
Файлы: `web/taskdetails.js`, `web/taskpage.js`, новый `web/tasklinkmenu.js`, `web/details.js`, стили, `test/tasklinkmenu.test.ts`.
- `taskPage`: без «В проект» и «Изменить» (сделать проектом остаётся в «Ещё»).
- Строка названия: ○ название ✎ ⚡ (✎ → `ctx.onEdit`). Правая панель (`part: 'page'`): справа в шапке ✎ и 🔗.
  На телефоне без деления (`part: null`) 🔗 тоже в строке названия.
- `tasklinkmenu.js`: `linkMenuItems(task, handlers)` (чистая) → пункты «Контакт или чат» (→ существующий выбор
  участника, роль «Участник»), «Заметка» (→ лист заметок с поиском, выбор → `{ op: 'update', add: [noteId] }`),
  «Новая заметка» (окно заметки со связью на задачу), «Проект» (→ существующий лист «Переместить»);
  `notesToLink(views, task, query)` (чистая) — живые заметки, ещё не в задаче, свежие первыми, поиск по тексту.
  Закрытая задача — только заметки.

### 3. Связь чата с задачей — по контакту
Файлы: новый `web/chatlinks.js`, `web/chatview.js`, `web/convcontext.js`, `web/convquick.js`, `test/chatlinks.test.ts`.
- `chatTasks(conversation, tasks, now)` (чистая): задачи шапки чата — `tileTasks` плюс открытые неподшитые
  подтверждённые задачи, где сторона чата (`conversationParty`) есть в любой роли; без повторов.
- `linkPartyChange(task, party)` → `{ op: 'update', roles: { members: [...members, party] } }` или null, если
  сторона уже в роли; `unlinkPartyChange(task, party, conversation)` → снять сторону со всех ролей
  (`removeParticipant`) и `remove` сообщений этого чата из задачи (`unlinkIds`); null, если нечего снимать.
- Значок связи в шапке чата: выбор задачи → `linkPartyChange` (вместо переноса сообщений); «Убрать связь» —
  `unlinkPartyChange`. Чат без стороны (нет `conversationParty`) — как раньше, через сообщения.

### 4. Без кнопок привязки сообщений
Файлы: `web/bubble.js`.
- Убрать «☐» (метку задачи на сообщении) и «→ название ↩» под сообщением. `linkmark.js` остаётся
  (тесты), но больше не рисуется; удалить его и тест, если ничто больше не импортирует.

### 5. Документы, проверка, выкладка
- `CONCEPT.md` §2.3/§5, `decisions.md`, `PLAN.md`, `docs/CODEMAP.md`.
- `pnpm typecheck`, `pnpm test` (упавшие по ETIMEDOUT — последовательно), браузер 1440/375 на вымышленных данных.
- Коммит, push, `install.sh main`, `/healthz`.
