# Stream

*A personal event feed: every message, call and note lands in one append-only journal, and tasks, chats and notes are
built from it. Single owner, Russian interface; a companion app lets invited people work on tasks given to them.*

Личная лента событий. Голос, текст, фото, «Поделиться», Telegram, WhatsApp, Viber, почта, звонки и SMS падают в один
неизменяемый журнал. Над ним пересчитываемые слои: беседы, задачи, проекты, заметки, контакты. Один владелец, ввод с
телефона на Android. Тот же клиент работает как приложение «Задачи» для приглашённых людей: у каждого свой журнал,
поручения, общие проекты.

## Запуск

Нужны Node 24 и pnpm.

```sh
pnpm install
cp .env.example .env   # STREAM_OWNER_TOKEN — не короче 32 символов
pnpm start             # http://127.0.0.1:3790
```

Проверки — `pnpm typecheck` и `pnpm test`. Выкладка и каналы — `deploy/DEPLOY.md` и соседние файлы в `deploy/`.

## Где что

| Что | Где |
|---|---|
| Вход для разработчика и агента, правила | [`CONTEXT.md`](CONTEXT.md) |
| Замысел и модель (источник истины) | [`CONCEPT.md`](CONCEPT.md) |
| Открытые задачи | [`PLAN.md`](PLAN.md) |
| Карта кода | [`docs/CODEMAP.md`](docs/CODEMAP.md) |
| Решения и их причины | [`decisions.md`](decisions.md) |
| Сервер, клиент, телефон | `src/` (TypeScript, Node запускает напрямую) · `web/` (PWA без сборщика) · `android/` (Kotlin) |
| Данные вместо кода, контракты | `registry/`, `contracts/` |

Репозиторий содержит только код, контракты, правила и вымышленные примеры. Сообщения, контакты и прочие данные
владельца хранятся вне git.
