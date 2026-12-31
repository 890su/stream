# Code map

> Table of contents of the code for agents and maintainers: read this before opening files.
> Update it in the same commit when a file is added, moved, split or changes its job.
> Concept: `CONCEPT.md` (§ refs below). Rule of thumb: one file — one job, up to ~300 lines.
> How the bigger parts fit together: `docs/architecture/task-page.md` (a task opened on a phone and a computer),
> `docs/architecture/tasks-app.md` (the tasks app beside Stream).

## Data flow in one paragraph

Every input becomes an **event** in an append-only journal (`src/store/store.ts`, SQLite). Sources write events:
the PWA (`/api/events`, outbox on the device), the share target, the Android companion (`/api/phone/*`), Telegram bots
and own sessions (`src/telegram/`), WhatsApp linked devices (`src/whatsapp/`), mailboxes (`src/email/`) and the Viber
bridge (`/api/viber/*`). Owner actions are `correction` events; tasks (with roles: owner, executors, controller, author,
watchers, counterparty) are `task_change` events; projects, goals, kinds, views and filters have their own `*_change`.
A reply (a recipient chosen over the input) is an event with `payload.data.outbound` that creates an **action**
(`src/store/actions.ts`) the channel executes. The **triage** (`src/tasks/triage.ts`) batches new messages per conversation
after a quiet window and asks the planner (AI, `src/tasks/anthropic.ts`) what they mean for tasks. Everything shown is a
**projection** computed on the device (`web/feedmodel.js` over `web/projection.js`, `web/taskfold.js`, `web/conversations.js`):
the centre by the section («Чат · Задачи · Календарь · Заметки»), the section's panel left, the context right; new events reach
all devices through SSE (`/api/live`). The tasks app (§2.16) is the same `web/` on its own port with a journal per person
(`src/people/`); tasks given to people and projects shared with them go through `src/share/`.

## Server — `src/` (Node 24 runs TypeScript directly)

| File | Job | Key exports |
|---|---|---|
| `switches.ts` | connections switched off and on from the System screen (`switches.json` in the data volume); off keeps every setting | `ConnectorSwitches`, `CONNECTORS` |
| `ownersettings.ts` | the owner's settings (`settings.json` in the data volume): how the AI makes new tasks — `unconfirmed` (default) or `confirmed` (`POST /api/settings/triage-new-tasks`); quiet days before a read conversation is archived, 0–30, default 3, 0 = never (`POST /api/settings/archive-read-days`, sent as `conversations.queue.archive_read_days`) | `OwnerSettings`, `TriageNewTasks` |
| `secrets.ts` | keys entered on the System screen (Google client, bot tokens): `secrets.json` in the data volume (600), over .env, never sent back, applied at once | `SecretStore`, `SECRETS` |
| `main.ts` | entry: `.env`, store, HTTP, bots, WhatsApp (`STREAM_WA_<ACCOUNT>_ENABLED`), triage | — |
| `config.ts` | registry files loaded at start | `captureConfig`, `tagConfig`, `telegramConfig`, `whatsappConfig`, `tasksConfig`, `conversationsConfig`, `filtersConfig`, `composerConfig` |
| `ids.ts` | name-based UUIDs (idempotent ids) | `nameId` |
| `receipts.ts` | delivered / read receipts of the owner's messages (§8.4): one `receipt` event per message and state, never «delivered» after «read», sent to the open apps | `receiptEvent`, `writeReceipt`, `receiptId` |
| `read-sync.ts` | read state as one boundary per native chat (§2.5): a channel's read appends one system `read_up_to` per chat only when it passes what Stream knows (no echo); my boundaries go out once per chat, retried until sent | `nativeReads`, `nativeRead`, `flushReads`, `nativeReadId` |
| `phonecodes.ts` | one-time codes from SMS (§8.1, 2026-12-31): the code in a text (`codeOf`), the codes alive 15 minutes in memory, never journalled (`CodeBox`) | `CodeBox`, `codeOf` |
| `backup.ts` | nightly copy of DB and media, and of the tasks app: `access.db` and every `people/<id>` (§2.16) | — |
| **email/** (§8.5, deploy/EMAIL.md) | a mailbox as a channel, in this process | |
| `email/transport.ts` | the only file importing imapflow, nodemailer, mailparser: IMAP (INBOX idles, «Отправленные» on demand), SMTP send with a copy to Sent | `createMailbox` |
| `email/client.ts` | one box: reconnects, first reading of `max_age_h`, new letters, Sent poll, replies one at a time, unknown senders, state | `EmailClient` |
| `email/convert.ts` | pure: the new text (quotes cut), kept or not (known address, my thread), the event | `stripQuoted`, `keeps`, `mailEvent` |
| `email/accounts.ts` | the boxes in `email-accounts.json` (600), never listed with the password; key `email_<8 hex>` | `EmailAccounts`, `accountProblem`, `keyOf` |
| `email/types.ts` | the narrow shapes (`Mailbox`, `ParsedMail`, `MailAccount`) | types |
| **contracts/** | | |
| `richtext.ts` | structured rich-document types, allowed event kinds and agreement with the plain-text fallback | `RichDocument`, `richText`, `checkRichText` |
| `validate.ts` | Event type + JSON Schema interpreter | `JournalEvent`, `validateEvent` |
| `correction.ts` | owner corrections: ops (incl. the queue's `snooze` with `until`, `requeue` and their undo, and `read`), link targets | `CORRECTION_OPS`, `checkCorrection*` |
| `email.ts` / `review.ts` | a letter only from source email, a reply to a box needs an address and a subject, address marks; the day review is the owner's and no message | `checkEmail`, `checkReview` |
| `receipt.ts` | a `receipt` is written by Telegram or WhatsApp (author system), points at my own message, carries no text | `checkReceipt`, `checkReceiptTarget` |
| `works.ts` | work lines and their types (§2.14): flat parameters under short keys, a known currency, ids and parameters not repeated in a change | `checkWorks` |
| `tagging.ts` / `phone.ts` / `telegram.ts` / `viber.ts` / `whatsapp.ts` / `task.ts` | kind-specific payload rules (task: closing report by the registry; Viber and WhatsApp: replies by phone only) | `check*`, `whatsappAccountOf` |
| `contactlinks.ts` | owner-only relationship updates checked against current contacts, previous decisions and direct messages in the insert transaction | `checkContactLink` |
| **server/** | | |
| `http.ts` | auth (owner, phone and Viber tokens), the order of the routes, starts bots, WhatsApp clients and triage; the routes themselves live beside it | `createApp` |
| `airoutes.ts` | the ✨ buttons: `/api/triage/again`, `/api/ai/draft`, `/api/tasks/report/read`, `/api/tasks/works/read`, `/api/tasks/:id/recheck` | `aiRoutes` |
| `settingsroutes.ts` | System screen switches and settings: `/api/connectors/:id`, `/api/settings/*` | `settingsRoutes` |
| `recipients.ts` | `GET /api/recipients`: chats to write to, phones from Telegram, accounts found by number | `recipientsRoute` |
| `events.ts` | `/api/events` POST/GET; descending history with `before`, forward recovery with `after` (exclusive server receipt time), notifies `http.ts` of new events | `events` |
| `media.ts` | `/api/media/<sha256>` | `media` |
| `share.ts` | Android share target | `share` |
| `phone.ts` | `/api/phone/*` calls, SMS, notes (§8.1); `code` — a one-time code SMS into the memory box (`src/phonecodes.ts`), signalled `codes`; `sms-read` exchanges recent incoming SMS IDs and native read flags; SMS out — `actions/next` (held up to 50 s, the phone's pulse; a send not confirmed in 10 min fails) and `actions/<id>` (the phone's report) | `phone`, `phoneEventId` |
| `viber.ts` | `/api/viber/*` for the Viber bridge on the agent desktop: messages, pulse, reply actions one by one, hello, read state from Viber's base (`reads`: a chat's boundary, ✓✓ on my messages; `sent`: a reply's token) (deploy/DESKTOP.md) | `viber`, `viberMessage`, `desktopScreen` |
| `viberscreen.ts` | the desktop's screen for the System screen (owner, 2026-12-18): the last PNG in memory, shot only while the owner looks (3 min), the owner's clicks handed to the bridge once — Viber's login QR after a new phone; test `viberscreen` | `ViberScreen`, `viberScreen` |
| `email.ts` | `/api/email/accounts`: the boxes (never a password), add, remove; one client per box | `createMail` |
| `secrets.ts` | `/api/secrets`: the keys of the System screen — list what is set (never a value), set one, remove one | `secretsRoute` |
| `connectors.ts` | the connections running in the server — Telegram bots, WhatsApp clients, the triage, Google — started, stopped and restarted by keys and switches; switching is written to the feed | `createConnections` |
| `google.ts` | Google Calendar routes and signed OAuth callback shared with Google Contacts; distinct grants and token stores; calendar events for «План», show/hide, disconnect and health | `createGoogle` |
| `google-contacts.ts` | Google Contacts account setup (accounts told apart by e-mail, no side) and polling. Serializes per-account automatic sync and copy operations and publishes new journal events | `createGoogleContacts` |
| `telegramuser.ts` | `/api/telegram-user/<account>/qr` (the sign-in QR as a PNG), `/password` (the cloud password, once, never kept) and `/groups` (the account's groups from the session, the owner's «Читать» / «Не читать») | `telegramUserRoute` |
| `whatsapp.ts` | `/api/whatsapp/<account>/qr`: the linking QR as a PNG while WhatsApp waits (System screen) | `whatsappQr` |
| `system.ts` | `/api/system`, retries, trust; state notes — an error or a silence becomes a note only when it lasts (`state_note_after_s`), «снова работает» only after a note | `system`, `stateChanged`, `actionChanged`, `watchSilence` |
| `live.ts` | SSE `/api/live` | `LiveFeed` |
| `static.ts` | versioned client files `/v/<build>/` | `VERSIONED`, `staticFile` |
| `body.ts`, `errors.ts` | request body, JSON reply, `HttpError` | |
| `orders.ts` | the order bots in the app (§2.15): a worker per connector of `registry/orders.json`, `POST /api/orders/send` | |
| **store/** | | |
| `store.ts` | events (append-only), media, derived stores | `JournalStore` |
| `schema.sql` | tables: events, media, actions, source_status, tg_*, triaged, ai_usage, phone_lookups; expression indexes for lookups by kind, reference, Telegram chat and forward, letter, Viber chat (test/store-indexes.test.ts) | |
| `actions.ts` | outbound actions: create from event, durable `send_at` eligibility, take, finish, cancel, retry | `ActionStore` |
| `status.ts` | pulse / state of sources (System screen) | `StatusStore` |
| `lookups.ts` | the background number checks' answers (`phone_lookups`): per number, channel and asking account | `LookupStore` |
| `email.ts` | whether a letter answers one the journal has (kept, or sent from the feed) | `EmailQueries` |
| `receipts.ts` | which own messages a receipt is about: Telegram — own messages and done replies of a chat up to a number since a time; WhatsApp — the reply sent as a message id | `ReceiptQueries` |
| `read-sync.ts` | the `read_marks` table: my, the channel's and the sent boundary per native chat, kept on append and seeded from older marks when empty; Telegram inbox lookup, WhatsApp keys and mail Message-IDs up to a boundary | `ReadSyncQueries` |
| `search.ts` | the server's part of the one search (§5): an in-memory index of every message's chat and current text (edits replace, deletes hide), read on from the last seen record; `/api/search` | `SearchQueries` |
| `telegram.ts` | exclusions, forward origin, albums, 24 h window | `TelegramQueries` |
| `viber.ts` | my own Viber message read back again with another key (its OCR'd time read differently): the one already written | `ViberQueries` |
| `connections.ts` | bot connections, owner trust, groups: the bot's and the owner's choice from the session (`tg_follow`, wins over the bot's rule) | `ConnectionStore` |
| `recipients.ts` | address book of the «кому» row: chats, bot groups, pins, frequency, 24 h window (`/api/recipients`) | `RecipientQueries` |
| `triage.ts` | pending messages, all messages since a time (sessions), task events, context-only results, AI spending | `TriageStore` |
| `ailog.ts` | the AI log: triage runs (input and output gzipped, wiped after `ai_log.keep_days`) and decisions with reasons; the owner's answers settle them as they are appended (`observe`); week numbers (`stats`) | `AiLog` |
| `contact-queue.ts` | Durable pending edits per person and account, common field values, create markers and the default account | `ContactQueue` |
| `google-contacts.ts` | per-account cursors and source copies; JournalStore commits them with derived contact events in a single transaction | `GoogleContactStore` |
| **telegram/** (§8.2) | | |
| `bot.ts` | one account bot: `getUpdates` loop, update handling, sending (personal chats via business connection, groups as the bot), health | `TelegramBot`, `sendError` |
| `convert.ts` | Bot API message → ingest item (files, forwards, service text) | `toItem` |
| `ingest.ts` | item → journal event: ids, authors, replies, edits, deletions, echoes | `ingest`, `markDeleted` |
| **telegram/user/** (§8.2.1, deploy/TELEGRAM.md) | the owner's own session of an account through TDLib, in this process, beside the bots | |
| `client.ts` | one account: sign-in by QR and the cloud password (the QR and password state as the channel's state), updates → journal through `ingest.ts`, the owner's replies sent as the owner (the bot's connector, no 24 h window); `ready` makes the bot leave the replies to it | `TelegramUser` |
| `convert.ts` | TDLib message → the bot's item (same event id: the message number shifted down by 2²⁰), files, forwards, albums, replies | `toItem` |
| `directory.ts` | chats and people asked from TDLib and kept: a person or a group is read, never a bot, Saved Messages, a channel or a secret chat | `Directory` |
| `identity.ts` | whose user a session signed in as (the account's bot connection, the other sessions); a wrong one's copies are retracted from the feed by corrections (`reason: wrong_account`) | `wrongUser`, `rejection`, `retractCopies` |
| `receipts.ts` | `updateChatReadOutbox` («read up to N») → `read` receipts of the owner's messages of the chat within `user.receipt_days` | `readOutbox` |
| `send.ts` | one send: the pending message, the outcome by `updateMessageSendSucceeded` / `Failed`, Russian reasons | `sendText`, `Outcomes`, `sendError` |
| `tdlib.ts` | the only file importing TDLib (`tdl` + `prebuilt-tdlib`), quiet log | `createTdlib` |
| `types.ts` | the narrow shapes (`TgApi`, `TgFiles`, `ChatInfo`), message number helpers | types |
| **whatsapp/** (deploy/WHATSAPP.md) | Baileys as a linked device on the owner's number, in this process | |
| `client.ts` | one account: connection and reconnects (an unscanned QR waits quietly until the System screen asks, `requestQr`), QR and pulse as the channel's state, incoming and own messages, the last `history_h` of the history sent at linking, replies by phone (never twice) | `WhatsAppClient` |
| `convert.ts` | Baileys message → item: personal chats only, phone from the address, `remoteJidAlt` or the LID cache, files | `toItem`, `bareJid`, `phoneOfJid` |
| `ingest.ts` | item → journal event (id by WhatsApp message id and direction) | `toEvent`, `messageEventId` |
| `receipts.ts` | WhatsApp statuses → receipts: the own message by WhatsApp's id (written on the phone, else a reply sent from the feed) | `applyReceipts` |
| `socket.ts` | the only file importing Baileys: auth state, no online presence, quiet logger; `messages.update` statuses of my messages → receipts | `createSocket`, `updateOf`, `receiptsOf` |
| `types.ts` | the narrow shapes the rest works with (`WaSocket`, `WaMessage`, `WaItem`) | types |
| **google/** (deploy/GOOGLE.md) | Google Calendar and Contacts using the owner's Google client | |
| `people.ts` | Google Contacts read client (P7 stage 2): complete paginated change sets, deletion notices, and full sync after cursor expiration | `readContactChanges` |
| `contact-sync.ts` | Compare an existing Google contact and a source record. Validate `contracts/contact-sync.schema.json`, gate PATCH by grant and fresh source etag, append selected imports. Tests in `test/contact-sync.test.ts` | `compareContact`, `syncContact` |
| `contact-auto.ts` | Owner-only write scheduling, per-field conflict detection and background Google updates with no replay of historical events | `trackEdit`, `flushContacts` |
| `contact-account.ts` | Save to one account, verify a move, delete one exact copy. Uses `contracts/contact-account.schema.json`, tested in `test/contact-auto.test.ts` | `accountOperation`, `createCopy` |
| `contact-import.ts` | matches Google copies by identity, phone or email; guards manual fields and produces contact changes and candidates for review | `planGoogleImport` |
| `oauth.ts` | signed state, sign-in URL, code → tokens, refresh tokens per account in the data volume (mode 600), access tokens cached; revoked → `NeedsLogin` | `GoogleAccounts`, `authUrl`, `exchangeCode`, `signState` |
| `calendarsync.ts` | pure: a task as an event of «Stream», an event read back, one reconciliation round against the last agreed | `specOf`, `remoteSpec`, `reconcile` |
| `calendarwrite.ts` | create, change, delete, list one calendar's events, make a calendar | `CalendarWriter`, `eventProblem` |
| `streamcalendar.ts` | the «Stream» round: find or make the calendar, apply the plan, keep `google-calendar-sync.json` | `StreamCalendar` |
| `taskssync.ts` / `titletime.ts` / `gtasks.ts` / `googletasks.ts` | Google Tasks ⇄ my untimed tasks (docs/plans/2026-12-31-google-tasks-design.md): pure — a task as a Google task, one round (`tspecOf`, `reconcileTasks`, `taskFromRemote`); a time written in a Google title («14:00 …») — the task's time (`titleTime`); HTTP to the Tasks API (`TasksClient`); the round — the account, lists as projects, the plan applied, `google-tasks-sync.json`, `state()` for «Система», `on()` for the calendar | `GoogleTasks` |
| `calendar.ts` | the poll: calendar lists and events of the visible calendars over `window_days`, a shared calendar once, shown/hidden kept in `settings.json`, last good events kept on errors | `CalendarPoller`, `normalizeEvent` |
| **tasks/** (§2.8) | | |
| `planner.ts` | planner interface and structured results; the instruction text (v21) — `registry/prompts/triage-ai-v21.txt`: tasks (a repeat of a closed record — `repeat_of`), optional `conversation_only` ids, `questions` when unsure where messages belong; directive tags on messages | `Planner`, `PLAN_SCHEMA` |
| `streams.ts` | which stream a message belongs to and the quiet window of a stream | `streamOf`, `quietOf` |
| `triage.ts` | batches per conversation (`sessions.ts`) after the quiet window of its channel (none for a message with a directive tag), the last session of the conversation as context and the one before on the AI's `need_earlier` (v19, at most `earlier_max`), the interlocutor's records (`triagecontext.ts`), directive tags on messages; writes what `triageapply.ts` decides (task changes, proposals, questions in the `triage_result`), every run and decision into the AI log, budget; `rerun` — a session again after a directive tag or my answer in words to a question (planner `owner_answers`), `secondLook` (also for «✨»), one look at a time (`locked`) | `Triage`, `streamOf`, `quietOf` (re-exported) |
| `triageapply.ts` | v21 rules per planned outcome: an open record — system `link` (not messages the owner took out) and a proposal of content only (items, title unless owner-named, due, «done» with report, project, counterparty); a closed one — only a link, a new record only on the AI's `repeat_of`; done work — a done record with its report draft, never unconfirmed and not made twice (`doneWork`); unknown `task_id` — new; questions with known options only; roles of new records; `#поручить` — one known person as the executor and the AI's `draft` in the new record (a proposal on an open one), else a question with the known people that fit, «Сделаю сам», «Не поручать» (`knownPerson`, `candidates`, `directed`); executors by name resolved (`rolesFor` `resolve`) | `applyPlanned`, `questionsOf`, `ownerRemoved`, `rolesFor`, `checklistChange`, `projectChange`, `reportDraft` |
| `directive.ts` | the owner's orders to the triage: directive tags (`registry/tags.json` `directive`) the owner put (not `tagging.auto` unless kept in an edit); a correction that adds one to a triaged message; an answer in words to a question → its session again | `directiveOf`, `directivesOf`, `directiveAdded`, `ownerAnswerOf` |
| `assignee.ts` | `#поручить` executors by name: the directory's people with a conversation a name fits, one → that person's party, several → question options | `peopleNamed`, `resolveExecutor`, `candidatesFor` |
| `retriage.ts` | «✨ Разобрать заново»: the open conversation's last session to the triage again; the AI's unconfirmed tasks, waiting proposals and questions there are replaced (cancelled by the system / `withdrawn` in the new result, `replaced` in the AI log) and its links (v21 only: no `processor`) the owner has not touched taken back, after the new look succeeds | `retriage`, `secondLookOf`, `waitingProposals`, `systemLinks` |
| `recheckplan.ts` | «✨ Сверить с перепиской» (recheck-ai-v1): what the rechecker is shown (the record, its neighbours, its conversations with `in_record` / `owner_linked_elsewhere`) and answers (`add`, `remove`, `rename`, `due`, `items`, `status`, `merge`), the schema without unions (`restoreRecheck` maps "" to null), the instruction | `Rechecker`, `RECHECK_SCHEMA`, `RECHECK_INSTRUCTIONS`, `restoreRecheck` |
| `recheck.ts` | the record's conversations from the session before its first message (≤ `max_batch` × 3: its own, then each conversation's session before it, then the newest) to the rechecker, with what the owner rejected before; its answer → proposals of one `triage_result` with `recheck` (a merge closes the duplicate in `also`; unknown targets dropped; messages the owner put elsewhere never `add`); nothing applied; budget, AI log (`recheck` decisions), a new pass withdraws its waiting ones; `POST /api/tasks/:id/recheck` | `recheck`, `toProposals` |
| `draft.ts` | registry-controlled text transformations with validated style/language options, plus ✨ «Подсказать ответ» and «Перевести»: the conversation's latest messages (up to 30) and what is typed to the AI, the text back; spend and AI log, nothing in the journal (`draftAssist`, `draftMessages`, `DRAFT_PROCESSOR`) | |
| `reportread.ts` | «✨ Разобрать» in the closing report (`report-ai-v1`): the fields the AI fills (`readableFields`), the schema of strings (`reportSchema`), `REPORT_INSTRUCTIONS`, `restoreValues`, `readReport` (budget, usage, AI log; nothing written to the journal) | |
| `workread.ts` | a phrase of the work log → typed lines (`works-ai-v1`, `POST /api/tasks/works/read`); writes nothing itself | |
| `triagecontext.ts` | which records the triage shows the AI: all of the interlocutor's (by conversation, role party, counterparty), closed within `reopen_days`, plus `others_in_context` recent open ones of others | `interlocutorRecords`, `Interlocutor` |
| `sessions.ts` | pure: the triage's conversation of a message (as in the queue: a chat, one number across calls, SMS, Viber, WhatsApp, my notes), sessions split by `session_gap_h`, the last session and steps back (`contextSessions`) | `conversationOf`, `sessionsOf`, `contextSessions` |
| `anthropic.ts` | AI planner (Claude Haiku 5.5, structured output), the rechecker of «✨ Сверить с перепиской» and the namer of hand-made tasks | `anthropicPlanner`, `anthropicRechecker`, `anthropicNamer` |
| `namer.ts` | titles «Контрагент: суть» (`TITLE_RULE`, shared with the planner); tasks the owner made by hand are named once by AI after 10 s unless he named them | `nameTasks`, `unnamed`, `TITLE_RULE` |
| `counterparty.ts` | the counterparty of a planned task: the planner's known active choice when the task has none, else up to three options and a name for a new one; an existing counterparty stays | `counterpartyChange` |
| `messages.ts` | planner message context: text after edits, sender, direction and forward metadata | `describe`, `from`, `messageDirection`, `hasForwardOrigin` |
| `fold.ts` | tasks as fold of `task_change` (server side, checklist `items`, `owner_titled`, recurring settings); old tasks get roles from `assignee` | `foldTasks`, `isOpen` |
| `repeat.ts` | advances dates and derives create, cancel and restore events for the next occurrence; the store writes them with the original task change | `nextOccurrence`, `repeatChange` |
| `projects.ts` | projects as fold of `project_change` (server side), the default project of a stream (`defaultProject`, by `sources`) | `foldProjects`, `defaultProject` |
| `parties.ts` | parties and roles: pattern, author → party, incoming call / SMS → caller, phone number form, default controller (client copy `web/parties.js`) | `isParty`, `partyOf`, `partyOfEvent`, `phoneNumber`, `defaultController` |
| **contacts/** (P7) | | |
| `fold.ts` | original records for Google import and combined contacts for lookups, counterparties and points | `sourcePeople`, `foldPeople`, `foldCounterparties`, `personOf`, `peopleOf` |
| `lookup.ts` | background number checks (owner, 2026-12-15; switch `phone_lookup`, off by default): each directory number once per 90 days, recent chats first — Telegram by number from the own sessions, WhatsApp whether it has an account; 20 / 50 a day per account, evenly, a day's pause on «too many requests»; the System card's numbers; found Telegram as `/api/recipients` chats | `PhoneLookup`, `directoryPhones`, `nextPhone`, `due`, `floodSeconds`, `lookupFacts`, `foundChats`, `withoutWhatsapp` |
| **exchange/**, **orders/** (§2.15) | another system's states by a registry table; the link with an order bot | |
| `src/exchange/states.ts` | pure: the states of another system in ours by its registry table — status, closed, stage forward (`stateOf`, `isClosed`, `stageTo`) | |
| `src/orders/` | the link with an order bot (§2.15): `client.ts` — its `/stream/*` entry, `sync.ts` — pure: an order → the task's change, works → the sheet, `orders.ts` — `OrdersWorker` (poll, take, send); routes in `src/server/orders.ts`, connectors in `registry/orders.json` | |
| `src/taskactions/` | shared command foundation (§2.18): `contracts.ts` loads schemas/registry and checks inputs; `service.ts` authorizes, serializes and recovers local and external commands. Same HTTP entry on both servers in `src/server/taskactions.ts` via `shareroutes.ts`; wiring in `share/setup.ts` and `server/http.ts` | `TaskActions`, `validateCommand` |
| `src/store/taskcommands.ts` | durable command requests and final receipts in each keeper's journal database; stable actor identity/name, duplicate-body check, pending recovery | `TaskCommandStore` |
| `registry/task-actions.json`, `contracts/{task-command,task-actions,task-command-result,order-command,order-command-result}.schema.json` | action definitions, permitted states/actor roles/forms, internal transitions and checked API/wire contracts | |
| `docs/architecture/task-actions.md` | implemented task-action API, identity setup, authorization, retries and the 890 bridge; `test/actionworld.ts` is its fictional two-app/bot fixture; `test/taskcommands.test.ts`, `test/ordercommands.test.ts` test the API; `scripts/check-order-command-bridge.ts` checks real Python HTTP on loopback | |
| **Tasks app: people/, share/, push/** (§2.16) | invited people, their journals, given tasks and shared projects, notifications — how it fits together: `docs/architecture/tasks-app.md` | |
| `src/people/` | the tasks app's people (§2.16): `access.ts` — invitations, device codes, tokens (hashes in `access.db`), `spaces.ts` — a journal and a live feed per person, `export.ts` and `zip.ts` — «Скачать мои данные» | `AccessStore`, `Spaces`, `exportOf` |
| `src/server/people/` | the tasks app's own server and port (§2.16), without the owner's routes: `app.ts` — the router, `guard.ts` — what a person may write, `me.ts` — name, devices, export, deletion | `createPeopleApp`, `guardEvent` |
| `src/server/people-admin.ts` | the owner's `/api/people`: invite, a new link, close and open the access, drop a device | `peopleAdmin` |
| `src/share/` | a task given to a person (§2.16): `hub.ts` — who has what, where a change goes, the signals; `view.ts` — what the person sees, built by `web/sharefields.js`; `split.ts` — shared and personal parts of a change; `notices.ts` — whom to tell what; `members.ts` — which task of a project a member reaches (`accessOf`, `memberProjects`; the rule is `web/projectaccess.js`); `memberindex.ts` — each keeper's projects and tasks folded until the journal changes; `clientchat.ts` — the window of a task's client correspondence, the reply route (pure); `clientindex.ts` — each keeper's conversations by key, the executor's view of the client, the answer, the notice; `setup.ts` — all together | `ShareHub`, `viewFor`, `splitChange`, `splitProjectChange`, `MemberIndex`, `createShare` |
| `src/server/shareroutes.ts` | `/api/shared` and `/api/push`, the same for Stream and the tasks app | `shareRoutes` |
| `src/server/clientconfig.ts` | `/capture-config.json` for Stream and for the tasks app | `ownerClientConfig`, `peopleClientConfig` |
| `src/push/` | Web Push: `store.ts` — subscriptions, quiet hours, the queue (`access.db`), `pusher.ts` — keys, sending, retries | `PushStore`, `Pusher` |
| `src/push/chatnotices.ts` | New messages of the owner's private chats → Web Push at once and after 1, 3, 7, 15, 30 min while unread (`read_up_to` clears its native chat up to that message and cancels their queued pushes; legacy `read` / archive / snooze / answered on the newest, or my message, stops the chat); groups, letters, history read back stay silent; the count of such chats goes as `badge` | `ChatNotices`, `REPEAT_MIN` |
| `src/push/reminders.ts` / `src/tasks/zones.ts` | Rings reminders from every journal once, by the person's clock (`reminders_rung` in `access.db`); wall time of a zone and back | |

## Client — `web/` (plain ES modules, no bundler; new module → `VERSIONED` in `src/server/static.ts` and `web/sw.js`)

By area; each area starts with where it begins and how data flows through it.

### Shell and navigation

Entry `app.js` wires everything; `feed.js` draws the centre by the section, `details.js` the right panel, `drawer.js` the left one. A section press goes through `panelnav.js`; the top bar through `viewswitch.js`. What this copy may show — `features.js` (see «Tasks app»).

| File | Job |
|---|---|
| `index.html` | markup of the single screen, dialogs and panels |
| `styles.css` → `feed.css` → `panels.css` → `navigation.css` → `chat.css` → `person.css` → `tasklist.css` → `screens.css` → `system.css` → … → `wide.css` | styles, loaded in this order (cascade: a rule moved between sheets must keep its place against rules of the same weight — `index.html` is the order); `navigation.css` — the top bar, the left panel, the bottom sections, ⋮; `chat.css` — an open conversation, calls, Telegram, delivery; `tasklist.css` — the task lists, projects, goals, the matrix, the edit mode; `screens.css` — the right panel, the task card and page, the action bar, «Когда?»; `system.css` — the System screen; `wide.css` — three columns from 1100 px, side widths `--left-w` / `--right-w`; an area's own sheet stands beside its modules (`board.css`, `calendar.css`, `works.css`, `people.css` — the tasks app's entrance and account, …) |
| `theme.js` | the colour theme before the page is painted: the system's, or light / dark from «Настройки», on `<html data-theme>` (a classic script in the head) |
| `layout.js` | the wide-screen breakpoint the panels follow (docked or sliding); none in node tests |
| `app.js` | entry: wires the centre, the panels (`setupPanels`), the composer, the views and the system back (`setupViews`), sync and live updates; what stands on its own is beside it — the rows below |
| `notify.js` | the message at the bottom with up to two buttons; a lone «Вернуть» / «Отменить» — the round button with a three-second ring (`notify`) |
| `msgmenu.js` | a message's menu wired to the app: reply, edit, forward, copy, split, link, archive, delete; a part of a message (textselect.js); «☑+» (msgtask.js) (`setupMessageMenu`) |
| `magicwire.js` | ✨ wired to the app: the topic, «Подсказать ответ» / «Перевести» (`/api/ai/draft`), «Разобрать заново» (`/api/triage/again`) (`setupMagicWire`) |
| `givewire.js` | «Поручить» to a person of the tasks app: a project member at once, anyone else through the window (`setupGiving` fills `giving` of given.js) |
| `projectwire.js` | what an open project and goal do for feed.js: changes, a task in a section, «+ Подпроект», «Свернуть в задачу» (`projectActions`, `goalActions`) |
| `launch.js` | what the address asks for at start: Google's answer, the share target, the icon's shortcuts, a pressed notification (`handleLaunch`) |
| `feed.js` | the centre: home (the conversation queue, queuehome.js; back from a conversation on the same tile), «Сейчас» (the dashboard), one conversation (task plaques + messages in a row), Задачи (task rows by the panel's filter), «Заметки» (notesview.js), Лента (bursts, chain lines); the open conversation doubles as the contact filter in Задачи and Лента |
| `feedrows.js` | the rows of a conversation and the Лента (a part of `feed.js`): the cached bubble per message, day pills, bursts, the channel line once per series | `rowMaker`, `messageRows`, `markSeries` |
| `feedlists.js` | the task list's choices (a part of `feed.js`): view, grouping and order per list, tags, the saved filter, unfolded sections | `listChoices` |
| `viewswitch.js` | the views of the centre and the system back: the conversation queue is the root (`backTarget` — the view under a conversation, else home; `toHome`); the one heading of the screen in the top bar (`viewHead`: the group of «Чат», the open list with count and menu button `#list-menu`, a head's name as a button with a line above (`onTitle`, `up`; a project), its buttons pressed or with a badge, a phone's «План» / «Контакты», nothing over a conversation; `setupViewTitle`). No switch by the input since 2026-11-21 |
| `contextpanel.js` | pure `contextOf` — what the right panel shows by the centre (task list → day plan, open task → its card, open chat → its selected task or else its context, the chat list → the latest contacts, chosen note on a wide screen → its editing, else a hint), `sameContext`, headings and hints (2026-12-06, 2026-12-30) |
| `drawer.js` / `favourites.js` | «Чат · Задачи · Заметки», chat directory and separate notebook filters; docked repeat opens the default, overlay press opens/switches/closes through `press`; task/source filters, gestures and history; pinned chats and conversation search |
| `searchbar.js` / `search.js` / `searchtext.js` | the one search (§5): 🔍 turns the top bar or an open chat's head into a field (`Ctrl+K`, `/`), results in the centre — the section in front first, «Чаты» (chats and messages), «Контакты», «Задачи», «Заметки»; device data plus `/api/search` in Stream; a found message opens in its chat after older pages load (`feed.loadBack`) | `setupSearch`, `searchAll`, `queryOf`, `matches` |
| `panelnav.js` | section defaults and docked/overlay press transitions (another section → its default, the section in front → the panel). `panelForView`, `panelMode`, `sectionMode`, `modePress`, `fieldScroll` |
| `panelsize.js` | the side columns' widths by dragging their inner edge on a wide screen (owner, 2026-12-15, as in Telegram), a double click — the usual width, kept in the browser (pure `clampWidths`); test `panelsize` |
| `bottomnav.js` | the bottom navigation on a phone, icons only: ⋮ · Чат · Задачи · Заметки («План» gave way to the right panel, 2026-12-06; «Календарь» — a tab of «Задачи» since 2026-12-31, a section only in the tasks app) (`setupBottomNav`, the queue's count on Чат, Задачи again — the filters, panels over the whole width); `navActive` is pure — which section is in front; `section()` — the panel the top bar names |
| `plusmenu.js` / `plussheets.js` | the one «+» of every section: the round button and its list Задача · Заметка · Проект · Контакт · Чат (`setupPlusMenu`, `popup`, `settled`); the sheets of a project, a contact and a conversation (`setupPlusSheets`; pure `contactDraft`, `typedNumber`, `chatChoices`) |
| `popmenu.js` | a small menu under a button (`popMenu(anchor, items)`: icon, label, quiet hint; 48-px rows; outside tap, Escape and the system back close it) — the top bar's ⋮ |
| `dom.js` | the small DOM builders every module shares: `element(tag, className, text)`, `button(className, text, onClick, label)` (review 2026-12-26: they replaced 80-odd copies; a helper that behaves otherwise — a title, stopping the click — stays local) |
| `icons.js` | the app's one set of drawn icons (24-px grid, one stroke): `icon(name)`, `iconMarkup(name)`, `setIcon(node, value)` — a known name draws, anything else is text; boxes, conversation kinds, snooze, action bars, menus, chips use it |
| `edges.js` | where the fixed layers end: `--drawer-top` / `--drawer-bottom` (and `--center-right`, for «+») follow the top bar and the composer as the keyboard, the bottom navigation or a row over the input move them (`placeEdges`, `watchEdges`) |
| `swipe.js` | a horizontal swipe on a list item (task rows, plaques, conversation rows), only from the middle column: follow, arm, act; not a tap; with a mouse (`peek`) the pointer at an edge shows that side's action and a press runs it (`peekSide`) |
| `swipezones.js` | screen swipes by edge columns of 12 % (2026-12-30): tabs Беседы · Задачи, the left panel before them, the right one after (in the chats too); in the right panel — the card's tabs, close before the first (`zoneOf`, `swipeAction`); the right edge is on everywhere |
| `backclose.js` | the system back closes what is open on top (link window, attach menu, message actions, dialogs) instead of leaving the app: history entries per window (`createBackStack`, `watchDialogs`) |
| `holdrender.js` | redraws of the left panel, details and centre wait while an input or a list of choices there is in use (`holdRender`, `holding`); the centre redraws one at a time, a burst folds into one more (`serialRender`); live events of one chunk are cached and drawn as one batch (`gathered`) |
| `motion.js` | smooth show / hide / fold (grow, shrink, reveal, conceal, play) with a timer fallback |
| `toasthost.js` | the toast stands over an open modal window and returns when it closes — left in the page it was drawn under the window (`overWindows`, `topWindow`) |
| `settings.js` | status line, ⋮ — a menu (Настройки · Обновить сейчас · Лента), the «Настройки» screen (quiet days before a read conversation is archived; token, copying it to another device), service worker registration |
| `refreshnow.js` | ⋮ → «Обновить сейчас»: queue, live stream, journal, calendars |
| `appbadge.js` | the count of chats with unread messages on the app's icon (`setAppBadge`); takes away the notices of chats read since (pure `readNotices`) |
| `push.js` | «Уведомления» in «Настройки»: allow on this device, quiet hours |

### Journal, sync and the model

Entries are built in `shared.js`, queued in `outbox.js`, sent by `sync.js`, kept in IndexedDB (`db.js`); new ones arrive by SSE (`live.js`) and pages (`feedpage.js`). `feedmodel.js` derives everything shown from `projection.js` (messages), `taskfold.js` (tasks) and `conversations.js`, only when the journal's generation changes.

| File | Job |
|---|---|
| `shared.js` | builders of entries: message, share, correction (also `answer_question`: `question`, `option` or `answer` words), task change (both take a stable `id` / `ts`), the owner's own task (`ownTask`); `nameUuid` — a stable id from a key |
| `outbox.js` / `sync.js` / `db.js` | device queue, sending, IndexedDB; the journal's generation grows only for new non-marks, new marks are listed apart (`cachedJournal().marks`) |
| `live.js` | SSE client with reconnect and the visible tab's retry of an incomplete HTTP sync (`startFeedUpdates`) |
| `smscodes.js` | one-time codes from SMS on top of the owner's Stream for 15 minutes (`/api/codes`, signal `codes`): copy, the text on a tap, × (pure `codeRows`, `copyText`) |
| `feedpage.js` | media files and journal pages: initial directory and history to `queue.since`, separate archive and forward recovery cursors kept on the device (`feedCursor`: a reopened app asks only for what came since), `needsRefresh` after a failed catch-up |
| `feedmodel.js` | pure: what the centre derives from the journal (views, tasks, projects, directory, goals, reviews, AI proposals, conversation keys), rebuilt only when the journal's generation (db.js), the outbox, the config or the day changed; new marks are added onto it (`withMarks`) instead |
| `projection.js` | pure: events → message views (corrections; `answer_question` marks its message `decided`; read marks, receipts and delivery through `marks.js`; context-only results), sources, chats, topics |
| `marks.js` | pure: marks — what tells about a message without changing it (2026-12-30): read marks (`read_up_to` → `readUpTo`, older `read_message` → `exactRead`, `read` → `read`/`readAt`), receipts of my messages (`view.receipt`, read over delivered) and the outcome of a reply (`view.delivery`); folded in any order to the same result (`createMarks`, `addMarks`, `showMarks`, `isMark`), never make a message pending |
| `conversationkey.js` | shared, original channel key of one event before conversation splitting and note links, `conversationOf` |
| `taskfold.js` | pure: tasks from `task_change` (with history, roles, checklist — `foldItems`, `itemsProgress`, `ownerTitled`), due state, a task's messages (`taskMembers`), the task a message leads to (`taskOfMessage`) |
| `parties.js` | pure: parties and roles (mirror of `src/tasks/parties.ts`) and `partyName` — a party in words for rows, plaques and details |
| `sw.js` | service worker: shell cache, share target, background sync |

### Chat: the queue, conversations, messages

Home is the queue (`queuehome.js` over `conversations.js` / `queue.js`); a tile is `convlist.js`, its gestures `convquick.js`. An open conversation: head `chatview.js` with its selected task (`chattask.js`), messages `bubble.js`, the right panel `convcontext.js` or the selected task (`chatcard.js`), the other chats of that task `peoplerow.js`. One person's private chats join in `personthreads.js`.

| File | Job |
|---|---|
| `queuehome.js` | the conversation list on the main screen: the group chosen in the left panel as one flat list, the newest message on top, tiles of conversations that wait for nothing drawn as handled; empty «Непрочитанные» — «Всё распределено ✓ · разобрано сегодня: N»; fired note reminders as one tile on top of «Все» and «Непрочитанные» (`createQueueHome`) |
| `conversations.js` / `queue.js` | pure: messages → conversations (one per chat or number), each with `queue` — `section` `new` / `decide` / `read` / null and `unread` (`waiting` is any section). `queueOf`: unread incoming is «Новые»; no unread and the AI, an unfinished verdict or a task day is «Ждут решения»; otherwise «Прочитанные» until N quiet days (`archive_read_days`, default 3, 0 = never) or until 🗄 / a task of mine. A reply without a task stays in «Прочитанные». Unread excludes exact `read_message` targets and is incoming after the later of my handling and the message time of the latest `read` mark (deleted anchors still count; the correction's own time is only the quiet-days clock). A new incoming returns an archived conversation to «Новые»; a message of mine returns it to «Прочитанные». While the AI waits — a question «ИИ спрашивает», a proposal «ИИ предлагает правку», an unconfirmed record «ИИ предлагает задачу» — the reply does not archive (questions and proposals only from v21+, `fromV21`); a message linked only to closed or filed records is not new; «Я · мои записи» (`me`) waits only for the AI; a `requeue` lifts the moment and cancels a snooze; nothing before `queue.since` waits. `SECTION_TITLES`, `queueList` (new, then decide, then read; smallest moment first), `openAiItems` (the AI's open decisions, for archivesheet.js), `archiveList` / `handledAt` (no section, the last handled first), `handledToday`, `ownerLinked`; `isArchived`; `conversationKeys` (an own note joins the conversation it continues or answers; else a note in a task of its own → `task:<id>` (not while a v21+ AI record of it is unconfirmed); a split message and its chain → `split:<id>`); `withWhom` |
| `readchat.js` | pure, shared with the server: the native chat of a message (`tg:`/`wa:`/`mail:`/`phone:`/`viber:`), its place in it, the read boundary of each chat (`readChat`, `position`, `boundaries`, `readByBoundary`, `incomingMessage`) |
| `convfilter.js` / `convgroups.js` | the groups of «Беседы» — Все (everything but «Архив») · Непрочитанные · Ждут решения · С задачами · Прочитанные · Архив (`CONV_FILTERS`, `filterConversations`, `filterCounts` — fired note reminders count as one in «Все» and «Непрочитанные», the device-kept `convFilter`); the left panel's rows with counts (`convGroupNodes`) |
| `chatdirectory.js` / `organizations.js` | live chat rows like the queue's tiles — time, unread badge with the wait under it, or the bell (`onRemind`) — and group-aware search (`sidebarChats`), contacts and organizations below chat groups. Display-only membership from counterparty roles and Google company fields, expandable paginated groups, search and unassigned contacts. `chatDirectoryNodes`, pure `organizationList` |
| `convarchive.js` / `scrollpin.js` | paging of the conversation list: 30 rows, «Загрузить ещё» and growing on scroll down (`createArchive`); keeping the row read across a redraw (`rowOnScreen`, `putBack`) |
| `convlist.js` | a tile of the queue: left — channel icon + caption, contact, the task line (tilespread.js), two lines of the last message; right — time, unread badge, hourglass with the waiting time (no buttons: swipes); a small line «контрагент · метки» — or «❓ …», the AI's newest waiting question, read from the questions directly (`tileFacts`, `tileTask`, `pickTask`, `convRow`) |
| `tilespread.js` | the task line of a queue tile — it only shows and leads: one task's title after a mark box, or «Активных задач: N ⌄» spreading the titles; a tap opens the task's card; one tile spread at a time, kept across redraws (`tileTaskLine`); `tileTasks` (order) is in convlist.js |
| `convquick.js` | actions on a queue tile: swipe left — to the archive (through archivesheet.js while the AI has open decisions; `archive` resolves to true once archived), a long press or the bell — the snooze tiles (snoozetiles.js); an archive tile either way — back to the queue (`decorateArchived`); right — confirm the AI's task, open the owner's or make one from what waits (`swipePlan`); the open conversation's acts — ⏱ `snooze`, `requeue`, `newTask`, `link`, `unlink`, `unlinkTask`, `done` — each with «Вернуть»; `anchorOf`, `sourceOf`, `readMarks` (exact incoming targets actually drawn in Stream; `createReadTracker` shares visibility, history cutoff and deduplication across chat surfaces), `readMark` (legacy tasks app) |
| `snooze.js` / `snoozetiles.js` | «⏱ Отложить»: choices by the time of day (`snoozeOptions`), the popover (`snoozeMenu`), a date from the system picker; the row in place of a left-swiped queue tile: dials ⏱ minutes and 🌗 / 📅 — one time wheel through the parts of the days ahead (`swipeChoices`, `timeSlots`, `turnIndex`, `turnDay`; `snoozeTiles`: the row of dials holds the finger, a dialled wheel spreads over the three places; «🗄», «✕») |
| `archivesheet.js` | «Перед архивом — решить»: the sheet 🗄 shows first while the AI's decisions are open (`archiveDecisions`, `decisionActs`, `openArchiveSheet`; items from queue.js `openAiItems`); `aiDecisionsList` — all waiting v21 questions and proposals, oldest first |
| `chatview.js` | the head of a conversation's card: who and the channel (a tap — the person), the task line (chattasks.js), the topic line (cardhead.js) and its acts with «Вернуть», «ждёт …» with ⏱ ↥ 🗄 and «≡», the folded details («Контакт», «В Telegram», «Не отслеживать»); «назад» (also the system back) or × (filter elsewhere), reply recipient or else a continuation of the last message |
| `chathead.js` | pure: the conversation's one-row head on a phone — `headParts` (the line under the name: how long it waits; whether the topic line needs its own row) and `seriesHeads` (the channel line once per series of bubbles, feed.js) |
| `chattasks.js` | the task line in the head of an open conversation: link icon, «Готово» (through donesheet.js), the selected task's title → card, «Ещё X ⌄» (one task — «+») with the spread list (done box, a tap selects the discussed task, remove the link, a new task), or the link icon and «+ задача…», which starts with the words typed in the input (`chatTaskLine`) |
| `chattask.js` | pure: the open chat's selected task (2026-12-30) — the task of its latest message (`latestTask`), else the one chosen or brought from another chat of it, first in the list (`chosenTasks`); the head, the right panel and what is sent there follow it |
| `chatcard.js` | the open chat's selected task in the right panel (2026-12-30, `taskDetails` part `'chat'`): a card edited in place, no conversation — the time fields as one strip of icons (a set one lit with its plaque), the project and the rare fields as lines or words of «Ещё», «Контакты» as the shared tiles row after row (`participantsBlock` `wrap`) and a person-plus, subtasks, «Ход работы», the report; `chatRows` — pure |
| `donesheet.js` | «Готово» of a chat's task line: «Успешно» / «Неуспешно» (`outcome`) and the report — words, «Не нужен», «Позже» (`openDoneSheet`; pure `sheetChange`) |
| `topic.js` | pure: a conversation's tasks for its head — empty, unconfirmed or real (`topicOf`); messages are not folded by task any more (2026-11-24) |
| `cardhead.js` | the topic line of a card: the AI's waiting questions (askline.js) on top and its unconfirmed offer «ИИ: «…»» with ✓ ✕ and «Почему» (`topicLine` — without a topic, as in «Я», only the questions; `reasonOf`) |
| `convcontext.js` | the right panel beside an open chat: a known person — their card (personcard.js) with the chat's acts as icons (`chatActs`: В архив · Напомнить и в архив with snoozetiles.js dials · В конец очереди) and `newTaskForm` in «Задачи»; a number nobody named — its icons, «Добавить в контакты», the chat's tasks (`convContextNodes`); pure `chatContact` |
| `personthreads.js` | Group unambiguous private chats for both lists. Resolve original keys to full history and derive separate anchors for read, archive, snooze and undo. Covered by `test/personthreads.test.ts` |
| `channelpicker.js` | Concrete recipient routes, local preference per contact, account and address selector for the open conversation — the channel icon left of the name in the head (`compact`); the round note button's one note (`noteOnce`, the prior reply comes back after it). Uses existing phone channels, Telegram recipients and configured mailboxes. |
| `peoplerow.js` | the other chats of the selected task in the head of an open conversation (2026-12-30; over the input before): one tile per other person of the task, a tap opens their chat with the task kept, «+» links an existing or a new contact (participantpicker.js `newContactOf`), the spread state and its grip; `replyChats`, `conversationTask`, `chatParties`, `viewsOfChat` |
| `taskpeople.js` / `peoplespread.js` | pure `taskPeople` — one tile per other person of a conversation's task who can be answered; the line's gesture: swipe or drag up spreads, down from the top folds (`swipeTurn`, `bindSpreadSwipe`) |
| `taskjoin.js` | a contact joins a task as a plain participant from outside its card, with «Вернуть» (`joinTask`, pure); called by «+» of the line of interlocutors through `details.addToTask` |
| `tasklink.js` | the link window of the link icon in a conversation's head: `linkCandidates` (open tasks by filter and search, the latest first), `openTaskLink` (sheet: search, filters, list, «Убрать связь»); the writing — `link` (the chat's party into the task's roles, chatlinks.js; a chat with no party — `relinkPlan` by messages), `unlink`, `unlinkTask`, `chooseLink` in convquick.js |
| `chatlinks.js` | pure: a chat's tasks by contact (`chatTasks` — its messages' tasks, then those with its party in a role), `linkPartyChange` (the party as «Участник»), `unlinkPartyChange` (out of every role, the chat's messages out of the task), `restoreChange` («Вернуть»), `hasParty`, `chatMessageIds` |
| `msgtask.js` | «☑+» under a message: the quick task sheet — title and the task card's participant tiles on a draft (the interlocutor as Участник, me in my roles, their directory counterparty); «Создать» makes the task with the message (`interlocutorOf`, `quickDraft`, `applyDraft`, `quickCreate`, `openQuickTask`) |
| `bubble.js` | forwarded source link and one message bubble (text, media, meta); no task mark or link marks since 2026-12-06 |
| `phonebubble.js` / `tgbubble.js` | call/SMS and Telegram blocks inside a bubble |
| `receipts.js` | ✓✓ доставлено / прочитано (accented) under my bubbles (§8.4): on a reply's delivery line, or its own line for a message written on the phone |
| `linkify.js` | links in message text: addresses (http, www, a bare domain of a known zone), mail, phones (9–15 digits that look like one), Telegram @nicks (pure `linkParts`; `linkify`) — bubbles, notes, rich messages |
| `textselect.js` | a part of a message: a second long press on a message with its menu open selects the word under the finger (pure `wordAt`), the phone's handles move it; with a mouse — any selection in one message; the bar «Копировать · Переслать · Цитировать · Всё · ✕» (quote — `composer.reply(view, quote)`) |
| `actions.js` | tap / long press / context menu → action panel and ops |
| `select.js` / `bulk.js` | selection mode; bulk actions on the selection |
| `versioncard.js` / `picker.js` | versions of a message (left to right); link picker |
| `channels.js` / `channelsettings.js` | channel icons: `CHANNELS` (defaults), `channelInfo(event)` (calls and SMS of a number = `phone`), `lookOf`, `channelIcon`, `channelBadge`; account index on icon, optional saved caption to its right; `conversationChannelInfos`, `channelLooksRevision`; one appearance editor per connection group, saved whole on the server (`channel_looks`) |
| `recipients.js` | recipients: address book, the chosen one's chip, items and pins for the Контакты section |
| `recipientsheet.js` | the long-press list «Кому отправить» over the input row (`openRecipientSheet`); with the heading «Канал» — a tile's channel |

### Input

One composer for every section (`composer.js`): what it creates comes from the view (`composercontext.js`), where a reply goes from the chosen chat or task; three lines and more move it into `expandededitor.js`. Sending to chats — `outsend.js` / `outbound.js`; forwarding — `forward.js`.

| File | Job |
|---|---|
| `composer.js` / `draftfiles.js` | contextual input: text, voice, tags, recipient (`chooseMany` — several chats), modes (reply, edit, continue); attachments of the draft (checks, previews) |
| `composersend.js` | sending the draft (a part of `composer.js`): words into a chosen task, a message to the chosen chats, an edit, a note, a new task, a comment or an answer to the task's client |
| `composervoice.js` | the voice message (a part of `composer.js`): recording, its bar and time, the recording queued or waiting for «Отправить» |
| `composercontext.js` | derive task fields from the selected view and filter; verify membership, fall back to review for ambiguous conditions |
| `composeractions.js` | unified create/send click and hold menu; future local datetime picker |
| `expandededitor.js` / `composer.css` | move the same draft and controls into a modal editor, restore on back; growing input and editor styles |
| `richtext.js` / `richinput.js` | safe structured-document DOM rendering and serialization; contenteditable value adapter, selection, formatting, lists, tables and shared undo/redo |
| `aieditor.js` | AI proofreading/style/translation panel, preview, explicit apply, stale-response protection and existing conversation actions |
| `tagrow.js` / `suggest.js` | tags in the row above the input (`ordered()` for the link window); with `input_suggestions` off in `registry/tags.json` only what the owner chose is shown; tag suggestions |
| `linkwindow.js` | the link window of the «связь» button: Метки · Контакты · Беседы · Задачи, likely first (`likelyConversations`, `likelyTasks`), strips and pages, a section on the whole window |
| `linkstate.js` | the conversation or task the next message goes into: its chip, continuation, recipient, adding to the task once sent |
| `outsend.js` | send to one or several chats: per-chat checks, `broadcastEntries` (one entry per chat, shared `outbound.broadcast`), `sendToChats` |
| `outbound.js` | pure: reply data for Telegram (24 h window), Viber, WhatsApp and SMS (by phone only, `phoneAnswerable`; an SMS is sent by the phone companion) |
| `forward.js` | forwarding task resolution, same-person and counterparty routes, related channels, directory search, resumable in-dialog selections and outbound copy with source `payload.ref` and task linkage; never changes the composer draft |
| `forwardsheet.js` / `forward.css` | forwarding modal for one or more texts. Preview, contacts, counterparty and task channels, destination confirmation and partial progress |
| `voice.js` | voice recorder |

### AI decisions

The triage's questions, proposals and drafts (server: `src/tasks/triage*.ts`) shown where they belong; every answer is a journal entry with an id from the question, so a repeat is the same event.

| File | Job |
|---|---|
| `askline.js` | the AI's question (v21 `ask`): «❓ текст», options as buttons, «Своими словами…» (`askLine`); pure — `askChoices` (an option naming an unknown record dropped), `answerEvents` (a link — my task change adding the messages, a new record — my task (`answerTaskId`), nothing; an option's `executor` / `draft` (#поручить) go into the record; then the `answer_question` correction on the latest message; event ids from the question, so a repeat is the same event), the first answer locks the line, `conversationQuestions` (newest first), `shortAsk` (the tile) |
| `questions.js` | pure: the AI's waiting questions (v21 `ask`) by message (`aiQuestionsByMessage`: the owner's `answer_question` correction or a later result's `withdrawn` settles one; 🗄 does not); `fromV21` |
| `question.js` | «О каком деле?» under a message: options from the triage's alternatives, the owner's pick moves or confirms; since v15 also «ИИ предлагает в задачу» with the reason, «+ Новое дело», «✕ Ни с чем» |
| `proposals.js` | pure: the AI's waiting proposals by message (`proposalsByMessage`: an owner answer, `reject_proposal` or a hand link settles one; a recheck's are not there), their options (`proposalOptions`), ✓ as events — the change and every `also`, ids from the proposal (`acceptEvents`) |
| `recheck.js` | «✨ Сверить с перепиской» in the task card: the recheck's waiting proposals by record (`recheckProposals`), their labels (`recheckLabel`), ✕ (`rejectEvent`), the list with ✓ ✕ (`recheckList`), the request and its toast (`runRecheck`, `recheckToast`) |
| `aiwaiting.js` | «Ждут решения ИИ» above the «Неподтверждённые» list in Задачи: questions (askLine) and proposals (✓ ✕) with «→ беседа»; an answer does not requeue the conversation (`aiWaitingNodes`) |
| `taskdraft.js` | the AI's draft of an assignment (`#поручить`, task `draft`): `pendingDraft` — an open task with a draft for someone of the open conversation not yet sent (my message equal to it or starting with it) or cleared (`draft: ''`); `draftLine` — «Черновик поручения: «задача»» with ✕; `draftCard` — the draft with «Скопировать» in the task card (taskdetails.js); no draft for a conversation without a reply chat; chatview.js puts the text into the input (`composer.prefill`), never sends it |
| `magic.js` | ✨ at the right of the tags row: «Создать задачу», «Завершить задачу», «Разобрать заново» (`POST /api/triage/again`); «Подсказать ответ», «Перевести» — «скоро» (`magicItems`, `setupMagic`) |

### Task lists, boxes and views

A list is drawn by `taskview.js` from the view in `viewstate.js` (box, when, whose, where) and the list's own view in the journal (`listviews.js`). Boxes are computed in `boxes.js`. Acting on a row: `taskquick.js` (mark, swipes), `tasksheet.js` (long press / right click with `taskbar.js` and `quickwrite.js`), `taskdrag.js`. On a wide screen a picked task opens beside the list (`sidetask.js`).

| File | Job |
|---|---|
| `taskview.js` | the «Задачи» centre by the view: the pulse of its tasks, one project by its sections, or a list by dates / tags / people (`taskViewNodes`); the list's name, count, view switch and menu go to the top bar (`ctx.onHead`); the matrix, years and goals draw their groups from `horizons.js` |
| `tasklist.js` / `days.js` | the «Задачи» view: sections of a list (`sectionsOf`) or groups by tag / person (`groupsOf`), a task row (mark, title, facts with checklist progress, due word — `dueLabel`); day pill labels |
| `viewstate.js` | pure: the view of «Задачи» — a GTD box (`box`, boxes.js) or when (`WHEN`: current, waiting, future, unconfirmed, done, cancelled and older ones) · whose (`WHOSE`, with `control`) · where (project, counterparty, person); the panel's filters `PANEL_FILTERS`; `applyView`, `countsFor`, `viewTitle`, `dueGroups`; an unconfirmed task only under «Неподтверждённые» |
| `viewstore.js` | device storage of the current view (and the old «Мои виды» until they move into the journal — `clearSaved`); listeners redraw (`viewStore`) |
| `viewpanel.js` | the «Задачи» panel: ⚡ Сейчас, boxes, project tree, own filters and «Ещё» (`taskShortcuts`); notebook navigation now has a section of its own |
| `listviews.js` / `listswitch.js` | Each list's own view, grouping and order: the fold of `view_change` (`foldViews`), a list's id (`listIdOf`) and view with its defaults (`listView`); the head's switch of views |
| `listmenu.js` | the «···» menu of a task list: the grouping to choose (due, time of day, priority, context, project, tags, people, none) and the tag filter (`listMenuItems`, `openListMenu`) |
| `horizons.js` | The groups of the matrix (four priority levels), «Когда-нибудь» by years and by goals, and what a drop into one writes (`dropChange`); pure |
| `boxes.js` | pure: the GTD boxes (CONCEPT.md §2.12) — `boxOf` (the task's own box: Входящие · Сегодня · Завтра · Запланировано · Следующие · Когда-нибудь · Жду · Контроль, computed from status, roles, `start`, due, `someday`; an old deferred task's reminder day is its start), `inBox` (the other boxes it stands in, owner 2026-12-31: «Завтра» SOON_DAYS days, «Запланировано» everything dated, «Контроль», «Следующие» one per project — `laterInProject` from projects.js), `PICK_BOXES` (those a change can put a task in), `boxChange` (the change a box makes), `boxGroups` (Сегодня: late and today; Запланировано: by day), `startLabel`, `startsLater` / `startsBy`; a task without a start goes by its due's day |
| `boxrow.js` | the boxes in one row over a task list on a phone, with counts; projects and «Отчёты» at its end, the calendar held at the right edge (`boxRow`) |
| `tasktabs.js` | the tabs of «Задачи» as icons — Задачи · Проекты · Цели · Календарь — at the foot of the left panel (computer) and over the bottom bar (phone); `tabOf` — the tab in front from the centre's view or a tab picked with nothing open yet; app.js `openTaskTab` / `drawTaskTabs` |
| `boxmenu.js` | a long press on the «Задачи» tab lifts the column of boxes (Сегодня · Входящие · Следующие · Завтра · Запланировано · Когда-нибудь · Жду) with counts (`boxMenuItems`, `openBoxMenu`) |
| `filters.js` | pure: saved task filters (`registry/filters.json`) — `matchesFilter` (fields incl. `snoozed`), `visibleTasks` |
| `userfilters.js` / `filterfields.js` / `grouping.js` | the owner's own filters (stage 4, 2026-12-02): `foldFilters` (`filter_change`), `FIELD_DEFS` / `OPS` / `optionsOf` / `describeCondition` (the editor's fields), `filterOfSavedView` + `uuidFrom` (a device's saved view → a filter with a stable id); the extra condition fields and named date ranges (`dayRange`, `inRange`, `readOwn`); the orders of a list (`SORTS`, `sortTasks`) and the closed days (`closedDays`) |
| `filtereditor.js` / `filterwire.js` | the window of an own filter (title, base, rows «поле — условие — значение», grouping, order, live count; `filterDraft`, `draftData`, `draftChange` pure) and its wiring (save / archive / `patch` of an open filter, «Сохранить как фильтр», `migrate` of the device's «Мои виды» into the journal) |
| `taskorder.js` | pure: the row like Doit.im — `rowDate` (the start before the title, else «до» the due; late / today / soon / later), the manual order (`byOrder`, `reorder` — one task between its neighbours or the whole group once), `groupDrop` (a drop into a day of «Запланировано» or «Сегодня» moves the start) |
| `taskdrag.js` | dragging a row by its ⠿ handle (`dragHandle`; on a touch screen the handle is hidden and the done mark drags — `dragByMark`): a ghost, the drop line, edge scrolling, ↑ ↓ on the handle; targets — rows (`data-group`), boxes (`data-drop-box`), projects (`data-drop-project`) and goals (`data-drop-goal`) of the left panel, groups of the matrix, years and goals (`data-drop-group`, empty ones too); the caller decides the change (taskview.js); the whole row by a held finger or a mouse — `dragByHold` (a hold without a move — the action sheet); the left 15 % of a phone opens the panel (`setDragEdge`, app.js) |
| `taskquick.js` | acting where a task is seen: the «Готово» mark, swipe right (done) / left («Когда?» due chips), every change with «Вернуть» in the toast (`act`, `done`); «▶ В работу» / «Пауза» of the pulse (`start`, `pause` — several tasks, one «Вернуть») |
| `tasksheet.js` | a task row's actions: a long press on a phone — a sheet at the bottom, a right click on a computer — beside the row (`placeBeside`, pure); `barContext` for the card too |
| `taskbar.js` | one action bar for a task: ✓ Готово · ▶ В работу · 🕒 Когда · 👤 Поручить · 💬 Ответить · ⋯ Ещё with a second level (`barActions`, `moreActions`, `actionBar`, `personForm`) |
| `taskactions.js` | pure: the change of each action of a task (`changeFor`, `closeChange` — done at once, report fields to `missing`), its undo (`undoOf`), the bin (`trashChange`, `restoreChange`, `emptyBin` — cancelled + `trashed`, filed on emptying), due chips, delegate and «Жду…» options (callers included) |
| `taskedit.js` / `taskmoves.js` / `taskmovewire.js` | the edit mode of a list (round marks, the bottom bar; `barState`), the late-bound moves the action bar's «Ещё» level uses (`moveActions`, `taskMoves`), and their wiring to the app (`setupTaskMoves`: sheet over `quick.many`, «Сделать проектом» and «Готово» for many) |
| `movesheet.js` | «Переместить»: the boxes, a switch Проект | Контекст | Цель, «Не задан», the choices, «+ Новый …»; pure `moveChoices`, `moveChange`, `commonValue`, `moveMessage`; `openMoveSheet` |
| `whenpicker.js` | the «Когда?» window: boxes left, a day and a time right, the due below (`whenWindow`, `boxOfDay`); opened by a swipe left on a row (taskquick.js) and «🕒 Когда» of the action bar (taskbar.js) |
| `taskadd.js` | the quick add of a task («+» → «Задача»): the sheet with the line of signs, the five-sign toolbar with helper chips, boxes, «Добавить» (stays open) and «Готово»; opened over typed text — its first line as the title, the whole text as the description (`carriedTask`); `addFields(title, box, { parsed })`, `signChoices` |
| `quickparse.js` | the quick add's signs: `#проект` `@контекст` `&метка` `!`–`!!!` `^дата` `до дата` `~` and Russian dates without the AI (`parseQuick`, `readDate`, `parsedWords`, `projectByName`) |
| `taskeditor.js` / `editorwhen.js` / `editorrows.js` / `minical.js` / `editor.css` | Doit.im's edit window «Изменить» (2026-12-02): title, description, Начало and Срок (boxes + month calendar + time, OK), priority, project and section, context, tags, repeat, «Поручить», «Отмена» / «Сохранить» — one `update` with what changed (`draftOf`, `editChange`, `repeatWords`; `startWords`, `dueWords`; `matches`; `monthGrid`, `shiftMonth`); a full screen on a phone, a 640 px dialog on a wide one |
| `repeats.js` / `reminders.js` | The schedule of a repeat and when a reminder rings, with their words: pure, one copy for the server (`src/tasks/repeat.ts`, `src/push/reminders.ts`) and both apps |
| `editorrepeat.js` / `repeatmove.js` / `duehold.js` | The editor's panels «Повтор» and «Напоминания»; «Только этот раз / Сдвинуть все следующие» on a move; a due that holds a moved task |
| `contexts.js` | contexts: `foldContexts` (the defaults of registry/contexts.json + `context_change`), `markContexts` (`task.contextTitle`), `contextCounts`, `contextByName` (`@телефон` in the quick add) |
| `goals.js` | goals above projects (stage 3): `foldGoals` (`goal_change`), `markGoals` (`task.goalTitle`: the task's own goal, else its project's), `projectGoals` (a nested project inherits), `goalPage` (progress, the goal's projects with «нет следующего шага», direct tasks), `goalCounts`, `GOAL_STATUSES` |
| `goalview.js` / `goalpanel.js` | a goal's page above its task list (title, status, due, progress bar, description, its projects, «Изменить») and the «Цели» block of the left panel (`goalHead`, `progressBar`, `goalTreeBlock`) |
| `sidetask.js` | A task beside its list on a wide screen: when it fits (`sideFits`), ↑ ↓ and Esc, the lit row; detailsside.js opens it, detailspanel.js draws it with `taskDetails` part `'side'` |
| `dashboard.js` | the dashboard («▶ Сейчас» in the panel's «Задачи»), top-down like the queue: in work on top («Готово», «Пауза») or «Вернуться к…», paused under it, next in the order of «До конца дня» under them (`dashboardOrder`, `dashboardNodes`) |
| `pulse.js` | pure: the blocks the dashboard draws — in work, paused, today (incl. overdue work), watch with alerts, projects, later; `pulseBlocks`, `importance`, `projectHealth`, `pulseCount` |
| `focus.js` | pure: one task of mine in work (`inWork`, `isMineToDo`), «▶ В работу» / «Пауза» changes with `resume_note` (`startWork`, `pauseWork`, `resumeNoteOf`), `workedMinutes` from the status history |
| `dayplan.js` | the right panel of a task list: my open tasks by days — «День · 4 дня · 7 дней», overdue first — and Google Calendar events grey among them (`plannerDays`, `dayPlan`) |
| `dayload.js` / `dayreview.js` | the day's load by estimates; the evening review (tile after `review.evening_at`, window, `day_review`) |
| `reviewwire.js` | opens the evening, morning and weekly reviews with their task, project and goal changes (app.js) |
| `reviews.js` / `reviewparts.js` | when each review is due (`day_review` by part and day, the week's Monday); the review windows' shared parts |
| `morningreview.js` / `weekreview.js` | the morning planning (inbox one at a time, «Сегодня» against the free calendar time); the weekly review (projects without a next step, long waits, someday, idle goals) |

### Task page

How a task opens on a phone and a computer, and what its page is made of — `docs/architecture/task-page.md`. `taskDetails` (taskdetails.js) draws it, `details.js` and its three parts place it; the page's parts are the rows below.

| File | Job |
|---|---|
| `details.js` / `taskdetails.js` | the open task and the right panel. `taskDetails(task, ctx)` draws a task everywhere by `ctx.part`: `null` — a phone's `#task-screen`, `'side'` — a computer's panel and centre card, `'page'` — a phone's panel over an open task. `setupDetails` holds the shared `state` (the open task `taskId`, the task beside a list `sideId`, the card over the panel `current`, the way deeper `trail`, the panel's `base`, the note `noteId`) and the helpers, sets up the three parts below with one object `d` they reach each other through, and keeps the back button and the breakpoint. How it fits together — `docs/architecture/task-page.md` |
| `detailstask.js` | the task on the main screen (`setupMainTask`): `drawTask` / `cardCtx` / `finishTask` (the head: box, ⚡, ⋯, ⤡), `showTask` / `hideTask` / `closeTask` / `leaveTask` with the phone's history entries, the card's talk (cardpick.js), the page wiring (cardpagewire.js), «Изменить», «Связать», the participant picker, «✨ Сверить с перепиской», `boxHead`; the input folding the cut, «назад», ⋯ and the talk swipe |
| `detailspanel.js` | the right panel's base and the cards over it (`setupPanelBase`): `draw` / `drawBase` (day plan, the task's page, a chat's context or a known person's card, a note on a wide screen, a hint), a message, person, counterparty or chat card (`show`), the phone's slide (`slideOut`, `hide`, `close`), a press outside on a wide screen, «Сделать задачей» (`createFrom`), the plan's calendar |
| `detailsside.js` | a computer's task beside the list (`setupSideTask`): `openTask` (beside the list, else on the main screen), `sideCtx` (a person or a task one step deeper, the panel's own input), `deeper` / `deeperTask` / `goBack` over `trail` (paneltrail.js), the head's ⤢ ⚡ ⋯ (`headTools`), ↑ ↓ Esc |
| `taskpage.js` / `taskpage.css` | the page of a task in one scroll (2026-12-24): what waits for me, the fields, the description edited in place, subtasks, «Ход работы» (`taskPage`, `writeNote`) |
| `taskcut.js` / `boxstep.js` | the task's page with a cut (CONCEPT.md §5, 2026-12-24): the line of facts (`cutFacts` — pure), «Когда · Люди · Подзадачи · Ещё» (`cutSections`); the box in the head with its second step (`boxButton`, `stepDays`, `checkReminder` — pure) |
| `cardtabs.js` | pure: where a task card opens — on the talk from a chat, else where it was left, the page by default (`openingFold`) |
| `sidetabs.js` / `panelinput.js` / `paneltrail.js` | a task's view on a computer: the chat shown (`newestParty`, `nextTalk` — pure), its input with the three over it and by a long press; the input of the page; the way deeper and back (`backTo` — pure, `setupTrailHead`, `bindBackKeys`) |
| `cardfields.js` | the fields as chips: what is set with its value, the rest as icons (`fieldChips`, `splitChips` — pure: the daily ones and the rest behind «Ещё поля»; `fieldRow`, `dayWord`) |
| `fieldsheet.js` | one field in a sheet, saved at once with «Вернуть» (`openFieldSheet`: when, due, who, people and roles, reminders, repeat, estimate, priority, project, context, tags, client, whom I wait for) |
| `taskmenu.js` / `cardpagewire.js` | ⋯ — the one menu of a task (`taskMenuItems`, pure); what the page needs from the app: fields, menu, dates in words (`setupCardPage`) |
| `cardparts.js` | small parts of the task card shared with rows: ⚡ (`boltButton`), a row of tabs (`cardTabs`) |
| `textdates.js` | pure: dates, terms, reminders, repeats and an estimate in plain Russian words (`readDates`, `titleWithout`, `foundChange`, `foundWords`), no AI |
| `foundrow.js` | found dates as chips: over the input of a new task (a tap switches one off), under a record, a message or the description — an offer (`offersOf`, `offerRow`, `setupFoundRow`) |
| `quickwrite.js` | the field of a row's window: words become a subtask, work or a note (`writeActions`, `taskWriter`, `writeRow`); the same icons over the main input (`writeButtons`, composer.js `writing`) |
| `kinds.js` | pure: kinds of tasks and their stages (`foldKinds`, `kindOf`, `markKinds`, `stageChange`, `missingFor`, `kindDraftChange`); the first ones — `registry/kinds.json` |
| `stagebar.js` / `kindsheet.js` | the stages on a task's page with the button to the next one; the windows of the kinds |
| `family.js` | pure: a task and its subtasks — `markFamily` (kids, parent, depth, `nested`), lines and tasks in one order (`stepsOf`), a line grown into a task (`growPlan`), into another task and out, open parts, report lines of the family |
| `subtasks.js` / `kidsclose.js` | the subtasks on a task's page: ☐, words, who, ⠿ order, add (`subtasksBlock`); closing a task with open parts asks (`askKids`) |
| `itemdrag.js` | the manual order of subtasks (⠿ drag, arrows) as `items_order` |
| `participants.js` | participant tiles with role icons (`ROLE_ICONS`, `roleIcons`), the roles' menu that stays open, muting and removal in it, the menu of one just added (`openRolesOf`); `taskParties` splits owner, AI and system from contacts, the task tile body selects the conversation (one or several chosen), the icon edits roles; in the card a channel mark in place of 📣 and a long press (`onHold`) |
| `participantpicker.js` | participant dialog anchored to the card's plus; pinned and frequent entries in an empty search, all matching eligible contacts and conversations on input |
| `taskcard.js` / `cardtalk.js` | the card's small parts: head facts (`headline`), call and map links (`contactLinks`), folding sections; one person's whole conversation in the card (`talkPane`), the people of the task's conversations (`messageParties`), the task's comments (`commentViews`: my notes only, never a chat's message), whose conversation it is (`partyConversation`), activity lines |
| `tasktalk.js` | pure: the task card's talk — the long-press recipients (`recipientOptions`), the input hint (`recipientHint`), a person's chat (`partyChat`, `cardChat`, `partyOfChat`), the state (`talkNext`, `talkResolve`: always one person's whole chat or the comments; a stored «по задаче» opens as the chat, 2026-12-06), the opening choice (`openingParties`) |
| `cardpick.js` | the task card's talk wiring (detailstask.js): the state behind the tiles («Комментарии» — `feed()`, a person — `open`, the chosen one again — off, a note into the chat (`chatNote`), swipe, «Ответить», channel), after each draw the composer's chat and hint, exact read marks from a rendered `readable` talk pane (legacy tasks app keeps `read`), a recipient picked in «связь» |
| `tasklinkmenu.js` | 🔗 «Связать» of a task card (2026-12-06): `linkMenuItems` (contact or chat → the participant picker, a note, a new note, the project → «Переместить»; a closed task — notes only; no task ↔ task), `notesToLink`, `noteLinkChange`, the note sheet `openNotePick`, `setupTaskLink` |
| `tasklog.js` | pure: the task's log in words (`taskLog` — origin message with whose and channel, status and «в работе N мин», role changes «Исполнитель: + Анна», notes and messages added, the result; who did each) and `resultOf` (report `result`, else `note`) |
| `taskpanes.js` | a record of the task as journal entries (`commentEntries`), «Результат» (`resultLine`) |
| `process.js` / `processpane.js` | «Ход работы» (§2.14, 2026-12-24): pure — records and report lines by time (`processItems`), the task's events between them, a long run folded (`feedItems`), work of one sentence as one record (`joinWork`), what is measurable; the pane with «Всё · Записи · Отчёт», totals and offers of dates |
| `works.js` / `worksview.js` / `worksheet.js` / `worktypes.js` / `workswire.js` / `works.css` | the work log of a task (§2.14): pure types, totals and the report's start; the totals, the phrase and the lines on screen (two rows or a table); one line's window (`lineOf`) and the shared `openLayer`; the window of types and their parameters; saving, the AI's laying out (a comment of «Процесс» into lines with `note` — `readNote`; an old untyped line), the log's own window; `worksBlock` without its field in «Процесс» |
| `wordrows.js` | pure: time, kilometres and money in plain words → report lines, `sure` when nothing is left unread (`readRows`, `linesOfWords`, `rowWords`) |
| `reportsheet.js` / `cancelsheet.js` / `reportwire.js` | the closing report window (free text, «✨ Разобрать» — `POST /api/tasks/report/read`, «Результат» = `note`, «Что осталось» = `left`, the template's fields, «Создать следующую задачу»; pure `sheetKeys`, `reportChange`, `nextTaskChange`; hooks `taskReports.offer`/`cancel` for taskbar.js); «Отменить» → «Причина» (`cancel_reasons`, own words, none; pure `cancelChange`); the app's wiring |
| `reports.js` / `reportsview.js` | «Отчёты»: pure — the lines of all tasks of a period by client, project, person or type, CSV (`reportEntries`, `report`, `csvOf`, `periodDays`); the window (`openReports`) |
| `donecard.js` | card «Задача выполнена?» (triage's `proposed: done`): «Да, готово» closes in one tap, «Ещё нет»; «Готово. Написать отчёт?» after a close from the card (`offer`); «Заполнить отчёт» opens the report window (`start`, reportsheet.js); pure report parsing (`buildReport`, `longtext` up to 4000) |
| `orderline.js` | a task's order on the page, «Отдать в работу» with its window, «Куда уходят задачи» of a project |
| `orderactions.js` | server-authorized order buttons, forms and retries on a task (the project's incoming queue is `executor.js`) |
| `toproject.js` | a task into a project (`projectPlan`, `makeProject`) and a project folded into a task (`taskPlan`, `makeTask` with undo), the same id both ways; `originOf` |

### Projects and the board

An open project: its head in the top bar (`projecthead.js`), the list by sections (`projectview.js`) or the board (`boardview.js` with the `board*.js` around it). Projects fold from `project_change` in `projects.js`.

| File | Job |
|---|---|
| `projects.js` | pure: projects from `project_change` (`foldProjects`: also `goal`, `start`, `due`, `someday`, `context`), `isInactive` (someday or a start ahead), tree with counts, scope, sections of a project, next actions (`markNext` sets `task.next`, `task.projectTitle`; none in an inactive project) |
| `projectview.js` / `projectpanel.js` | one project's «Нет следующего шага», its settings' fields (`projectEditNodes`) and section heads with «+»; the project tree in the left panel |
| `projecthead.js` / `projectsettings.js` | an open project in the top bar: the name with the parent above and the projects around it (`nearProjects`, `projectUpLine`, pure), «Список · Канбан» (and «Календарь» in the project app), the board's filter, «Колонки и карточки», ✎ (`projectBarHead`); the settings — the right column on a computer, the whole screen on a phone, following the project (`projectsettings.js`) |
| `boardcols.js` / `boardcard.js` / `boardhead.js` / `boardview.js` | A project's board: its columns by sections or statuses with «Готово» of 30 days, what a move writes and the columns changed — colour, place (`boardcols.js`, pure); the card — priority stripe, tags, marks, who does it, fading when untouched (`boardcard.js`); the column head with one «⋯», folding kept in the browser, the head's drag (`boardhead.js`); the board — adding in a row, phone tabs, «Перенести все в…» (`boardview.js`, `board.css`). By a field and lanes — `boardgroups.js` (pure: columns by who does it, priority, due; lanes; what a drop writes); «Вид» — `boardviewpanel.js`; the filter — `boardfilter.js`; keys — `boardkeys.js`; paging by a finger and a mouse — `boardswipe.js`. Design — `docs/plans/2026-12-15-board-design.md` |

### Calendar

«Сегодня», «Завтра» and «Запланировано» shown as a calendar: `calview.js` / `calwire.js` over the pure `calitems.js`, `callayout.js`, `calnav.js`; the feed of days — `agendaview.js`. Google events come through `planevents.js`.

| File | Job |
|---|---|
| `calview.js` / `calwire.js` | the calendar: state, drawing, height and the grid's scroll (`createCalendar`); its place in the app — `nodeFor` for feed.js, the top bar's head and buttons, «Календарь» in the boxes' lists |
| `calitems.js` | pure: the calendar's things of a day — my tasks and Google events as `CalItem` (day, start/end in minutes, done, late) sorted into `DayItems` (all-day, timed, untimed); `taskWhen`, `taskItem`, `eventItem`, `dayItems` |
| `callayout.js` | pure: timed things in the hour grid, overlapping ones side by side (`layoutTimed` → top, height, col, cols) |
| `calnav.js` | pure: `CalState` (day or week + day) and its moves by gestures (`move`), `weekDays`, `mondayOf`, the bar's titles `dayHead` / `weekHead` |
| `calmode.js` | The boxes with a calendar and the box's opening day (`boxStartDay`); whether it shows is the box's view (`listviews.js`) |
| `calgesture.js` | swipes, keys and the wheel → calendar moves (`gestureOf` pure, `attachGestures`); a swipe from the screen edge stays the app's, the hour grid scrolls first |
| `calparts.js` / `calday.js` / `calweek.js` | the calendar's DOM: shared lines, checkbox and mini month (`CalActions`); the day by hours with the side column; the 8-cell week |
| `caldrag.js` / `calpress.js` | stage 2, editing in the grid: the arithmetic (minute under a point by 15, the task's and the event's changes, an edge pulled, a drop into the column without a time, the quick-add line; pure) and the pointer side (hold or mouse drag with a shadow, drop, the empty hour's menu «Задача / Событие»; `dragging` stills the swipes) |
| `calresize.js` / `calhours.js` | owner 2026-12-31: a picked block's handles and their pull (`attachResize`; calpress.js picks); the day's hours — working 8–22, stretched to the day's things, or all 24, the device's choice (`hourRange`, pure) |
| `agendaview.js` | «Запланировано» as a feed (task views §6): days in a row with free ones, months' heads, the day's load, events, «+»; the short list by weeks (`periodGroups`) |
| `boxevents.js` | Google Calendar events in Сегодня, Завтра (a block «Календарь» on top) and Запланировано (under each day): `eventDays`, `eventsByDay` (pure), `eventRow` (the plan uses it too) |
| `planevents.js` / `eventsheet.js` | the plan's Google events: load, which calendars I may write to, `subscribe` (the boxes' lists redraw); the window to add, change, delete an event |
| `calendar.css` | the calendar's day, week, mini month and the top bar's buttons while it is shown |

### Contacts

The directory folds in `contacts.js` (a mirror of `src/contacts/fold.ts`); manual decisions in `contactlinks.js`; the person card is `personcard.js`. Google sync is on the server (`src/google/contact-*.ts`).

| File | Job |
|---|---|
| `contacts.js` | pure: the directory (mirror of `src/contacts/fold.ts`), `markCounterparties` (titles for rows) |
| `contactlinks.js` | shared pure contact grouping, reversible decisions, duplicate evidence, chat ownership, visible Telegram phone matching and direct message checks. Used by the server and PWA |
| `contactspanel.js` | address book inside «Чат»: favourites, contacts/correspondents by newest message, paginated search, Google import hint; `contactList`, `contactsNodes`, reusable `contactRow`, `conversationRow` |
| `contactacts.js` | a contact's shown name and work line (Google «Компания» / «Должность», counterparties), the accounts a number can be written to first (pure `contactName`, `contactWork`, `numberAccounts`); test `contactbook` |
| `reachicons.js` | the ways to reach a person with shared channel badges (owner, 2026-12-15): a row per number — call, SMS, WhatsApp, Viber, Telegram that matched it — then Telegram of no number and mail; PL/BY mark on the icon, a ring on a channel already used; a Telegram account found by the number in the background stands in its row, a number WhatsApp does not know is pale (pure `reachRows`; `reachIcons`); tests `reachicons`, `contactview` |
| `personcard.js` / `counterpartycard.js` / `person.css` / `contactaccounts.js` | directory cards and related tasks (person scopes include role and message matches, with active, completed and all views); contact details, tasks and accounts tabs, default destination, per-source Google status and explicit copy controls. Tests in `test/contactview.test.ts` |
| `contactprofile.js` / `contactsync.js` | Structured source editing, field diff and selected one-way transfers in either direction between a source and an existing Google contact. |
| `contactdialog.js` | manual comparison, choice of main name, distinct pairs, private chat assignment from either side and undo. Opened from the directory, chat and person card |
| `counterpartyline.js` | «Контрагент» / «Кто контрагент?» in task details: options, «+ Создать» by the hint, «+ Новый» (organization or address, side), linking the author with a job title |
| `emaillist.js` / `emailtargets.js` | addresses with marks on a card; where a letter to a person can go (own and their companies') |

### Notes

Notes are my records with no addressee (`CONCEPT.md` §2.13): the rules in `notes.js`, the board in `notesview.js`, the window in `notewindow.js`, the filters in `notepanel.js`.

| File | Job |
|---|---|
| `notes.js` | pure: notes — my records with no addressee (CONCEPT.md §2.13): `isNote`, `isComment` (written in a task or a chat), `liveNotes`, links (`noteLinks`, `linkItems` by name), reminders (`reminderOf`, `firedNotes`, `dueReminders`), the list's filters (`NOTE_FILTERS`, `filterNotes`), the «Заметки N» modes of a chat or task (`NOTE_MODES`, `showNotes`, `noteCount`), a note's draft and the journal entries of its edit (`draftOf`, `noteEntries`) |
| `notesview.js` / `notemode.js` / `notes.css` | responsive notebook board, pinned sections, palette and single-column preference, independent selection (`createNotesList.selection/show`), links and reminders. Filters in notepanel.js, card previews in bubble.js, persisted note_style changes in notes.js and projection.js. Notes in chats/tasks remain comments |
| `notewindow.js` / `notewire.js` | the note window (or, with `host`, the same form in the right panel of a wide screen): text, tags, links (search chats, people, counterparties, open tasks), reminder, «Удалить» / «Отмена» / «Сохранить» (`openNoteWindow`; pure `noteSeed`, `noteTargets`, `withTarget`, `withoutTarget`, `draftLinks`, `finished`); what the app hands it (`createNoteOpener`, `usedTags`) and what a note opened from the input starts with (`inputSeed`) |
| `notepanel.js` | registry-defined notebook facets by tags and explicit contact/organization/task links, counts and search; `noteFacetGroups`, `notePanelNodes` |

### Tasks app

The same client for invited people: what differs, the share hub and where each feature lives — `docs/architecture/tasks-app.md`.

The requested executor mode of a project (§2.18) is still a design: `docs/plans/2026-12-27-executor-app-design.md`
audits the 890 bot and the command bridge; `2026-12-27-active-work-design.md` specifies the global work strip and phone
notification boundary. The isolated `docs/plans/2026-12-27-executor-app-prototype/` opens directly as `index.html`:
`fixtures.js` — fictional orders and presets; `model.js` — local transitions and elapsed time; `render.js` — escaped cards,
work strip and notification preview; `app.js` — forms/navigation, no networking; `style.css` — responsive layout;
`model.test.mjs` — transition/render tests (`node --test docs/plans/2026-12-27-executor-app-prototype/model.test.mjs`);
`README.md` — the manual QA inventory and the checks actually completed.
These are not application assets, and are not added to VERSIONED or the service worker.

| File | Job |
|---|---|
| `features.js` | what this copy of the client can do: Stream or the tasks app (§2.16); the only reader of `config.app` — others ask `has(name)` |
| `appfeatures.js` | a person's features on the device: the owner's set from /api/me less what they switched off (`when:app`), kept in the browser, «Возможности» in settings |
| `projectapp.js` / `apppanel.js` / `notices.js` | the tasks app as an app of shared projects (design 2026-12-25): without the feature `own` only the given tasks and the tasks of the projects the person is a member of (`projectAppModel`, `withKinds`), the rest in the virtual «Поручено мне» (`GIVEN_PROJECT`, `isProjectApp`, `MINE_VIEW`); the left panel's projects, «Мои», «Уведомления» (`appPanelNodes`); «Уведомления» from the tasks' history and comments, seen up to a `view_change` of `when:notices` (`noticeItems`, `unseenCount`) |
| `roleswitch.js` | the tasks app's «Сегодня» and «Фокус» by role: «Всё · Делаю я · Поручил я · Участвую» (`APP_ROLES`, `APP_TODAY`, `roleChips`) |
| `given.js` | pure: what I may change in a given task, the change of «Поручить», who sees a comment |
| `givesheet.js` | the windows «Поручить» (what will be seen) and «Отказаться» |
| `sharedblock.js` | the top of a shared task's page: who, answer, «Принять», «Забрать», «Принять работу»; who sees a comment |
| `sharefields.js` | every field of a task: seen by a person it is given to or not, where their change goes (server and client) |
| `sharedstore.js` | the tasks others gave me: asked for whole, kept on the device |
| `projectaccess.js` | which task of a project a member of the tasks app sees (`memberOver`, `sightOf`, `projectReaders`), one rule for the server and Stream, pure |
| `projectmembers.js` | «Участники» of a project in its settings: «Все задачи / Только свои», «Видит деньги», «Видит клиентов», «И вложенные», how many tasks each sees (`membersChange`, `visibleCount`, pure; `membersBlock`) |
| `taskchat.js` | the channel «Задачи» in «Чат» (project app stage 3): a comment's task line (`commentLine`), a person's open tasks to answer in (`personTasks`, `taskRoute`), pure |
| `clientplate.js` | the tasks app's «Владелец · Клиент» over «Ход работы»: the client's correspondence in the task's window, the answer through the owner's channel (`clientTabs`, `clientNodes`, `clientMode`, `channelName`) |
| `join.js` | the tasks app's entrance: a link or a device code, the name, the home screen |
| `account.js` | its «Настройки»: devices, a code for another one, export, deletion; the screen of a closed access |
| `peoplebox.js` | the owner's side: «Пригласить в приложение» on a contact, «Люди в приложении» on «Система» |

### Unified settings: connections and system state

Connection and appearance settings share the `#settings` dialog. General preferences and the token form stay outside the connection forms.

| File | Job |
|---|---|
| `tggroups.js` | «Группы аккаунта» in the own Telegram session's card: the session's list, «Читать» / «Не читать», a filter over many (`groupState`, `filterGroups`, `groupsBlock`) |
| `system.js` / `systemcards.js` | connection cards inside Settings, grouped by `groupedConnections` (Telegram bot and personal session share one look): «Требуют внимания», Каналы, Сервисы — dot, state, last heard, on/off switch; opened — keys, QR, bot accounts, Google, failed sends; the journal below (`systemGroups`, `cardFacts`, `card`) |
| `keysbox.js` | keys on the System screen: a hidden field per key, «задан, …последние 4», «Заменить», «Удалить» (`keyFacts`, `keyRows`); the cloud password of the own Telegram session, its answer under the field (`passwordRow`, `sendPassword`) |
| `googlebox.js` | Google on the System screen: calendar accounts and their toggles; separate Google Contacts grants, side picker, sync result and disconnect (`calendarToggles`, `googleNotice`) |
| `gtasksbox.js` | Google Tasks on the System screen: the state and what to do (link again, turn on the Tasks API), a switch per list (`tasksNote` pure, `tasksBox`) |
| `viberscreen.js` | the Viber card's «Показать экран Viber»: the desktop's picture every 3 s, opened by itself when Viber needs a login, «На весь экран» over the window, a tap — a click on the desktop (`screenPoint`) |
| `mailbox.js` / `mailsubject.js` | «Почта» on «Система» (boxes, unknown senders, add); the subject line of a new letter |

## Data instead of code — `registry/`, `contracts/`

| File | What |
|---|---|
| `contracts/event.schema.json` | Event v1 (kinds, payload.data: call, sms, telegram, email, outbound, action, receipt, review, system, task (+ proposed, report, alternatives), tagging, continuation) |
| `contracts/*.schema.json` | Action, Task, Interpretation, Normalized, Intent |
| `registry/composer.json` | composer line/hold/history thresholds, emoji, formats, task field mapping and approved AI transformations/styles/languages |
| `registry/capture.json` | input limits, MIME types, page sizes and the number of recent task shortcuts in the left panel |
| `registry/capture.json` → `notes_navigation` | notebook facet order, field/kind, Russian label and icon; served through the existing capture config |
| `registry/tags.json` | tag dictionary and suggestion threshold; `directive` tags order the triage (v21) |
| `registry/telegram.json` | Telegram accounts (bot connector and `user_connector` of the own session), file limit, reply window, address book (frequency days, row size), `user` — the own session's settings (`receipt_days` — how far back «read up to N» marks my messages) |
| `registry/email.json` | e-mail: first reading window, Sent poll, pulse, reconnect ceiling, file limit, unknown senders kept |
| `registry/read-sync.json` | outbound/IMAP polling interval, boundaries per send and messages per receipt, recent reconnect reconciliation window (also returned to the Android SMS read observer) |
| `registry/whatsapp.json` | WhatsApp accounts (connector `whatsapp_<account>`), file limit, oldest live message written, history window at linking, reconnect ceiling, QR refresh, pulse |
| `registry/tasks.json` | triage settings and rules on actions vs context, task templates, report fields, card settings |
| `registry/conversations.json` | the queue: `since` (its start date), «⏱ Отложить» presets by the time of day |
| `registry/filters.json` | saved task filters: conditions over roles, status, due, report, `snoozed`; `pinned` chips, `sections`; first («Пульт», `view: 'pulse'`) is the default |
| `registry/pulse.json` | dashboard settings and weights, plus `hot_wait_hours` for highlighting wait time on conversation tiles |
| `registry/connectors.yaml`, `intents/`, `fields.yaml` | connectors, intents, fields (for step 3) |

## Elsewhere

| Path | What |
|---|---|
| `docs/BUSINESS-PROCESS-ARCHITECT.md` | Business process analysis, modeling and local BPMN tool setup |
| `android/` | «Stream · телефон» (Kotlin): call log and SMS sync, after-call note, SMS out (`SmsSender` — the SIM of the number's last SMS; `SmsEcho` keeps its own sent SMS out of the sync; `ReportWorker`), the place in the SMS store and call log after a phone change (`RowPointer`), one-time codes at once (`SmsCodes`, `CodeWorker` → `/api/phone/code`), an announced SMS whose row Android hides (`SmsReceiver` → `SyncWorker.syncAnnounced`), always on the line (`LinkService` — a foreground service holding the waiting request and watching the SMS store and call log; `BootReceiver`) (§8.1, `deploy/PHONE.md`) |
| `deploy/` | Dockerfile, compose, `install.sh` (agent deploys with `sudo -n`), guides `DEPLOY.md`, `PHONE.md`, `TELEGRAM.md`, `DESKTOP.md`, `WHATSAPP.md` |
| `deploy/desktop/` | agent desktop on srv-150 (Openbox, noVNC, Viber): image, compose, `viber-send` / `viber-whois` (search by phone or name, the chat checked by its title menu), `viber-selftest`, `viber-health`, `viber-bridge` (Viber ⇄ Stream) + `viber_db.py` (messages from Viber's own database, incoming and mine) + `viber_reads.py` (each chat's «read up to» and the other side's «seen» from the same base), `viber-db/` (C++: `viber-db` reads the encrypted base through Viber's Qt SQLite plugin, `viber-keyhook.so` saves its key at Viber's start; built in the image), `notify-log` (desktop notifications → JSON lines, no longer read) |
| `test/` | `node --test`: one file per area (api, phone, telegram-bot, triage, taskfold, projection, …) |
| `test/catchup.test.ts` | real API and client pager, independent cursors, interrupted reads, a reopened app with its kept cursor, status, manual refresh and recovery with a working live subscription |
| `test/marks.test.ts` | marks added onto a model equal a full rebuild in any order of arrival, without folding the journal again; a queued read mark shows at once and leaves its message not pending |
| `test/statenotes.test.ts` | a connection's state note only when the state lasts, once per outage, said at once when it needs the owner, kept across a restart |
| `test/read-sync.test.ts` | per-native-chat boundaries, one event per chat for a burst and no echo, persisted retry, seeding from older marks, Telegram and WhatsApp on fake sessions, IMAP flags on fake mailboxes, SMS read API and notices |
| `test/repeat.test.ts` | recurring task events through the API |
| `test/participantpicker.test.ts` | picker suggestion ordering, search and supported task participant ids |
| `test/contactlinks.test.ts` / `test/contactview.test.ts` | manual decisions, chat assignment, source edits, conflict handling and repeat Google imports, task and note links, directory and card controls |
| `test/chatboard.test.ts` / `test/notebook.test.ts` / `test/organizations.test.ts` | chat search across read/archive/undo/incoming changes, note style validation and folding, board controls, explicit-link notebook facets, search/counts, selection/reset, organization membership/order/search |
| `golden/` | reference messages (real ones only in `*.local.*`, outside git) |
| `golden/triage-information.jsonl` | synthetic task versus conversation-only triage cases |
| `golden/conversations.jsonl` · `scripts/golden.ts` · `src/tasks/goldenscore.ts` | conversation-to-records golden cases (real ones in `conversations.local.jsonl`), the runner `pnpm golden` (real AI, prints misses / extras / duplicates / cost), pure parsing and scoring |
| `README.md` | what the project is and how to start it, for someone who sees the repository first |
| `docs/plans/` / `docs/plans/done/` | active designs and unfinished stages / finished stage plans and replaced designs (in git since 2026-12-26) |
| `docs/architecture/` | how the bigger parts fit together: the task page, the tasks app beside Stream |
| `docs/history/` | Done entries of `PLAN.md` older than a week, by month |
| `docs/reviews/2026-12-26-cleanup-review.md` | oversized files, dead code, stale docs and the order of the cleanup |
| `docs/OWNER-CHECKS.md` | outstanding owner acceptance checks grouped by contacts, channels, chat, tasks, UI, AI and Android; deployment does not close these checks |
| `docs/reviews/2026-12-13-stream-review.md` | review of the message-to-task workflow, sync gaps, triage scoring and client timings |
| `docs/DOCUMENTATION.md` | current document map, archive inventory and rules for separating implementation history from active work |
| `archive/` | local only, outside git/indexing: superseded decisions and drafts; `2026-12-03-docs-sync/` holds the plans and the PLAN moved out on 2026-12-03 |

| `executor.js` | executor project sections and global active-order strip, backed by `/api/executor/active`; confirmed intervals projected by `orders/sync.ts`, covered by `test/executor.test.ts` |

Executor discovery uses `projectapp.js:executorHome` and the independent `executor_mode` snapshot flag; `test/projectapp.test.ts` and `test/taskcommands.test.ts` cover own-task members without queue rights.

Executor sidebar sections use `apppanel.js` and `viewStore.executor_section`; the project header selects the project. `test/executor-navigation.test.ts` exercises sidebar routing and direct report submission, including retry and multiline input.

| Project request workspace | Responsibility |
|---|---|
| web/requestapp.js | dedicated tasks app entry, project/section navigation, polling, drafts and command wiring |
| web/requestui.js, web/requests.css | request cards, detail and report input, persistent active-work controls, desktop/mobile layout |
| web/requestforms.js, web/requestapi.js | reviewed capture and action forms, attachment uploads, durable command retries and section classification |
| contracts/executor-{capture,workspace}.schema.json | project capture input and permission-filtered workspace output |
| test/request-workspace.test.ts | real two-app HTTP tests of capture, pause/planning, waiting, reporting and authorization |
