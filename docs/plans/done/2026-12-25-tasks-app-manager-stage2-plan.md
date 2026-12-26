# «Задачи» для людей, этап 2 — переписка исполнителя с клиентом: план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** исполнитель поручённой задачи видит в приложении переписку клиента с владельцем в окне задачи и отвечает клиенту через общий канал владельца;
владелец в Stream видит «ответила Анна».

**Architecture:** запись ответа — комментарий человека с `comment.client: true`; `ShareHub` сам находит чат клиента задачи, проверяет исполнителя,
открытую задачу и разрешение канала и пишет в журнал владельца обычный ответ владельца (`author: 'me'`, `data.outbound`) с `outbound.by: user:<id>`
— коннектор отправляет его как любой ответ. Переписка клиента приходит человеку в виде задачи (`client`), очищенной до текста и автора; окно считает
`src/share/clientchat.ts` (чистые функции + кэш на хранителя). Разрешения каналов — настройки владельца (`settings.json`).

**Tech Stack:** Node 24 + TypeScript, `node:sqlite`, PWA без сборщика, `node:test`.

**Spec:** [2026-12-25-tasks-app-manager-design.md](../2026-12-25-tasks-app-manager-design.md), «Этап 2. Переписка исполнителя с клиентом» и «Заметки-комментарии».

## Global Constraints

- Текст интерфейса — по-русски; код и коммиты — по-английски; новый файл — заголовок-комментарий, до ~300 строк; новый `web/*.js` — в `VERSIONED`.
- Журнал только дополняется; контракт меняется необязательными полями (`comment.client`, `outbound.by`).
- Каналы: по умолчанию люди отвечают только через ботов Telegram (`telegram_by`, `telegram_pl`); личные Telegram (`telegram_user_*`), WhatsApp, Viber, SMS,
  почта — выключены, включает владелец. Подпись «— Имя» для клиента — выключена по умолчанию.
- Окно: от закрытия предыдущей задачи этого клиента (последней закрытой до создания текущей; связь — тот же чат или тот же контрагент), иначе с начала
  чата; до закрытия текущей задачи. Параллельная открытая задача окно не режет.
- Переписку клиента видит только исполнитель задачи (каждый, если их несколько); владелец — всё, как сейчас.
- Отправка от человека — подтверждение (класс C), без одобрения владельца. Окно 24 часа бота действует.
- Stream не меняется, кроме пометки «ответила Анна» на сообщении и блока каналов в «Люди в приложении».
- Данные только вымышленные; полный набор — на Linux; браузер 375 и 1440 px, владелец и человек рядом.

## Review Focus

1. Клиент пишет в чат, когда задача уже закрыта — человек этого сообщения не видит, ответить в закрытую задачу нельзя.
2. Задача без чата клиента (клиент — только контрагент без переписки) — блока клиента нет, ничего не падает.
3. Повтор того же ответа после потерянного ответа сервера — одна отправка клиенту (тот же id события).
4. Владелец снял у человека исполнителя, пока тот печатал ответ — ответ отклонён (403), текст остаётся у человека.
5. В окне — файл или фото клиента — у человека видна подпись «📷 Фото» / «📎 Файл», а не пустое сообщение.

---

### Task 1: Каналы для ответов людей — настройка владельца

**Files:** Modify `src/ownersettings.ts`, `src/server/http.ts`, `src/server/clientconfig.ts`, `web/peoplebox.js`; Test `test/ownersettings.test.ts` (или существующий тест настроек).

**Interfaces — Produces:**
- `OwnerSettings.peopleReply(): Record<string, { reply: boolean; sign: boolean }>` — по умолчанию `{ telegram_by: { reply: true, sign: false }, telegram_pl: { reply: true, sign: false } }`;
  сохранённое заменяет целиком. `OwnerSettings.checkPeopleReply(value)` — ключи `^[a-z][a-z0-9_]{1,40}$`, до 30, значения `{ reply: boolean, sign: boolean }`, иначе `Error` по-русски.
- `POST /api/settings/people-reply` `{ value }` → 200 `{ ok: true }`; клиентская настройка владельца получает `people_reply`.
- `peoplebox.js`: под «Люди в приложении» — «Отвечают клиентам через»: строка на каждый известный коннектор (боты и личные аккаунты Telegram из `config.telegram.accounts`,
  WhatsApp, Viber, SMS, ящики почты) с галочками «отвечают» и «подпись».

- [ ] Тест: по умолчанию боты включены; `setPeopleReply({ viber: { reply: true, sign: true } })` → `peopleReply()` ровно это; мусор — ошибка; HTTP POST сохраняет.
- [ ] FAIL → реализация → PASS → коммит `Channels people may answer clients through, set by the owner`.

### Task 2: Окно переписки клиента — чистые функции

**Files:** Create `src/share/clientchat.ts`; Test `test/clientchat.test.ts`.

**Interfaces — Produces:**
- `clientKeys(task, eventOf: (id) => JournalEvent | undefined): string[]` — ключи бесед клиента: личные стороны ролей задачи (`tg:`, `tel:`, `mail:`, без `me`, `user:`, `name:`, `group:`)
  и беседы привязанных к задаче сообщений мессенджеров (`conversationOf` из `src/tasks/sessions.ts`).
- `windowOf(task, tasks, keysOf: (task) => string[]): { from: string | null; to: string | null }` — `from` = самое позднее `doneAt` закрытых задач того же клиента (общий ключ или тот
  же `counterparty`), закрытых до `task.createdAt`; `to` = `task.doneAt` закрытой задачи, иначе `null`.
- `replyRoute(messages: JournalEvent[]): { connector, chat_id, chat_title, last_in: string } | null` — по последнему входящему сообщению клиента (как `outboundData` в `web/outbound.js`;
  Telegram-бот — `telegram_<account>` коннектор аккаунта).
- `clientView(messages, { keeper, nameOf }): { id, ts, from: 'client' | 'keeper' | 'user:<id>', kind, text, media_note? }[]` — только текст; файл/фото — `media_note` «📷 Фото» / «📎 Файл».

- [ ] Тесты: ключи из ролей и сообщений; окно с предыдущей закрытой задачей того же контрагента и без неё; параллельная открытая не режет; закрытая текущая — `to`;
  маршрут по последнему входящему боту; файл — `media_note` (Review Focus 5).
- [ ] FAIL → реализация → PASS → коммит `The window of a client's correspondence for a task`.

### Task 3: Хаб — переписка клиента в виде задачи, ответ, уведомление

**Files:** Modify `src/share/hub.ts`, `src/share/view.ts`, `src/share/notices.ts`, `src/share/setup.ts`, `contracts/event.schema.json`, `src/contracts/telegram.ts`; Test `test/clientshare.test.ts` (HTTP, `test/shareworld.ts`).

**Interfaces:**
- Consumes Task 1 `peopleReply`, Task 2 функции. `HubDeps.peopleReply?: () => Record<string, { reply, sign }>`; `setup.ts` передаёт `settings.peopleReply()`.
- Вид задачи у исполнителя: `client: { title, channel, can_reply: boolean, why?: string, messages: clientView[] } | undefined` — сообщения бесед клиента в окне (`ts >= from`, `ts <= to`).
  `why` — «Ответить через этот канал может только владелец» / «Бот отвечает в течение 24 часов после сообщения клиента» / «Задача закрыта».
- Контракт: `comment.client: boolean` («ответ клиенту задачи»), `outbound.by` (`^user:<uuid>$`); `checkTelegram` пропускает `by` только у `author: 'me'`.
- `route` комментария с `client: true`: исполнитель (`user:<id>` в `roles.executors`), задача открыта, маршрут есть, `peopleReply()[connector].reply`, окно бота открыто — иначе 403/409
  с `why`. В журнал владельца — `{ id: event.id, kind: 'text', author: 'me', source: 'app', payload: { text: sign ? text + '\n— ' + имя : text, data: { outbound: { …route, by } } } }`;
  повтор с тем же id — ничего (Review Focus 3).
- Уведомление: новое входящее сообщение беседы клиента открытой задачи с исполнителем-человеком → ему «<клиент> · <задача>» (`clientNotices`).

- [ ] Тесты (HTTP): исполнитель видит сообщения клиента в окне, контролёр и участник «Все задачи» — нет; сообщение до закрытия предыдущей задачи того же клиента — не видно;
  ответ через бота — у владельца исходящее с `by`, одно при повторе; через Viber без разрешения — 403; задача закрыта — 403 (Review Focus 1); снят исполнитель — 403 (Review Focus 4);
  задача без чата — нет `client` (Review Focus 2); входящее клиента — push исполнителю.
- [ ] FAIL → реализация → PASS (+ `share`, `projectshare`, `taskchat`) → коммит `People answer a task's client through the owner's shared channels`.

### Task 4: Приложение — плитка клиента и ответ

**Files:** Create `web/clientplate.js`; Modify `web/taskdetails.js` (или `web/details.js` — место над «Ходом работы»), `web/composer.js`, `web/given.js`, `web/app.js`, `web/people.css`,
`src/server/static.ts`, `web/sw.js`; Test `test/clientplate.test.ts`.

**Interfaces:**
- `clientplate.js`: `clientTabs(task, state, onPick): HTMLElement | null` — «Владелец» / «Клиент: <имя> · <канал>», только если `task.given?.client_chat`… (поле `task.client` вида);
  `clientNodes(task): HTMLElement[]` — сообщения клиента (слева клиент, справа «Вы»/владелец/коллега, время), внизу `why`, если ответ невозможен.
- `given.js`: `asClientReply(entry, taskId)` — как `asComment`, плюс `comment.client: true`.
- `composer.js`: пока в задаче выбрана плитка клиента и `can_reply`, «Отправить» пишет `asClientReply`; значок заметки — как раньше комментарий задачи (с «Видно / Только мне»).
  Подсказка поля — «Ответ клиенту через <канал>».

- [ ] Тест (`clientplate.test.ts`, чистая часть): `clientTabs` нет без `task.client`; подписи плиток; `asClientReply` даёт `comment: { task, shared: true, client: true }` без `reply_to`.
- [ ] Браузер 375 и 1440: Анна открывает задачу с клиентом из бота → плитка «Клиент», сообщения в окне; ответ → у владельца в Stream исходящее; «Только мне» → не клиенту.
- [ ] Коммит `The tasks app: the client's tile and answering the client`.

### Task 5: Stream — «ответила Анна»

**Files:** Modify `web/bubble.js` (или `web/tgbubble.js` — подпись исходящего); Test `test/receipts.test.ts`/новый тест в `test/taskchat.test.ts`.

- [ ] Исходящее с `data.outbound.by` показывает «Ответила: <имя>» (`partyName(by)`) рядом со строкой канала. Тест на функцию подписи; браузер 1440.
- [ ] Коммит `Stream: whose answer it was`.

### Task 6: Документы, проверка, выкладка

- [ ] `CONCEPT.md` §2.16, `decisions.md`, `docs/CODEMAP.md` (`clientchat.ts`, `clientplate.js`), `docs/OWNER-CHECKS.md`, `PLAN.md`, статус дизайна.
- [ ] Тег `before-2026-12-25-client-chat` до первого коммита кода; полный набор на Linux; `pnpm typecheck`; отдельный проверяющий по всему изменению; коммит, push, `install.sh main`, healthz.
