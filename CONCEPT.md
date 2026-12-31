---
project_id: stream
status: active
updated: 2026-12-04
---

# Stream — concept

> Source of truth for the idea, the model and the steps: change it first, then code. Decisions with reasons —
> `decisions.md`; open work — `PLAN.md`. Full original study with sources:
> https://claude.ai/artifact/2C1D9sLkW141UWgmN5Zco5
>
> **Language.** This document is in English for agents. **All communication with the owner is in Russian**:
> chat replies, questions, summaries, reports and every UI text. Words in «» are the exact Russian UI labels —
> keep them as they are. Code, identifiers and commit messages are in English.

## Summary

- **What.** One feed where everything lands as is: voice, text, photos, «Поделиться», Telegram BY and PL, calls
  and SMS. The system turns the stream into tasks, expenses, requests and notes. The owner keeps no lists: they
  answer, tap «Готово» and correct the triage.
- **Model.** An append-only event journal; recomputable layers over it: normalization → interpretation → tasks
  and actions. Every task leads back to its source message. Edits, archive, delete and status changes are events too.
- **Screen.** «Чат» is the home screen. Queue states are Новые · Ждут решения · Прочитанные, then the archive;
  the current flat list shows the latest conversations first, with groups in the left panel (§2.5/§5). A
  conversation is always two: me and a person (or a group chat). «Задачи» — what to do (the pulse, saved lists); a
  task opens full-screen with its people and the conversation with each. «Заметки» is a separate entity (§2.13). The message feed is a technical
  view from the menu. Input is one row at the bottom.
- **How it works.** New messages are triaged in batches after a pause (AI now, scripts later), the conversation read
  together with the interlocutor's records: link to a record (by the system), propose a change, make a record, ask,
  or leave as talk. Nothing goes out unless the owner sends it. Stream owns the tasks; Google, Planfix,
  Todoist are mirrors.
- **How it grows.** Four extension points — source, intent, connector, automation; rules are data in `registry/`,
  not conditions in code. Every step ends in something used tomorrow; the next one comes after a week of use.

## 1. Why

The owner is disorganized by nature: postpones, piles up unfinished work, keeps no lists or reports, loses goals
and drops projects. The system does not try to change that. It takes the stream as is and itself turns it into
tasks, expenses, requests, summaries and reports.

The main risk is not technical: the system becoming one more project built instead of real work. So every step
ends in something the owner uses the next day (§7).

## 2. Model: a journal and layers over it

The system is an append-only event journal. Conversations, tasks, expenses and replies are derived from it and
can be recomputed.

| Layer | Holds | Changes? | Example |
|---|---|---|---|
| **Event** | the source as is: text, voice, photo, incoming mail, bot reply; source, author, time | never | voice note "paid 120 zł for a cable for Anna" |
| **Normalization** | transcript, text from photos, amounts, dates, people | recomputed by a new processor version | text, 120 PLN, "Anna" |
| **Interpretation** | tasks, intent, fields, tags, confidence | a new version on correction; the old one stays | intent "expense", category "materials", client "Anna", 0.86 |
| **Task** | projection of task events: status, due, roles | state = fold of events | "Buy the cable", due Friday |
| **Action** | what to send where, risk class, status, external ref | status only | "Record expense": done |
| **Conversation** | a chat by channel with its state (§2.5) | computed from the journal | chat with client A in Telegram BY |

Everything the system does is an event in the same journal too: a clarifying question, an action result, a
reminder, an analyst proposal. There is no separate service channel; any report is a filter over the journal.

### 2.1 Four extension points

Growth goes only through these; the core stays untouched.

- **Source** — where events come from: the app, «Поделиться», Telegram, the phone companion, mail, the system.
  It only writes events.
- **Intent** — a kind of intention with a field schema (task, expense, request, note, offer request), described
  as data in `registry/intents/`: schema, AI instruction, examples, thresholds, default action.
- **Connector** — where an action goes: Todoist, TickTick, Planfix, iCRM, mail, Google. Gets a ready action, never
  reads the feed.
- **Automation** — "condition over the feed → new event or action", e.g. two days after «выполнено» a draft
  "is everything working?".

### 2.2 Tags (tag = field)

A tag and a field are one concept (2026-11-11). Three kinds:

| Kind | Example | Carries |
|---|---|---|
| Plain | `#идея` | a mark only |
| With variables | `#расход` → amount, currency, client | field values from `registry/fields.yaml`, filled by triage and sent to connectors; an intent is a tag with variables |
| Link to a project or task | `#stream` | a way to name a project (§2.11) or task while typing; the project itself is an entity, not a tag |

The dictionary is data in `registry/tags.json`: tag, intent, cue words. The owner creates a plain tag by typing
`#word`. AI never invents variables on the fly: it proposes, the owner accepts, the field enters the dictionary.

**Suggestions while typing.** The row above the input shows suggested tags (off), switched-on tags (lit) and
automatically switched-on tags (marked; one tap turns them off). Ranking: usage frequency (computed from the
journal, not stored), the typed text and cue words. Above the threshold (`registry/tags.json`, now 0.8) a tag
switches on by itself. No tag is "default" anywhere.

**Put away for now** (owner, 2026-12-03: «панель с тегами над строкой ввода убери пока. будем думать как ее можно
доработать»; `registry/tags.json` `input_suggestions: false`): no tag is offered or switched on over the input. A typed
`#word` and the tags picked in «связь» work as before; the row over the input appears only with what the owner chose
(chat, task, recipient, a picked tag) and in a selection (link / unlink).

**Feedback is training data.** The event keeps `payload.data.tagging`: what was suggested, switched on
automatically, switched on by the owner and switched off by the owner, plus the suggester version. A removed
automatic tag is a classification error, an owner-added one is a miss — examples for step 3 and `golden/`.

### 2.3 Tasks inside the system

A task is a projection of the journal, and since 2026-11-17 the main entity (§2.8). Creation and every change
are `task_change` events; a task list is a query over them. Tasks from voice, client mail and automations share
one list, and each leads to its source. A task and a conversation are different entities linked by messages (§2.5).

**Stream owns the tasks** (2026-11-18, option A). Google Tasks, Google Calendar and Planfix (later Todoist,
TickTick) are mirror connectors. Changes made there return as `task_change` authored by the connector; when one
field changes on both sides, the later wins and the loser stays in the task history; a deletion there becomes a
question to the owner, not a deletion here. **Which tasks go where is decided by the task's project** (§2.11): a
project may have a mirror, a task without a project or in a project without one stays only in Stream. Personal
mirrors (Google Tasks, Calendar) may also select by saved filters (§5).

**Odoo is one more mirror connector** (owner 2026-12-25: «Одоо это как доп коннектор. Давай стрим главный для себя. Остальное
синхронизируем с тем что надо»). A project is tied to one Odoo base — Poland `crm.itbiz.pl`, Belarus `crm.890.by` — and syncs both
ways only the fields that project needs; Stream keeps the whole task, and works without Odoo as Odoo works without Stream. Leads,
offers, clients, works and invoices are in the CRM for running the business; Stream is the low-friction window to it for the owner
and the executors, next to every message channel. Other projects may mirror to other systems (TickTick, a Google Sheet) through the
same mechanism — one per real need.

- **Now:** title, source messages, roles (§2.8), statuses, due, plan, reminder, promise, a checklist (§2.8),
  one project (§2.11); a start and «someday» — the boxes of §2.12.
- **Repeats:** finishing an occurrence creates the next one with the same roles, project, description and unchecked checklist.
  The due date and planned start advance by the interval, or the due date is set from completion if neither was set.
  Reopening the original cancels an untouched successor. Finishing again restores that successor.
- **Later:** boards on the same filters, subtasks with their own roles and dates, time tracking,
  weekly report.
- **Not doing:** collaboration inside the app (partners act through the task bot), own attachments (links to events only).

Before adding a task feature, check whether a mirror or a registry process (§2.10) already covers it.

### 2.4 Reply, edit, archive, delete

The journal is immutable, so every owner action on a message is a **new event**; the feed shows the result and
the source can always be opened.

| Action | Written to the journal | Shown in the feed |
|---|---|---|
| Reply | a new message with `reply_to` | quote of the source above the reply; the reply stays in its conversation and tasks |
| Edit | `kind: correction`, `payload.ref` → source, `data.op: edit`, new `text` and `tags` | new text, «изменено»; older versions in the history |
| Archive / unarchive | `correction`, `op: archive` / `unarchive` | hidden from the feed, visible with «Архив» on |
| Delete / restore | `correction`, `op: delete` / `restore` | gone everywhere; can be undone for a few seconds |

- Only a plain message can be edited, not another correction. Media are not edited — only text and tags.
- Of several corrections the latest by time wins.
- «Удалить» withdraws, it does not erase: the source stays in the journal and backups. Erasing personal data on
  request is a separate decision when needed.
- Corrections travel through the same device queue and live stream as messages.

**How a correction reaches triage, tasks, connectors and automations** (from step 3; now only the journal):

| Already happened | Edit | Delete | Archive |
|---|---|---|---|
| Interpretation | new version from the new text (`supersedes`) | marked withdrawn | no change |
| Class A action not yet done | rebuilt from the new version | cancelled (`rejected`) | no change |
| Class A action done (task, expense) | compensating connector action: update | compensating action: cancel (task → `cancelled`, expense → reversal) | no change |
| Class B draft | prepared again, waits for «да» | cancelled | no change |
| Class C already sent out | not undone; question «Отправлено до правки. Отправить исправление?» | not undone; question «Отправлено клиенту. Что сделать?» | no change |
| Scheduled automation | reads the **current** projection when it fires | cancelled if the source is withdrawn | fires as usual |

- Each connector operation declares in `registry/connectors.yaml` how it is undone or updated (`undo`, `update`)
  or that it is `irreversible: true`.
- A compensating action's idempotency key is "correction id + original action id": a repeated edit never sends a
  second fix.
- A task made from a message lives by its own events: archiving the message does not touch it; deleting the
  message proposes to cancel the task but never cancels silently if the task has its own changes.

### 2.5 Conversations and tasks (2026-11-18, P14)

**A conversation and a task are different entities.** A conversation is a chat with people; a task is something
to do. Messages link them: a task references messages (`add` / `remove`), and a task's conversations are those of
its messages. One conversation can hold several tasks; one task can span several conversations (a client's
request and the job given to a partner).

**Working contact card (2026-12-14, P7).** For existing private Telegram chats, use a visible phone
from the owner's session to resolve a single directory owner. Explicit Telegram links take priority.
Shared numbers, conflicting phones and groups never imply a match. This derived association creates no
merge and is recomputed when the directory or Telegram data changes. Edit names, employment and
addresses on the source card in Stream. Google sync is two-way for linked cards. Keep reading existing accounts. With write access, new owner edits travel automatically to the linked Google copies of that source. Only changed fields travel. New contacts go to the default writable account. Earlier local records are never bulk exported. Compare against the last shared values, keep concurrent differences for explicit resolution and prevent import echoes. Telegram IDs are added without removing unrelated values. A card groups contact methods, related work and account management separately. The owner can create a copy, delete one specified copy or move it after verifying the destination. Removing a copy preserves local history and other accounts.
Recheck the source and version on confirmation. Preserve unrelated custom fields and original labels. View active,
completed or all non-trashed tasks linked by a role or correspondence with the person.

**Manual address book (2026-12-13, P7).** Stream can present several source records as one person.
The owner compares two cards, chooses the main name and confirms a merge, or marks them as different
people. Matching normalized addresses or a Google duplicate hint only suggest a comparison. The owner
can also find any two records manually. The combined card keeps source names, fields, organizations,
tasks and note references. Edit each source separately. Undo removes one specific decision by event id.
The Google importer still reads the original records. Merging alone never writes to Google or sends anything.

An unassigned private chat can be linked to an existing person from either side. An ambiguous address
needs an explicit choice in the chat. Binding uses the actual channel key and an existing message,
never a display-name guess. Group conversations stay separate. The conversation list groups private chats by unambiguous directory owner.
This is a view only. Raw message, task and channel keys survive linking and unlinking. One active tile combines
the unread counts of waiting chats. Archived parts do not supply its preview or reappear as separate active tiles.
Opening the person shows their combined history. Reading and queue actions use each active chat's own anchor.

**Conversation** — a projection of the journal with no events of its own.
- Key — the channel: a personal chat or group in Telegram (per account), a phone number (calls and SMS), the
  task-bot chat. My own records without an addressee are not a conversation but **notes** (§2.13, 2026-12-03; before
  that — a conversation «Я», 2026-11-19). A note of a task that is not filed away is shown with that task.
  **Split** (2026-11-19): «Отдельно» on a chat message (correction `split`, back — `unsplit`) makes it and what
  continues or answers it a conversation of its own, named by its task (else by its text); answers still go to the
  chat. «В задачу» on a chat message splits it off at once; «+ Задача» in the conversation bar makes a task for the
  whole conversation. One person's conversations merge across channels once
  the contact directory exists (P7); before that — by Telegram user id.
- Participants have no roles; roles belong to tasks (§2.8).
- **Always two** (2026-11-20, `docs/DOCUMENTATION.md`): me and a person, or me and
  a group chat. A task's people are not merged into one conversation: several people are several conversations of
  one task. From stage 3 of that design the key is the person (a contact of the directory) across all their channels,
  with a main channel (`primary` of the contact); an address without a contact stays its own conversation.
- **The queue** (2026-11-20, replaces states urgent / mine / theirs / quiet / done and their order; reworked
  2026-11-25, `docs/plans/2026-11-25-read-queue-and-task-talk-design.md` Part 1). The «Беседы» list has three sections,
  top-down: **«Новые»** (incoming I have not read), **«Ждут решения»** (the AI waits for my decision: a question, a
  proposed change, an unconfirmed task; the triage verdict «still waits for me»; the day of my task in the
  conversation) and **«Прочитанные»** (all read, nothing to decide, not archived), then the folded archive. Inside a
  section the longest waiting is on top; a conversation's place is its queue moment: the first unread incoming, or a
  later `requeue` («В конец очереди» in the conversation's ⋮), or `until` when a snooze ends (a new incoming during a snooze brings it back
  at once). In «Прочитанные» the moment is the last activity (the latest message, the time of the `read` correction
  itself, or an act of mine), so the freshest sits at the bottom; opening one writes a read mark and moves that row.
  In «Новые» and «Ждут решения» a new message and opening do not move the conversation: a later incoming does not
  change their moment. No urgency order for now (owner, 2026-11-20).
  **Groups instead of sections** (owner, 2026-12-02, supersedes the section screen and the folded archive above): the
  left panel under «Чат» lists groups, not conversations — **Все · Непрочитанные · Ждут решения · С задачами ·
  Прочитанные · Архив**, each with a count; the centre shows the chosen group (kept on the device, «Все» by default) as one
  flat list, the **newest message on top**. The sections and their rules (what is new, what waits for a decision, what is
  read or archived) are unchanged — they now decide which group a conversation is in. **«Все» is everything but «Архив»**
  (owner, 2026-12-02): reading or answering only changes a tile's style (bold for unread) and never moves it; an archived
  or put-off conversation leaves «Все» until it comes back; notes are not conversations (§2.13). «С
  задачами» — an open task of mine's, confirmed and not filed, in the conversation; the archive keeps its own order, the
  last handled first. The queue moment (`moment`) still decides the waiting time shown on a tile, no longer the place.
  **The tile** (owner, 2026-12-02): left — a channel icon (a coloured round standard mark: Telegram, WhatsApp, Viber, a
  phone for calls and SMS of one number, a note for my own). The account code (e.g. BY/PL) is a small index on the icon's
  corner, independent of the optional user-configured caption to its right (empty by default). Then the contact's name,
  the task line (below; none without a task) and the last message. Right — the time; under it a round accent
  badge with the number of unread messages (as in Telegram); under it an hourglass with the waiting time in minutes, hours
  or days. The line «ждёт … · N новых» is gone. **Channel looks** (in the matching connection card under «Настройки», server-side in `settings.json`,
  `channel_looks`, same on every device): per channel a caption (may be empty), a colour, or an own icon (a picture shrunk
  to 64 px); defaults live in `web/channels.js`. Calls and SMS of a number are one channel, `phone`, one colour.
  **Personal conversations** (2026-12-14, supersedes the earlier chat tiles over the input below). The history
  stays chronological across channels. The selector above the input shows the destination and sending account.
  Changing it keeps the draft. A direct reply uses the original channel and account, switching away drops the quote.
  Default to the last incoming route unless a valid preference was saved in this browser. A note stays in Stream.
  Phone routes use the existing connectors and Android chooses the SMS SIM. Task cards keep their own filters.
  **A Viber chat read without its number** (owner, 2026-12-06: «вообще всей беседы с моей стороны нету»): my messages
  typed in Viber were read back from the desktop's chat window, sometimes without the number. Such a chat joins the number's
  conversation when its name has exactly one number among the Viber messages (never a group); it counts as that Viber chat.
  Since 2026-12-10 Viber messages, mine included, are read from Viber's own database with the chat's number
  (deploy/DESKTOP.md); the joining stays for the older messages.
  **Remind** (owner, 2026-12-02; on a phone too): a tile with no unread badge (and not in the archive) has a bell in its bottom
  right corner — it opens the same tiles as a long press: put it off or to the archive. «В конец очереди» is no longer among them
  (owner, 2026-12-02); it stays in the open conversation's ⋮.
  **Channel marks everywhere** (owner, 2026-12-02, refined 2026-12-28): the small coloured channel icon with the account index and optional configured caption (as on the tile,
  a little smaller there) replaces the text «Telegram BY» in a message's head, in the conversation's header and on the
  recipient tiles (people row, task card). On a computer (mouse pointer) opening a conversation, or the «Переписка» tab
  of a task, puts the cursor in the input at once; a phone keeps its keyboard down.
  **Tasks: the tile shows, the open conversation works** (owner, 2026-12-02, supersedes the link icon, done box, «+» and
  «N ⌄» on the tile of the same day). A conversation may have several active tasks (open, confirmed, not filed). The
  **tile** only shows them and leads to them: with exactly one — its title after a box that is a mark and does not react,
  a tap opens the task's card; with more — «Активных задач: N ⌄», which spreads the tile downwards with the titles only,
  each opening its card; with none — no line. One tile is spread at a time and stays spread across live updates. Every
  group, «Архив» included, shows the same line. The swipes of a tile are unchanged.
  Everything else lives in the **head of the open conversation**, one line under the name: a link icon · a «Готово» box ·
  the task's title (the one holding the waiting message, else the most urgent; a tap opens its card) · «+» · a pill «N ⌄».
  «+» and the pill spread the list of the conversation's active tasks — the head's own first, then by their latest
  message: a done box (closes the task), the title (the card), «remove the link» (takes this conversation's messages out
  of that task) — and a field for a new task (Enter creates it with what waits). With no task — the link icon and a
  «+ задача…» field. The link icon opens a window — the latest tasks, filters (Недавние · Этой беседы · Сегодня ·
  Входящие) and a search; a pick links the conversation to that task (what waits, else the latest incoming message goes
  into it) or, when it already has a task, moves the messages it holds there; «Убрать связь» or a long press (right
  click) on the icon takes them out. «Вернуть» undoes each. The line under the name keeps only how long the conversation
  waits; the AI's questions and unconfirmed offers stay in their own row.
  **The line of interlocutors with one task** (owner, 2026-12-02): when the open conversation has exactly one active task,
  the line over the input shows everybody linked to it — the conversation's own chats, then one tile per other person of
  the task (its roles and the authors of its messages, as in the task card) who can be answered. A tap on such a tile
  opens their conversation with that chat chosen; the line keeps that task's people while one moves between them. A swipe
  **up** on the line (or a tap on its grip, shown with two tiles and more) spreads it — one tile per row; a swipe **down**
  on that field, or choosing a tile, folds it. In the spread field a tap only chooses, it never switches the reply off.
  «+» at the right end of that line (owner, 2026-12-02) adds a contact to the conversation's task as a plain participant
  («Участник»), with «Вернуть»; a contact who cannot be answered gets no tile — the toast says so. Their messages are
  not moved into the task.
  On a desktop the tile does not slide out when the mouse nears its edges (owner, 2026-12-02); swipes are for touch, a
  right click gives the tile's actions.
  **The head of an open chat and its selected task** (owner, 2026-12-30, `docs/plans/2026-12-30-chat-section-design.md`;
  supersedes the line of interlocutors over the input above and below, and the head's task «the one holding the waiting
  message»). As in Telegram the head names the interlocutor; left of the name — the reply's channel icon with its account
  index, a tap chooses the channel and account (the contact card's reach icons do the same); a tap on the name opens the
  contact card on the right, over the task, with back to it. Under it the task line as before (link icon, «Готово», title),
  naming the chat's **selected task**: by default the task of the chat's latest message; «Ещё X ⌄» (X — the chat's other
  active tasks; with one task «+» instead) spreads the list to choose the discussed task or add one, links work as before.
  A task chosen there, or the one the owner came with from another chat of it, stays selected while it is open, even when
  other tasks of the chat have newer messages. Under the task line — one tile per other person of the selected task (a tap
  opens their chat with the same task selected) and «+»: link an existing contact (the latest and a search of all) or a new
  one by its number, as a plain participant. My reply and my note from this chat are added to the selected task too; the
  chat's history stays whole; incoming messages are linked as before. Over the input there are no chat tiles any more: a
  round note button makes the next record a note of the chat and the selected task, then the reply goes on as chosen; its
  place is for tags or parameters later. «Готово» in the chat's task line asks how it went — «Успешно» (default) or
  «Неуспешно», the task's `outcome` — and for the report: words («Результат»), «Не нужен» or «Позже» (it waits in
  `report.missing`); elsewhere «Готово» stays one tap. A closed failed task reads «не получилось». Group chats stay as
  they were.
  **The chat's task in the right panel** (owner, 2026-12-30, `docs/plans/2026-12-30-chat-task-panel-design.md`; like Doit.im,
  then Todoist and TickTick): the selected task as a card edited in place — no conversation, no tiles of people and no reply
  input there, the chat is the centre. The title and the description are edited in place; the time fields (start, due,
  reminders, repeat, estimate) are one strip of icons: an empty one is its dim icon, a set one its icon lit with a plaque of
  the value, a tap opens the field. The project is a line, the rare fields a line with a value or a word of «Ещё».
  «Контакты» shows the same tiles as everywhere, row after row: the channel, the name, the role icons (a tap — the roles), ×
  at the right («Вернуть»); the name opens the person's card one step deeper; a person-plus adds one. A people tile reads
  the same everywhere: channel · name · role icons · ×; the account caption (BY, PL) sits on the channel square's corner and
  runs to the right, a longer one moves the name. A tap on a chat tile's task line opens that chat with the task chosen. Then the subtasks, «Ход работы» as one feed (work lines stay
  typed, to filter, group and sum later), the closing report. The panel's input writes into the task only: a subtask, work
  done or a comment. A task beside a list and the phone's task screen keep their conversation.
  **Read** (owner, 2026-11-25): opening a conversation (its card, or a task card with that person in full-chat mode)
  reads everything incoming up to the last message shown; a message arriving while it is open is read too; the text on
  a queue tile does not count. It is stored in the journal as a `correction` with `op: read` on the last shown incoming
  message (one per opening, and only when something unread appeared), so the phone and the computer agree. Unread =
  incoming after the later of that marked message's own time (the latest `read` mark; the correction's time does not
  count) and my last handling there (a reply in any channel, also typed on the phone; 🗄; a task of mine for its
  messages). The correction's own time is only activity for the quiet-days clock. Nothing is migrated on deploy: what
  was handled is read at once, what waits now is new. My reply without a task moves the conversation to «Прочитанные»
  (the end of the queue), not to the archive. «ждёт меня» keeps its rules: in a group only a reply to me or a message
  of my task; an answered incoming call is not new, a missed or rejected one is; messages of closed records only are
  not new; «Я · мои записи» sits only in «Ждут решения». My outgoing call or SMS is a reply.
  **Read synchronization (2026-12-28, per-chat watermark).** Read state is one boundary per *native chat* — a chat in
  the channel itself: Telegram (account, chat), WhatsApp (account, jid), a mailbox and the other side's address, a phone
  number's SMS and calls, a Viber chat. A conversation of «Чат» may join several native chats (`tel:` joins WhatsApp, SMS
  and Viber of one number); each keeps its own boundary, so reading one never clears another. The boundary is the
  correction `read_up_to` on an incoming message: everything of that native chat up to it (by message time, then by the
  order the journal received them) is read. It only moves forward; manual "mark unread" stays outside the contract.
  In the main Stream app, while the page is visible, an open conversation (and the chat inside a task, not its folded
  overview or a queue tile) marks each native chat whose newest shown incoming message is past its boundary — one mark
  per chat, from the queue's history cutoff, independent of task decisions. One tracker serves every surface. A native
  read (Telegram's inbox watermark, a WhatsApp read, an IMAP `\Seen`, Android's SMS read flag) appends the same
  operation from the system with a deterministic id, and only when it moves the boundary forward: the channel echoing
  a boundary Stream set writes nothing. Reconciliation after a start writes at most one mark per chat. Only my
  boundaries go outward, one command per chat: Telegram `viewMessages` at the boundary, WhatsApp `readMessages` with the
  keys of the incoming messages up to it, IMAP `\Seen` on that address's inbox letters up to it. What is still to send
  is connector state, not a journal fact: a server table (chat → my boundary, the channel's boundary, what was sent),
  rebuilt from the journal when empty, retried every `poll_s` and across restarts. SMS cannot be written without default
  SMS ownership; Viber is read inward only (since 2026-12-31: each chat's «read up to» from Viber's own base on the desktop,
  where Viber keeps what was read on any device — one `read_up_to` when it moves; marking a chat read in Viber from
  Stream would need opening it on the desktop, not done); legacy WhatsApp messages without a native key stay read only in Stream. Older
  exact `read_message` marks and conversation `read` watermarks still fold and seed the boundaries, and are never
  replayed outward. Reading does not decide AI proposals, archive, or trigger triage again. The design and why the exact
  per-message marks of the same morning were replaced: `docs/plans/2026-12-28-read-watermark-design.md`.
  **The archive** only by my action — 🗄 (card head and swipe) — or by itself after
  N quiet days (default 3, set in the ⋮ settings dialog, 1–30, 0 = never; stored on the server like the triage mode):
  a read conversation with nothing new, nothing for me to decide, and no incoming, no message of mine and no mark of
  mine for N days. A task of mine for the conversation's messages reads them and settles what the AI waited for, but
  leaves the conversation in «Прочитанные» (owner, 2026-12-15: «в архив — только когда я вручную»). The AI verdict
  «finished» no longer archives: it only moves a conversation from «Ждут решения» to
  «Прочитанные». A new incoming brings it back from the archive into «Новые»; a message of mine brings it back into
  «Прочитанные», not into «Новые». A snooze (`snooze`) hides it until its time. **🗄 with an open AI decision asks first** («Перед архивом — решить»: for each pending item ✓ Оставить /
  ✕ Отказаться / Потом, and В архив / Отмена); «Потом» archives the conversation and leaves the item in «Задачи →
  Неподтверждённые» (a question or a proposed change — in a new section «Ждут решения ИИ»); deciding there does not
  return the conversation to the queue. Unfinished (owner, 2026-11-21, `triage-ai-v18`): every triage batch says on its
  last message whether the other side still waits for something from me that no task covers («ждёт выезд в субботу в
  14:00» — the tile and the card head show it instead of «ждёт»); this keeps the conversation in «Ждут решения» even
  after my reply (a work request answered «yes, we can come» without a task must not drop out), until a task of mine,
  🗄, a later verdict «finished», ✓ or ✕. Incoming from before the queue started (`queue.since`,
  `registry/conversations.json`) waits for nobody — the history imported with the channels.
- **The archive below the queue** (owner, 2026-11-21; below since the top-down order of the same day): under the
  queue's last section a folded «🗄 Архив» divider. Opened, it shows below itself the five conversations handled last
  (archived by me or by the quiet-days rule; read before the queue
  started; snoozed — with «⏱ до …»); the latest handled stands nearest
  the divider, earlier ones lower. «Загрузить ещё» at the bottom, or scrolling on down, adds the next five (from older
  history when the loaded part runs out). A tile there says «разобрана <когда>» and has no ⏱ / ↥.
- «ждёт меня» uses the triage outcome, not just the last message: an incoming "ok, thanks" filed as «без дела»
  waits for nothing. In a group a message waits for me only when addressed to me or part of my task. My reply in
  any channel of the conversation is an answer.
- **Archive of a conversation** (2026-11-19): a swipe left moves a conversation to the archive even when the last
  message is not mine — a `correction` with `op: answered` on its latest message (`unanswered` takes it back; the op
  names stay from the first version). Messages up to that one, and tasks of the conversation with no message after
  it, no longer make it «ждёт меня» or «жду ответа». Since 2026-11-25 (the queue above) a new incoming message after the
  mark brings the conversation back from the archive into «Новые», and a message of mine brings it back into «Прочитанные». Its tasks stay in «Задачи» as they are.
- Inside a conversation: messages of all its channels, plaques of its tasks on top (status, executor, due). A
  reply goes through the chosen channel (the input row, §2.9); each message shows to whom, where and when.
- **Records of the interlocutor** (owner, 2026-11-23/24, `docs/plans/2026-11-23-conversation-records-design.md`;
  replaces the topics idea, which was dropped). A conversation is «with whom» and has no inner division; a message
  with no record is just talk. A **record** is what already exists — a task with a template (`registry/tasks.json`);
  links «record ↔ messages» mean «where it came from», a message may be in several records or none. The **records of
  an interlocutor** are the open ones and those closed within `reopen_days`, that have a message of this conversation,
  or a party of this conversation as a role, or the interlocutor's counterparty — plus the 10 latest changed open
  records of the owner from other conversations. The triage reads the conversation together with them (§2.8).
- **«Всё распределено»** (owner, 2026-11-24). A conversation is «Ждут решения» while the AI waits for my
  answer (an unconfirmed record, a proposed update, a question, §2.8) or the triage said «ждут от меня: …» and no record
  covers it; an unread incoming makes it «Новые». My reply removes only the unread (it goes to «Прочитанные»); ⏱ hides
  until the due time; 🗄 removes all after the «Перед архивом — решить» sheet (what stays undecided waits in the records
  and the AI log, in «Ждут решения ИИ», and does not hold the conversation). A done-work record never holds it. An empty queue shows «Всё распределено ✓»
  with the count sorted today (the head «Ждут решения: N» is gone since 2026-12-03, §5 «One heading per screen»).
  My free input without an addressee is a note (§2.13).
- **Over the input of an open conversation** (owner, 2026-11-21): a line of interlocutors only — one tile per chat
  that can be answered (a person in Telegram BY or PL, Viber, WhatsApp; a group), no roles, no «Я», no «Система».
  As in the task card, the chosen one stands leftmost with 📣 and gets the reply; by default — the chat of the latest
  incoming message. A tap on another chooses it; a tap on the chosen one switches it off, and the next message stays
  in the conversation as a note. The line shows a lone chat too (owner, 2026-12-01: the tile is the way to switch the
  reply off — hidden, a number conversation could not stop replying by SMS). Roles are edited in the task card. The row under it: «связь», the tags, the switch —
  the recipient chip shows there only when «связь» chose someone other than the line.

**Message links** (2026-11-14) — hints for triage, from reliable to guessed:
1. explicit owner signals: «продолжить» on a message, «связать…» while typing, «Связать» / «Отделить»
   (`link` / `unlink` corrections), a reply;
2. cues in text without AI: shared phone, address, client, project; continuation words;
3. AI triage aware of open tasks.

An owner link beats automation; an automatic link is a recomputable layer with a processor version. Time alone is
not a link. Two matters in one message give two tasks (§2.8); the source stays unchanged.

**Counterparties and contacts** — the directory (P7, `docs/plans/2026-11-19-contacts-design.md`, 2026-11-19).
People and counterparties are journal events (`contact_change`, `counterparty_change`) folded like tasks. A
counterparty is an organization or the address of a private client, with a side (PL / BY); job titles link people to
counterparties. A person's points (`tel:`, `tg:`) tie them to conversations and task roles. A task has one
counterparty (`counterparty`); the triage sets it, or asks «Кто контрагент?» with options and a name for a new one;
the title starts with it. Cards of a person and a counterparty open on the right; «Контакт» in a conversation bar
opens or creates its person. The address book (2026-12-03) lists the directory together with everyone else the owner
has a private chat, calls or SMS with (groups, notes and tasks are not contacts), the freshest correspondence first, in
pages that load on scrolling; on a phone, typing in a field of a left panel (the search) lifts the field to the top of the panel
and lets the panel reach down to the keyboard, so the results stay in sight; while no Google address book has been read it says so and how to connect it. It shows
each contact with the company and job and finds
them by name, company, job, address, e-mail or number; the person card starts with a call and a first message (SMS,
WhatsApp, Viber) per number and the contact's chats; a company the name already carries is not repeated. A contact Google knows only by a company is shown under that
name. Google accounts sync individually («Аккаунты»; an account is told apart by its name — the e-mail — not by a PL / BY side, any number of them). Phone contacts and the task card for partners remain separate work. Until then a "person" from chats is also a minimal record (name, Telegram user
id, number). Matching by content: one
candidate — linked; two or three — offered to choose; ambiguous or not found — stored as said (name or number);
an unknown number creates a new person.

### 2.6 Field blocks

A tag with variables (§2.2) is assembled from **field blocks** — registry data, not code:

| Block | Fields | Values come from |
|---|---|---|
| Trip | from, to, transport, start, duration, distance | message times ("leaving", "arrived"), words ("by car"), habits, later maps |
| Work | start, end, duration, remote or on site | "arrived" → "finished" |
| Payment | amount, form, account, prepaid / paid / debt | text; missing — evening summary |
| Purchase items | list: what, how many, price | receipt photo (step 2) |
| Fuel | litres, price per litre, amount, mileage | receipt photo; mileage asked if not entered for long |
| Wellbeing | mood, energy (1–5) | one-tap scales with a diary tag |

- Example: an on-site request = trip + work + payment + trip back.
- The owner fills no forms: values come from text, message times, habits and directories; whatever is missing is
  collected in one list in the evening summary, not asked on the spot.
- A new block only by the rule of three. Money stays minimal: income with «оплачено / долг» and an account;
  "who owes me" is a filter. No double-entry bookkeeping.

### 2.7 Processing, reprocessing and message versions (2026-11-14)

The source never changes; everything else is a layer named and versioned by its processor, so old messages can be
run through a new rule.

| Layer | Does |
|---|---|
| Clean text | dictation typos, punctuation, formatting; one form for phones, amounts, dates |
| Entities | minutes, kilometres, amounts with currency, phones, relative dates |
| Classification | kind of record, tags, fields |
| Links | conversation and tasks, what it continues, counterparty and contact |

**Three ways to run, one mechanism:** automatically when a rule or processor version changes (free layers — the
whole feed; AI layers — new and recent messages within the spending limit); one message — «Обработать заново» in
its actions; a batch — «Обработать всё показанное» in the filters, with a count and cost estimate first.

- Owner edits beat automation: reprocessing never overwrites them, a disagreement comes as a proposal.
- Nothing changes silently: a batch ends with a service entry "reprocessed N, changed M" with rollback.
- Text cleanup never changes meaning: amounts, names and phones change only in format.
- What was done from an old interpretation is updated by §2.4.
- A new rule first passes the golden set; if it got worse, no mass reprocessing.

**In the feed** a message is shown **processed**, not raw. A message with history or links has a history icon; it
opens the message details on the right (§5): versions swipe left and right down to the source (each says what it
is and when), next to the message's tasks. No swipe on a message in the feed: tap — action panel, long press —
selection (§5). "Linked" means the reply chain and messages of shared tasks.

### 2.8 Tasks — the main entity; batch triage (2026-11-17)

A message is raw material; the task is why it came. Everything to be done with messages becomes a task, and the
feed holds its sources. Creation and every change are `task_change` events (§2.3).

**A task has** a title, roles, a status, dates, a template (what to do — registry data), source messages (many to
many), triage confidence and its creator (triage with processor version, or the owner).

**Parties:** `me`, `ai`, `system`, `tg:<user id>`, `tel:<+digits>`, `group:tg:<chat id>` (a Telegram group as a
team), `name:<as said>` (known by name only, until P7). One Telegram user is one party across BY, PL and the task
bot. P7 will merge `tg:`, `tel:` and `name:` of one person.

**Roles** — all optional except the responsible:

| Role | Who | Default |
|---|---|---|
| author | who asked | author of the source message; my own promise — me |
| responsible | answers for the result | me if the task came to me; otherwise whom the chat asks |
| executors | who does it (several) | empty until accepted or delegated |
| controller | who checks | the responsible if the executor is someone else; me if I delegated (author me, responsible not me) |
| watchers | who is informed | conversation participants I forwarded to |
| counterparty | organization | the author's organization (P7) or chosen |

An executor can be any party: me, AI (text fixes, classification, fields), the system (a script or connector:
diary, accounting, plan), a person (through the bot, waiting for «принял»).

**Tasks without me** (2026-11-18). Triage creates tasks in every tracked chat, also where I have no role (a client
asks a partner, a partner asks another). Responsible and executor are the people in the chat, I am a watcher. Such
tasks are in the «Команда» filter only: not in my lists, they do not make a conversation «ждёт меня» and send me
no reminders.

**Statuses:** `inbox` (new, needs a decision) → `todo` (accepted) → `doing` → `waiting` (`waiting_for`: party and
date) → `review` (an executor reported, waits for checking) → `done`; plus `deferred` (until a date) and
`cancelled`. «Учтено» is a filter, not a status: `done` with no gaps in the report.

**Dates:** `due` (date or date-time), `plan` (start and duration — for Calendar), `remind_at`. **Promise:** who
promised what by when, with the quoted message. "I'll do it tomorrow" — a task for me with a due date; someone's
"I'll send the address tonight" — a `waiting` task with `waiting_for` = that person. **External copies:**
`external_refs` — ids in Google and Planfix with a sync version. Old single-assignee `task_change` events are still read.

**One-tap transitions** (in Stream and in the bot):

| Action | Change |
|---|---|
| «Принять» | executor me, `todo` |
| «Поручить…» | executor a person, team or AI; controller me; the assignment message goes out after «да» |
| «Принял» (executor) | `todo` for the executor |
| «Отложить до…» | `deferred`, `remind_at` |
| «Жду…» | `waiting`, `waiting_for` |
| «Готово» (any open status, a new task too) / «Проверил» | `done` at once; report fields of the template go to `report.missing` for the evening summary (§2.9) |
| «Готово» reported by an executor via the bot (stage 3) | `review`, a check task for me |
| Due | today / tomorrow / this week / a date |

**One task in work; pause and return** (2026-11-19, task manager spec §5.4). My task in `doing` is the one I am
on now; «▶ В работу» on another pauses it: back to `todo` with `resume_note` — where I stopped (the first unticked
item). With nothing in work, the pulse offers «Вернуться к: … — дальше: …»; returning clears the note. «Вернуть»
undoes both changes. Time in work comes from the status history (no manual timer) — for the report and, later,
for forecasting how long similar tasks take.

**Act where the task is seen** (2026-11-19). Task rows and task plaques in a conversation have a round mark on the
left: tap — «Готово». Swipe right — «Готово» too; swipe left — «Когда?» (today, tomorrow, this week, a date). A tap
on the row opens details. Every action shows a toast with «Вернуть» for a few seconds; undo is a new `task_change`
restoring the previous values. The same
actions work as text or voice in «Я»: "move the call to Anna to Friday".

**Batch triage.** After a message the triage waits for a quiet window (`registry/tasks.json`: `quiet_s`, now 60 s;
`quiet_s_by_stream` for chats, now 180 s) counted from the last message of that conversation; each new message
restarts it. Then everything new is triaged together. **Context is the last session** (owner, 2026-11-23,
`triage-ai-v19`): a conversation is the queue's one (§2.5): a Telegram chat, one phone number with its calls, SMS,
Viber and WhatsApp, my notes. A session is its run of messages without a pause longer than `session_gap_h` (now
4 h). The AI sees the whole session before the new messages, however long ago it began (up to
`session_messages`, now 60). When that session does not say what the new messages are about, the AI answers
`need_earlier` and is asked again with the session before it added, at most `earlier_max` (now 2) times; still
unclear — a question `ask` (v21), or nothing: a message no record fits stays just conversation. Each step back is a run in the AI log. **«✨ Разобрать заново»** on an open
conversation sends its last session again; what the AI decided there and I have not answered (unconfirmed tasks,
waiting proposals) is replaced, and the AI log marks it `replaced` — material for the weekly report and for scripts
(§9, rule of three). **Conversation to records** (owner, 2026-11-23/24, `triage-ai-v21`, replaces the topics-first scheme of v20):
the triage reads the new stretch with the session before it and the records of the interlocutor (§2.5) — title, kind,
status, roles, due, items, last 3 messages — and the owner's tags of those messages, and returns a list of actions,
each with `message_ids`, a reason and a confidence: `link` (messages to an existing record; applied by the system at
once, shown under the message as «→ «название» ↩»; the owner removes or moves it; the owner's own links are never
touched), `update` (title, due, items, «looks done» with a report draft; only a proposal ✓ ✕), `create` (a new record;
unconfirmed or at once, by the mode on the System screen), `create_done` (paid work that fitted in the talk — a done
task with a report draft), `ask` (the AI doubts — a question with 2–3 answer buttons and a free answer, shown as
«❓ …» on the queue tile and in the conversation head; the answer applies the choice and is the outcome in the AI log).
Nothing is the default: a message with no action is just talk; there is no mandatory outcome per message. Rules: a
**continuation of talk continues the record** (a repeat, a clarification, «ну что там?», «готово», «работает, спасибо»
is `link`; a new record only when no record fits); a **task** is a request to me, my promise, an agreed visit or
meeting — whoever asks, a client, a partner or family; in doubt between a task and nothing — an unconfirmed task, in
doubt which record — `ask`; **done work** is a request and its execution that fitted in the talk; a free consultation
solved by an answer or a call is nothing (v17); money named — a «деньги» record; a note — in my own input, in others'
talk only when I tagged it; discussion of work, clients, news, greetings — nothing. **A tag is an order to the
triage** (`#задача`, `#расход`, `#доход`, `#заметка`, `#идея`, `#поручить`, data in `registry/tags.json`): it triggers
the triage of its session at once, also after an earlier triage, and weighs more than the AI's opinion; when it
cannot comply, the AI log says why. **A closed record is not reopened:** a new request about it is a new unconfirmed
record with `repeat_of` pointing to the old one and its own report (the sum may be empty). A new request to an open
record is `link` plus a proposed `update`; the waiting proposal holds the conversation as an unconfirmed record does.
**«✨ Сверить с перепиской»** on a record reads the conversations that have its messages (from the session before the
first one to today) and gives only proposals ✓ ✕: pull in messages, take out messages (with a hint where), rename,
due, items, status, merge a duplicate; nothing applies by itself and the owner's records are never reshaped.
**«✨ Разобрать заново»** in a conversation runs v21 on its last session and replaces only the AI's own: waiting
proposals, unconfirmed AI records, system links the owner did not touch. Before v21 ships, `pnpm golden` runs the
real AI over `golden/` (fictional cases); the threshold: no more missed tasks than v19 and fewer duplicates.
**A batch is a window, not one task:** a message goes to zero, one or several records, including open ones (a
clarification of an old record); two matters in one message give two records. There is no mandatory outcome per
message and no default «разобрать» task: a message with no action is just talk. `conversation_only` stays an optional
output meaning «не требует ответа» (e.g. «спасибо, работает» does not hold the queue). `#поручить` with a person is a
task on that person plus a draft of the assignment in the input of their conversation; only the owner sends it
(class B). Owner corrections (move to another record, merge, cancel) are events and golden examples.

**Work changes when an obligation changes.** A request, acceptance, commitment, or material change to an existing
task can start or advance work. An announcement, forward, or retelling of a plan already in place stays in the
conversation. A date, an imperative inside a quotation, and a change of recipient are context. The planner sees
direction and available forward metadata, and explicitly returns `conversation_only` IDs. Those messages are
handled by a versioned `triage_result` journal event, regardless of channel or phrasing. The queue reads this outcome
without a hidden task. If a message adds an independent request alongside an announcement, the task describes only
the request. Own notes and material shared into Stream remain captures. A question or consultation answered in
the conversation or by a call (how to, what to choose, what it costs, what an error means) is frequent and not billed,
so it stays in the conversation; a task starts only when work grows out of it (a visit, remote access, a setup, an
order, an invoice, an offer) or the owner promises to do something later (owner, 2026-11-21, `triage-ai-v17`). A visit, meeting or call agreed for
a day or a time is work: a task due that day, even when the rest is picking the time (`triage-ai-v18`).

**Which task a message belongs to** (2026-11-18). Triage sees all open tasks of the interlocutor (by conversation, role party, counterparty) and the latest changed
of others (`others_in_context`) with their last messages, chats and last activity, plus tasks closed or cancelled within
`reopen_days` (now 30).
- A message that clearly continues a closed task reopens it (`todo`) and joins it; filed tasks (diary, note,
  «без дела») are not reopened, the message just joins.
- Several likely tasks: the message goes to the most likely one, and under it appears «О каком деле?» with the
  chosen one (✓), up to three alternatives and «Новое дело». A tap moves the message (a closed task reopens);
  tapping the chosen one confirms. The answer is a task event and a golden example.
- **An existing task is changed only by proposal** (owner, 2026-11-21, `triage-ai-v15`, narrowed by v21,
  docs/plans/2026-11-21-ai-proposals-design.md): the triage never changes the content of an existing task by itself.
  Title, due, checklist items, «Готово?», project and counterparty it would change become a proposal in its
  `triage_result`; under the message — «ИИ предлагает в задачу: …», the reason in one line, «+ Новое дело», «✕ Ни с
  чем». ✓ applies the whole proposal; a waiting proposal holds the conversation in the queue. Since v21 the link of
  messages to an existing record (`link`) is applied by the system with «↩» to undo; new tasks are made by the triage
  itself.
- **Unconfirmed tasks** (owner, 2026-11-21, `triage-ai-v16`, docs/DOCUMENTATION.md): a
  conversation's record is empty, unconfirmed or real. The System screen chooses how the AI makes new tasks:
  «ИИ предлагает — я подтверждаю» (default: `task_change.unconfirmed: true`) or «ИИ создаёт сразу». An unconfirmed task
  shows only in its conversation («ИИ: «…»» ✓ ✕ with the reason) and under «Неподтверждённые»; the owner's ✓ or any
  edit confirms it (v21 drops the «задача» switch: it contradicted «✨ does not touch mine»). Filed notes and done work
  (`create_done`) never wait: they are written confirmed in either mode, and a closed record is never hidden as unconfirmed.
  Since v21 there is no default «Разобрать» task for messages the AI left out; the «Разобрать» filter
  (`registry/filters.json`) now shows open tasks with status `inbox` — the AI's records made with low confidence.
- **The AI log** (same date): every run (what the AI was shown and answered, gzipped, wiped after
  `ai_log.keep_days`) and every decision with its reason and the owner's verdict — accepted, moved to another task,
  rejected; a task the AI made becomes «undone» when the owner cancels it or takes its messages out. The «Разбор
  задач (ИИ)» card on the System screen shows the week; the weekly analyst (§9) reads the log later.

**AI now, scripts later.** The AI does all triage for now (`registry/tasks.json`: model, spending limit, templates
with instructions). A repeated scenario (rule of three, §9) gets its own script; then AI is called only for unclear
cases: no tags, low confidence, several candidate tasks. The same applies to tags and message links.

**Three shapes of work** (2026-11-19, a trial — the owner decides after using it):
- **A job** — one task with a **checklist**. In a work chat (Telegram BY / PL, phone) new requests of the same
  person about the same matter become items of their open job task: "install the program", then "also this", an
  hour later "I forgot that". A job closed within `job_days` (registry) that the person writes about again ("it
  broke again") comes back to work with a new item. When a job grows past one action, triage renames it to a
  general title ("Client A: computer setup"). One report per job.
- **Separate tasks** — the owner's own notes and personal chats (family, friends): each matter is its own task
  with its own date, grouped by tags and people in the «Задачи» view (§5), never folded into one.
- **A list** — one message that enumerates things ("buy a cable, connectors and ties") is one task with a checklist.

Triage chooses the shape from the source, the open and recently closed tasks and their items. A checklist item
is text with «сделано»; it has no roles or dates. Items live in `task_change` (`items_add`, `items_set`,
`items_remove`). Triage never renames a task the owner named. «Отдельной задачей» on an item makes it a task of its
own. The add field uses a circled plus. Corrections are golden examples.

**Subtasks (owner, 2026-12-24: «делать подзадачи, которые можно поручить кому-то … превращение в проекты и обратно»).** A task's steps are one
list. A step begins as a line of the checklist; when it is opened, given to someone or gets a day or a record it **grows by itself** into a
task inside the first one (`parent`, the same id), with its own people, days, records and report. There is no choice between «пункт» and
«подзадача». Rules: at most three levels; an undated part of mine stands only inside its open task, one with a day or a person also in its own box
(«↳ …» names the task); in the same project the task stands for its parts in lists, boards and counts; the totals of a task include its
parts; closing a task with open parts asks — close them too, leave them as tasks of their own, or not now; a part given to a person shows them that
part alone. **Turning:** a part is taken out («Сделать отдельной задачей»), a task put into another («Вложить»), a task turned into a project
(the project has the task's id, its lines and parts become tasks) and the project folded back («Свернуть в задачу»: the same task opens again,
sections become tags, the project is archived, a project with projects inside refuses). Ids, people, days, records and reports survive every turn. The
next time of a repeating task gets its parts again with their people, days moved along.

**A task after another (2026-12-24).** «Жду…» names a person or a task (`after`). While that task is open this one stands in «Жду» («после: …»), whatever its
day; when it closes, the turn comes by itself. Two that wait for each other wait for nobody.

**Filed outcomes stay tasks** with `filed`: they do not affect conversation state and are excluded from default
filters, processes and mirrors.

**Task list** — the «Задачи» view (§5): saved filter «Сегодня» by default; a tap opens task details on the right.
«Сделать задачей» is in the message action panel.

### 2.9 Recipients; closing a task (2026-11-18)

**The row above the input** (2026-11-19, replaces «#» on the left and «кому» on the right):
- left — the only button, round «связь»: it opens the **link window** (below);
- then chips of what the next message carries: the chosen conversation or task, the recipient, switched-on and
  suggested tags (§2.2; suggested ones are put away for now); × or a tap removes a chosen item;
- right — the view switch with a counter (§5);
- replying to a chat message chooses its contact as the recipient; nobody chosen — a note to myself, nothing goes
  out. Each recipient is its own send (class C) with a status under the reply; for now one recipient per message;
- a personal chat accepts text only and only within the 24-hour window (§8.2): such a recipient is struck out, and
  sending offers «Открыть» the chat in Telegram.

**Link window** — one popup with sections **Метки · Контакты · Беседы · Задачи**. In each section the most likely
items come first and a swipe left shows the less likely ones; long items (contacts, conversations, tasks) go in
pages, swiped left and right. A tap on a section title expands it to the whole window with «назад» left of the
title (search and the full list there; «+ новая метка» in Метки, the pin star in Контакты). Choosing:
- a tag — switches it on or off for the next message;
- a contact — the recipient;
- a conversation — the next message goes into it: it continues the conversation's last message, and a chat's
  contact becomes the recipient;
- a task — the next message is added to that task when sent.
Likely first: tags by the suggester (§2.2); contacts pinned, then frequent; conversations — the open one, then
«срочно» and «ждёт меня», then recent; tasks — the open one, those of the open conversation, «Сегодня», then
recently changed. The window stays on screen; nothing navigates away.

**Address book** — the start of P7: contacts and groups one can write to (personal Telegram chats, groups with the
bot; later phones and mail) — the Контакты section of the link window: pinned first, then the most frequent (from
the journal, `address_book.frequent_days` in `registry/telegram.json`). A group is a recipient too, e.g. the
partners' work group for new requests. Untracked chats and foreign groups are not in it. Pin — the star in the
expanded section (with search); pinning is a `pin` / `unpin` correction on a message of that chat.

**Closing — one tap, report later** (2026-11-19). «Готово» closes at once; no report form on closing — it
punished the owner for doing the work. Report fields required by the template go to `report.missing`: such tasks
are in «Не учтено» and the evening summary.
- When triage sees "done" about a task it does not close it silently: it sets `proposed: done` («готово?» on the
  plaque and row), and task details and its last message show «Задача выполнена?» with «Да» (closes like
  «Готово») and «Ещё нет» (drops the question).
- «Заполнить отчёт» in a closed task with gaps: fields from the template (`report_fields`, the template's `report`,
  else `report_default`): start, duration (90, 1:30, 1,5 ч), price, costs with currency, tags, a one-line result.
  Empty fields stay in `missing`. Prefilling from text and message times — with step 3.
- **The report offered, the reason asked** (owner, 2026-12-06: «по завершению задачи надо предлагать написать отчёт, из
  которого ИИ будет доставать параметры: что сделано, что осталось, сколько заняло»). Closing stays one tap; a task
  closed from its card then offers «Написать отчёт» (or «Позже»), never blocking. The report window: free text
  («что сделано · что осталось · сколько заняло»), «✨ Разобрать» (`report-ai-v1`: the AI fills the fields from the
  text — a preview the owner edits, nothing saved by itself), «Результат» (the old one-line `note`, retitled),
  «Что осталось» (`left`) and the template's fields. The text itself is kept (`text`, up to 4000 characters) for
  later reading. «Что осталось» offers «Создать следующую задачу» with the same counterparty and project.
  «Отменить» asks «Причина» — reasons from the registry (`cancel_reasons`), own words or none; it goes to
  `report.note`, shown as «Причина: …» on the task page.

### 2.10 Processes, task bot, mirrors (P14 stages 3–7)

Later stages, one at a time after a week of using the previous one; details and open questions in
`docs/plans/2026-11-18-p14-conversations-tasks-design.md`.
- **Processes** — rules as data (`registry/processes.json`): a task filter + a timer from a field + an action
  (remind me, ask me with a draft to people, raise the conversation, add to the summary), with spam protection
  (frequency, daily limit, quiet hours). Nothing goes to people without «да».
- **Task bot** — a separate bot: the owner gets reminders and questions with buttons; partners get assignments
  with «Принять» / «Не могу» and a report.
- **Mirrors** — Google Tasks, Calendar, Planfix (§2.3); which tasks a mirror gets is set on the project (§2.11).

### 2.11 Projects (2026-11-19)

As in Todoist, TickTick and Planfix, a project is a **container**: **a task lives in exactly one project**, or in
«Входящие» without one. Everything many-valued (topic, client, urgency, place) stays a tag (§2.2). One project per
task is what makes mirrors unambiguous: a tag could point a task to two CRMs at once, a project cannot.

**A project** is data the owner edits without code; its names and external ids are content, so projects live in
the journal as `project_change` events (a new event kind; a contract change with a `decisions.md` entry when
built), not in git. A project has:
- a title, a parent (projects nest into folders), a kind, a status (active / paused / done / archived);
- sections — the columns of its board and the parts of its list (e.g. «Идеи · Следующее · В работе · Готово»);
- defaults for its tasks: counterparty, responsible, tags;
- **a mirror** (optional): connector (Planfix, the Polish CRM, Google), the target there (a project, a pipeline),
  which fields and in which direction; leaving the project — the old copy is closed or kept there (a setting).

**Two kinds:**
- **Stream** — ongoing work without an end («Удалёнка BY», «Работа PL»): requests come and go, usually mirrored
  to a CRM, reported by period.
- **Project with a goal** (Stream, a website, a move): a roadmap of milestones, a backlog, and always **one next
  action**. The next action shows in «Сегодня» / «Дальше» or is delegated (a person, a group, AI). An active
  project with no open next action, or with no change for `stale_days`, comes up in the evening summary and in
  the weekly review: «следующий шаг, отложить или закрыть?». An idea about a project goes to its backlog (section
  «Идеи»), not filed away.

**How a task gets its project** (cheapest first): the project chosen in the link window (§2.9) or named with a
`#tag`; triage by content against the project's **scope** — «Что сюда относится», in the owner's words (2026-11-20:
before it, every task of a project's source went there, personal ones too). The source (`sources`: Telegram BY,
Telegram PL, phone, own notes) is only a hint: the planner sees each message's source project, but puts a task into a
project only when the matter fits its scope; no project is filled in by the source alone. When unsure, triage leaves the
project empty and names up to three candidates (`project_options`): the task shows «В какой проект?» with them.
Triage sets the project of a new task, or of an existing one that has none; it never moves a task the owner placed.
An idea about a known project becomes a task in its «ideas» section (not a filed note); ideas stay out of «Сегодня».
 Moving a task to another project is an owner correction and a
golden example; it moves the task to the other mirror by the projects' settings.

**Projects inside projects (owner, 2026-12-24: sites in development and in maintenance).** A site is a project inside «Сайты»; its scheduled
work is repeating tasks, the urgent — tasks of high priority; subtasks stay the steps of one job. «Изменить» of a project has «Внутри
проекта» (the top, or any project but itself and those inside it; its tasks go with it) and «+ Подпроект» (of the parent's kind, it opens).
The own filters' «Проект» takes the projects inside it too, «Вид проекта» — a stream or a project with a result: «Сайты» + «Поток» —
the sites in maintenance.
**Views:** the left panel shows the project tree with counts; a project opens as its list by sections or as a
board (drag between sections changes the section, not the status), and a project with a goal also as its
roadmap. The same saved filters (§5) work inside a project; «Сегодня» gathers next actions from all active
projects.

**A project in the top bar (owner, 2026-12-24: «в рабочем поле только нужная в текущей работе информация»).** An open project names itself in
the top bar: the parent small above the name; a tap on the name lists the projects around it (the parent, those beside it, those inside it,
«+ Подпроект», the task it grew from, «Закрыть проект»). Beside it: «Список · Канбан» (a phone — one icon with a menu), the board's filter
(shown only when pressed or when something is chosen), «Колонки и карточки» (the board's view) and ✎ — the settings, in the right column
on a computer, over the whole screen on a phone. The work field keeps the board or the list and «Нет следующего шага» when it is so. A
project has no calendar of its own: the calendar is its own section.

### 2.12 The GTD skeleton: boxes, contexts, goals, own filters (2026-11-30)

The owner used Doit.im and wants its GTD skeleton inside Stream (spec `docs/plans/2026-11-30-gtd-tasks-spec.md`,
plan `docs/plans/2026-11-30-gtd-tasks-plan.md`, approved 2026-11-30). It adds structure to the tasks; conversations,
triage, roles, the dashboard and the task card stay. Every new field is optional: the triage fills what it can
(«завтра» — a start, «позвонить» — the Phone context), the owner corrects.

**A box is computed, never stored** — «when to take it on», first match wins: Входящие (open and unconfirmed or
`inbox`) · Жду (`waiting`, after another task) · Контроль (delegated: I control, someone else executes) · Когда-нибудь (`someday`, or in a
project's «Идеи») · Сегодня (`doing`, a start or a due on or before today) · Завтра (start tomorrow) · Запланировано
(start later) · Следующие (the rest). A task without a start goes by its due's day: due tomorrow — Завтра, later —
Запланировано (owner, 2026-12-07: a task «на завтра» with only a due date was in Следующие); a due keeps the task out
of Следующие, as an overdue one stays in Сегодня. **A task stands in several boxes** (owner, 2026-12-31, after Doit.im): its own
box (above; the «Когда?» window marks it) and also — «Завтра»: tomorrow and the next days, three in all (`SOON_DAYS`), by day;
«Запланировано»: every open sorted task with a start or a due — «Просрочено», then the days from today (its
calendar and feed open on today); «Контроль» (after «Жду»): what I gave and check — «На проверке», «Просрочено», by the due, «Без
срока»; it is computed, no window or drop puts a task there. A task I gave stands in no other list — boxes, the day plan, the
calendar — until it is late (a start or a due before today): then also in «Сегодня» and «Запланировано» under «Просрочено»; the
count of «Контроль» has its late ones beside it in red (owner, 2026-12-31). «Следующие» like Doit.im's «по одной»: of each project only the first
of its undated tasks, by the project's sections, then its order; undated tasks without a project all; «Все задачи проектов» in the
list's menu shows them all. «Сегодня» keeps the late ones on top («Просрочено»), after ⚡ and «На проверке» (done by the one I gave
it to); a delegated task is never in my «Сегодня» otherwise. **Calendar events in the boxes** (owner, 2026-12-07: «пока что
добавлять события в список», a full calendar to be designed): Сегодня and Завтра show the day's Google events in a
folding block «Календарь» on top, Запланировано under each day of its feed; grey rows, not
tasks — not counted, no «Готово»; a tap opens the event window. «Stream» and hidden calendars are left out.
**«Запланировано»: Календарь · Лента · Список** (task views design §6, stage 4, 2026-12-15). The feed — the days in a row from
the day after tomorrow: two weeks whole, a free day one line «Свободно» (a tap or «+» adds a task on it), then only the days with
something, under the months' heads; in a day its load, the events, the tasks with a time, the rest; a task carried onto a day gets
it as its start. The list is short: «Эта неделя · Следующая неделя · Этот месяц · Позже», without events. The calendar's bar has «Лента».
**The calendar** (owner, 2026-12-07, after aCalendar+; design `docs/plans/2026-12-07-calendar-design.md`): the second
view of Сегодня, Завтра, Запланировано, switched «Список ↔ Календарь» on the device. Tasks and events live together:
the day by hours (timed things side by side, «Готово» in the grid; on the right the date, all-day events, tasks
without a time — today also the late and in-work ones — and a mini month), the week of 8 cells (seven days and the
mini month). A vertical swipe — the next or previous day or week; to the right — the week, to the left — the day; a
swipe from the screen edge stays the panels'. The bar keeps the day's title, notes, contacts and «Сегодня». A task
stands on its start, else its due, with its estimate (30 min without one). **Editing in the grid** (stage 2): a task
(a block, or a line without a time) or an event of a calendar I may change is dragged onto an hour — a 15-minute step,
the task through the «Когда?» change, the event through the event window's request, its length kept; a long press
(the right mouse button) on an empty hour offers «Задача / Событие» at that time (the quick-add sheet or the
new-event window). **Stretching, «без времени», working hours** (owner, 2026-12-31): a long press without moving (the right
mouse button) on a block picks it — a frame and a handle on each edge; pulling one moves that edge by 15 minutes: a task's start
and estimate, an event's times. A block dropped into the side column loses its time — a task keeps its day (a due with a time
keeps only its day), an event becomes all day; an all-day event dragged onto an hour lasts an hour. The day by hours shows working
hours, 8 to 22 on every day, weekends too; a day with something earlier or later is stretched to it; «Рабочие часы» in the bar
switches to all 24 and back, the choice stays on the device. A task moves from Запланировано to Завтра and Сегодня by itself. **The start**
(`start`: a date and an optional time) is when to take a task on; the due is what it must be done by; `plan` stays the
block in the calendar (its day counts as a start). **`deferred` is folded into the start:** «Отложить до…» sets the
start; an old deferred task reads its `remind_at` day as the start (derived, no events written). **The «Задачи»
panel:** «▶ Сейчас», then «Собрать» (Входящие) and «Фокус» (Сегодня · Следующие · Завтра · Запланировано ·
Когда-нибудь · Жду, with counts), «Проекты», «Мои виды» (saved views, when any) and «Ещё» (folded: Все мои · Поручено
мной · Законченные · Отменённые and «Свой фильтр» — time and state, role, person or counterparty, «Сохранить в «Мои
виды»»). The old filters that were the boxes under other names (Текущие = ⚡ Сейчас, Неподтверждённые = Входящие, В
ожидании = Жду, Будущие = Запланировано) left the panel (review step 4, 2026-12-01); a saved view with them still opens. **«Когда?»**
(a swipe left on a row, the card's chips) opens one window: the boxes on the left, a calendar and a time on the right,
the due below.

**Stages** (one deploy and a week of use each): 1 boxes and the «Когда?» window; 2 quick add with a syntax (`#` tag or
project, `@` context, `!`–`!!!` priority, `^` start, «до …» due, `~` someday, `→` assignee), batches, priority (a weight
in the importance formula, set by the AI only on explicit urgency), the task's own tags, an estimate; 3 contexts
(`context_change`, five by default in `registry/contexts.json`, one per task) and goals above projects (`goal_change`,
a project's `goal`; the project kind `goal` is shown as «проект с результатом»), a project's start, due, context,
«Сделать проектом»; 4 own filters as journal events (`filter_change`: conditions in the language of
`registry/filters.json`, grouping, order), the trash; 5 repeats like Doit (weekdays, «2nd Tuesday», an end) and
several reminders delivered by the Android companion; 6 reviews (morning, evening, weekly); 7 the triage sets the new
fields. **Rows and the card like Doit.im** (owner, 2026-11-30): a row is ⠿ (drag handle; on a touch screen hidden — the done mark drags the row, a tap still closes the task) · ○ · the title on a line
of its own (up to two lines) · under it one quiet line: the date (the start: a time today, «завтра», a weekday, «4.12»;
else «до» the due; a passed one orange — none when the group's head says it, only the time then), then the facts
(project, ☑, people; my own tasks do not say «Я») · who else does it as a circle with their letters · ⚡ only on the task in work (owner, 2026-12-24;
for the others it is in the row's window and beside ⋯ of the task). **Manual order everywhere** (owner, 2026-11-30, overrides «only in a project»): one
`order` per task (Doit's `pos`); a list sorts each group by it, unordered tasks after the ordered; a drag writes it —
the whole group once, then one task between its neighbours. A drag into another day of «Запланировано» moves the
start, into «Сегодня» — the start today, into another section of a project — the section; onto a box or a project of
the left panel — the box or the project; ↑ ↓ on a focused handle move by one row. **⚡ (Doit Now)** puts the task in
work («▶ В работу»: the one in work before is paused), on top of «Сегодня» in the group «⚡ Сейчас» and of «▶ Сейчас»;
again — a pause. The time is in the task's log and comments: «⚡ в работе» and «⏸ пауза · в работе 25 мин»; order
changes are not logged. **The card on a phone** (owner, 2026-11-30, «ничего не влезает» — the head took 70% of the
screen): the screen's header carries «когда · срок · проект» (a passed day orange; a tap opens «Поля») instead of the
word «Задача»; the head is ○ title (two lines at most) ⚡ and one row of tabs «Переписка N · Подзадачи 0/3 · Описание ·
Поля»; the rest of the screen is the open tab's — the conversation by default, the subtasks with «Добавить
подзадачу», the description with a call and a map, the fields: the «Когда?» window, the chips, the estimate
(`estimate_min`), the time in work, «В корзину» (cancel, with «Вернуть»), «✨ Сверить», roles, counterparty, origin. A
task with nobody to talk with shows its comments and log.

**Stage 2, fields and the row (owner, 2026-12-02, after the mobile Doit.im, `docs/reviews/2026-12-02-doit-mobile-comparison.md`):**
a task gets `priority` (0–3; the row's left bar — low blue, medium orange, high red), its own `tags` (`tags_add` /
`tags_remove`, at most five; the tags of its messages stay apart) and one `context`. Contexts are `context_change`
events (`create`, rename, `archived`); Дом, Офис, Компьютер, Телефон, В городе come from `registry/contexts.json` with
fixed ids, so a rename is an ordinary change. The row's quiet line reads as in Doit: `время · @контекст · #проект · ☑ ·
люди`; on the right the estimate as a «помидор» with the number of 25-minute pomodoros (`estimate_min`, any estimate is at
least one). The card's «Поля» chips set priority, context (and a new one) and tags.
**Groups, order, the list menu** (same day): «Сегодня» reads as Doit's Today — ⚡ Сейчас · До сегодня · Весь день ·
До полудня · После полудня (by the start time). A box sorts by Doit's FAQ rules: priority ↓ → due ↑ → start ↑ → change;
«Запланировано» start first; «Входящие» by change, newest first. The list head's «···» menu replaces the grouping
switch: group by due (the list's own), time of day, priority, context, project, tags, people or not at all; and the tag
filter — only tags used in that list, several chosen mean a task has all of them.
**Quick add** (same day): «+» → «Задача» opens a sheet with one line and signs as in
Doit.im — `^` when (`^завтра 10:00`, `^пт`, `^через 3 дня`, `^5.12`), `@` context, `#` project (an unknown name is a tag),
`&` tag, `!` `!!` `!!!` priority, `до пятницы` due (only when a date follows), `~` someday; names with spaces are typed
without them (`#сайтклиента`). A toolbar of the five signs offers the choices; a line under the input says what will be
set; «Добавить» keeps the sheet open for the next task («Добавлено: Входящие»), «Готово» closes it. A start or `~`
decides the box itself. «Пакет» turns the line into a box of many: every line is a task with its own signs, a line
with an indent or a dash is an item of the checklist of the task above. Dates are read without the AI (`web/quickparse.js`, 45 cases in `test/quickparse.test.ts`).
**Switching lists on a phone** (same day): a long press on the «Задачи» tab lifts a column of the boxes (Сегодня ·
Входящие · Следующие · Завтра · Запланировано · Когда-нибудь · Жду, each with its count); one tap puts that list in front
without the left panel. The panel's «Контексты» section lists the contexts with counts; a tap shows my open tasks of it
(the list is named «@Контекст»). The icon's shortcuts: «Новая задача» (`/?add=1`) opens the quick add, «Сегодня»
(`/?list=today`) the box. The card's estimate also has «− 🍅N +» in steps of 25 minutes.

**Stage 3, goals, «Переместить», «Сделать проектом» (owner, 2026-12-02):** a goal is a result above projects and
tasks (`goal_change`: title, description, due day, `active` · `done` · `archived`, `pos`); a project and a task each
have one `goal` (a project inside a goal project inherits it); progress is closed tasks over all of them (cancelled,
filed and unconfirmed not counted). The panel's «Цели» lists them with open counts; a goal's page shows the due, the
progress bar, the description, its projects with their own progress and «нет следующего шага», then its tasks as a list.
The project kind `goal` is called **«проект с результатом»** (▣) so the word «цель» means only the goal above.
A project also gets `start`, `due`, `someday` and a default `context` for its new tasks: a project with a start ahead
or «когда-нибудь» is **inactive** (muted in the tree, «неактивен до 10.01», its tasks are no next actions) and becomes
active by itself on the day of the start; paused, done and archived keep their own statuses. **«Переместить»** is one sheet
for one task or many: the boxes on top, a switch Проект | Контекст | Цель under them, «Не задан», the choices and
«+ Новый …» (a project, context or goal made on the spot); one «Вернуть» undoes the whole move. It opens from the list's
«···» → «Изменить» (the **edit mode**: a round mark on every row, a bar at the bottom — ⚡ В работу for exactly one task, «Переместить», «Сделать проектом» and «Готово» for any number) and from the task's «Ещё» level («Переместить…»,
«Сделать проектом», «Выбрать несколько»). **«Сделать проектом»**: the task's title, description (as «Что сюда
относится»), start, due, goal and context go to a new project of the kind «с результатом» (inside the task's project, if it
has one); the checklist items become its tasks (the first in «Следующее», the rest in «Позже», a done item stays done);
the task is cancelled with «Стала проектом «…»». Ids come from the task's id, so a second tap writes the same events,
not a second project. Several picked tasks each become their own project. A task can also be dragged by its ⠿ onto a goal of the
panel (sets its `goal`), and a list can be grouped «По цели» (the task's own goal or its project's).

**Stage 4, own filters and the bin (owner, 2026-12-02):** a filter is a journal record — `filter_change` (create, update, archive;
`ref {type: filter, id}`): a title, a **base view** (`when` / `whose` / `box` / `where` of the panel, so a view saved on the device
moves in as it was), **conditions** in the language of `registry/filters.json` (`all` / `any`, nested groups) and the grouping
and the order of its list. The language gains fields — priority, context, project, goal, counterparty, an own tag, a party in
any role, free text, estimate — and four date fields (due, start, closed, created) tested against a **named range**: today,
tomorrow, yesterday, this / next / last week, the working week, this / next / last month, the next or last N days, «до сегодня»;
a week starts on Monday (`week_start`, 1 by default; 0 — Sunday). Ops are `in` · `not_in` · `includes` · `excludes` · `empty` ·
`not_empty` · `within` · `not_within` · `contains` · `not_contains`; an unknown field, op or range matches nothing and never
throws. The editor (the panel's «Мои фильтры» → «+ Новый фильтр», a pencil, «···» of its list → «Изменить фильтр») is one window:
the title, what to show (open · any · closed · cancelled · the bin, whose), the rows «поле — условие — значение» with «+ Условие»
(all or any), the grouping, the order and a live count of the tasks that fit; nothing is written until «Сохранить». The list's
«···» menu has **one row «Порядок»** (manual · due · start · priority · title · change · creation) beside the groupings; on an
own filter both are saved **into the filter**, on any other list on the device. The views kept on a device («Мои виды») move into
the journal with one tap, once: the id of the filter and of its event come from the id of the saved view, so a second tap or a
second device writes the same record (rule 8). **The bin:** «В корзину» makes a task `cancelled` with `trashed: true`; it shows in
«Корзина» (in «Ещё»), not in «Отменённые»; «Восстановить» (and «Вернуть в работу») sets `todo` and `trashed: false`; «Очистить
корзину» files the trashed tasks away (`filed`) — hidden, never deleted: the journal keeps every event, and «Вернуть» undoes it.
Closed lists (done, cancelled, the bin) read by the day they were closed — «Сегодня», «Вчера», the date.

**Doit.im gaps (owner, 2026-12-06; plan `docs/plans/done/2026-12-06-doit-gaps-email-plan.md`).** Not wanted: sending and
receiving tasks, a desktop capture hotkey, tasks by e-mail, native apps. Done in order:
- **Manual sync** beside the automatic one: ⋮ → «Обновить сейчас» sends the device's queue, reconnects the live stream,
  reloads the journal and reads the Google calendars again.
  On return from the background the app catches up from its last continuous journal position, even across many
  pages. A live message alone cannot advance that position. The status line distinguishes catching up and an
  incomplete refresh from being online. A failed catch-up retries while visible, including with a working live
  connection. Manual refresh must report incomplete reads, and cached content stays available on failure.
- **The day's load** (Daily Plan): «Сегодня» and each day of the plan say «Оценка 3 ч 20 мин · в работе 45 мин · без
  оценки 2» — the estimates of the open tasks, the time in work, how many have none.
- **Subtasks in a manual order:** ⠿ on a checklist item drags it (↑ ↓ on the focused handle); `items_order` in a
  task change lists the items' ids, the rest follow as they were.
- **The evening review** (Daily Review): after `review.evening_at` (20:00, `registry/tasks.json`) a tile «Обзор дня» on
  top of «Чат» until today has one; also «Обзор дня» in the menu of «Сегодня». The window: what I did today, the time
  in work against the estimate, what is left of «Сегодня» — Завтра · Дата… · Когда-нибудь · Оставить, each a usual task
  change with «Вернуть» — then a rating 1–5 and a note. Saved as a `day_review` event (the newest of a day wins); never a
  message, outside the feed, the queue and the triage. Delivery to the phone without the app open waits for GTD stage 5.
- **The morning planning** (GTD stage 6, owner 2026-12-07, spec §6.6): from `review.morning_at` (08:00) until the
  evening a tile «План на день» on top of «Чат» until today has one; also «План на день» in the menu of «Сегодня».
  The window: «Входящие» one at a time — Сегодня · Завтра · Следующие · Когда-нибудь · Жду · Проект… · В корзину ·
  Пропустить; then «Сегодня» — the estimates against the free time in the calendar (`review.work_day`, 09:00–18:00,
  minus the timed Google events, from now on), each task Завтра · Когда-нибудь · Оставить. Saved as a `day_review`
  with `part: morning` (what was sorted, how many for today, estimate and free minutes).
- **The weekly review**: on `review.week_day` (Friday) after `review.week_at` (16:00) and to the end of the week, until
  this week (from Monday) has one — a tile «Обзор недели»; also in the list menu. Four parts: goal projects without a
  next step (open, pause, done); «Жду» longer than `review.waiting_days` (7) — back to «Следующие», done, keep;
  «Когда-нибудь» to leaf through — Следующие · Сегодня · В корзину · Оставить; active goals without an active project
  or an open task (open, reached, archive). A note, then a `day_review` with `part: week` and `day` = the week's
  Monday. Every move is a usual task, project or goal change. Times are in `registry/tasks.json`, not yet in ⋮.
- **Google Calendar both ways** (stage 2 of the calendar design; owner: «плюс править любые события Google»): my
  tasks ⇄ the «Stream» calendar (made in the first account if missing) — «Когда» with a time is a timed event (as long
  as the estimate, else an hour), a due with a time — timed too, at the due (owner 2026-12-31; moved in Google, it moves the due),
  a day or only a due's day — all day; a closed task keeps its event with «✓», a cancelled or
  undated one loses it. Google's edits come back (time and length, title, «✓» = done) as system changes; a deletion
  clears the time and writes a line in the feed; a new event in «Stream» is a new task. Both changed — the later wins;
  the last agreed state is kept in the data volume. **Google Tasks** (owner 2026-12-31, design
  `docs/plans/2026-12-31-google-tasks-design.md`): each read list of the account is a project («Мои задачи» — the tasks
  without one); my tasks without a time are Google tasks both ways (title, notes ↔ description, date ↔ day or due, done; a new
  Google task — a new task, «Входящие» from the default list; deleted there — the trash), with a time — events of «Stream»,
  which then holds no all-day events. Google keeps no time of a task: a time written in its title («14:00 Позвонить»,
  «Позвонить в 14:00», «10:00–11:30 Встреча») is taken off the title and becomes the task's time (its day, else today), and the
  task moves from Google Tasks to «Stream» (owner 2026-12-31); given tasks do not go. **Any event** of a calendar I may write to opens from «План» in a
  window (title, day, time or all day, delete, open in Google; one occurrence of a series); «+ Событие» on a day. Each
  edit leaves a line in the feed. Events of «Stream» are not shown twice in the plan (they are the tasks).

**Repeats, reminders and the base after Doit.im (owner, 2026-12-14; design `docs/plans/2026-12-14-task-views-design.md`, stage 1).** All of it works
the same in Stream and in the tasks app (§2.16), each journal by its own person's clock.
- **A repeat** is every N days, weeks, months or years, chosen weekdays («По будням»), a date, the last day or «the second Tuesday» of a month,
  with an optional end. Closing makes the next task on the first day of the schedule after today, so a row nobody closed does not pile up. It
  keeps the start and its hour, the due at the same distance, priority, context, tags, goal, estimate, reminders, roles (and so the chats of the
  participants), counterparty and **the notes linked on purpose** (`keep`); comments, messages and works stay with the closed one, the new one
  leads to it («Прошлый раз»). A moved date asks «Только этот раз» or «Сдвинуть все следующие» (`repeat.from` keeps the row's day); weekdays and a
  daily repeat do not ask.
- **Reminders** — up to five on a task, before the start or the due or at a moment; a day without a time counts from 09:00. They ring through
  Web Push, in the quiet hours too, because the person chose the time. Each person has their own, also on a task given to them.
- **An undated task of a project that is paused, not begun, put off or closed** is no next action: it is in the project, and «Следующие» has a
  line «Ещё N в неактивных проектах». Dated ones keep their day.
- A move to another list takes ⚡ off. A due that holds the task in its list says so and offers to move it.
- **No move loses a link:** it changes its one field; «Сделать проектом» gives the roles and the counterparty to every new task, the notes,
  comments and messages to the first open one, and the project leads to the task it grew from.

**Each list its own view; a task beside its list (owner, 2026-12-14; same design, stage 2).** Every box, project, goal and context keeps its
view, grouping and order in the person's journal (`view_change`), so the phone and the computer show it alike. «Следующие» opens as a matrix
of the four priority levels («Срочно и важно» — high, «Важно, не срочно» — middle, «Срочно, не важно» — low, «Без приоритета»), or as a list.
«Когда-нибудь» opens by years (an optional `someday_year`: «Этот год», the next two, «Позже», «Без года»), by goals, or as a list; the year
only lifts a task, leaving the box clears it, the weekly review starts with this year's. A drop on a square, a year or a goal sets that field;
a goal given by the project is not dropped off. «Сегодня», «Завтра», «Запланировано» switch to the calendar the same way; «Запланировано» opens as the calendar (owner, 2026-12-15). Where three columns
fit, a task picked in a list, on «Сейчас» or in an open chat opens whole on the right and the centre stays; ↑ ↓ walk the list, Esc closes; its
people open their own chat in the centre, «Вся переписка» the old card. The queue and a phone keep the whole card.

**A project as a board (owner, 2026-12-14; same design, stage 3).** A project is a list or a board, by the person's choice. The board's columns
are the project's sections (the same as the list by sections; added, renamed, moved and removed on the board, a removed one's tasks fall to
«Без раздела») or the statuses «Сделать · В работе · Жду · На проверке»; «Готово» is last, with what was closed in 30 days. A section column
changes only the section, a status column only the status; «В работе» is ⚡; a card dropped in «Готово» is closed. A phone shows one column
and the edge of the next, «⋯» moves a card without a drag. The rules of a given task hold.

**The board's second version (owner, 2026-12-15: «дизайн и удобство канбана хромает», take the best of Trello, Planfix and others;
[design](docs/plans/2026-12-15-board-design.md)).** Stage 1: a card of its own (a priority stripe, the task's tags, the due as a word, its
state, items, my comments, with whom, the one who does it as a round mark; untouched 14 days — paler), a column head with a count and one
«⋯» (a task on top, rename, a colour from the notebook's palette, fold, left / right, «Перенести все в…», remove), a section's head dragged
to another place, folded columns as strips (kept in the browser, «Готово» folded until unfolded), «+ Задача» adding in a row, column tabs
on a phone. Stage 2: «Вид» over the board — columns by the project's sections, statuses, who does it, priority or due (overdue · today ·
tomorrow · this week · later · none), lanes across them by who does it, counterparty or priority, the card's fields, «Готово» for 7 or 30
days; kept in the journal as the list's view. A drop writes the column's and the lane's field; «+ Задача» in a cell takes both. Who does a
task given in the app is changed in its card; «Просрочено» takes no card. Stage 3: a column limit («⋯» → «Лимит…»; the head shows
«5/3» and turns red above it), the fading days in «Вид» (never, 7, 14, 30), both in the list's view; a filter over the board (mine, who does
it, a due, a tag, a word; hidden cards, the heads keep real counts; for the session); keys on a computer — ↑ ↓ ← → over cards, Enter, N for a
new task in the card's column, Ctrl + ← → to the next column.

**Carrying tasks (owner, 2026-12-15).** Any open task row or card is carried by a finger after a hold (400 ms still, then a move;
let go without moving — the action sheet) or by a mouse by any place that is not its own button; a right click is the sheet. Carried
to the left 15 % of a phone, it opens the tasks panel and drops on a box, a project or a goal there, with «Вернуть». A phone pages
the board by a swipe, a column at a time, except a swipe from the left 15 % — the left panel; a mouse drags the board by an empty
place or with the right button. On a card ⚡ stands in the top right corner, › («в колонку») in the bottom right one.

**Ready for sync, not syncing yet:** later any project, goal, context or own filter may be mirrored both ways to
another service (a CRM, a personal task manager, a Google Sheet) through a connector (§2.3, rule 6). So all four get
stable ids in the journal and one condition language; the journal's order is the change cursor.

### 2.13 Notes (2026-12-03)

**Notebook board (owner, 2026-12-13).** The centre shows a responsive board of independent notes, two columns
on phones with sufficient width and more as space permits. No day separators, chat timestamps or delivery marks.
Tap a card to edit it, including on a phone. Keep media, links, tags, reminder actions and the existing input.
A quick-create control opens a new note. Pinning and background colours belong to the note across devices
(`note_style` corrections, no edits to the source message). Pinned cards precede the rest except in reminder
views, which keep their time order. Notes inside a conversation or task remain comments.

**Notes and comments apart (owner, 2026-12-24).** «Заметки» shows by default only what was written as a note — in «Заметки»
or with nowhere else to go. What was written in a task or in a chat is a comment: a filter «Комментарии» on the left
shows them, and a task, person or firm chosen on the left shows its comments with its notes. A new record says where it
was written (`written_in`: note, task, chat); an older one is a comment when it continues a chat, answers a message or
belongs to a task.

**Notebook navigation (owner, 2026-12-03).** «Заметки» replaces the standalone «Контакты» navigation button.
Its left panel contains note filters: «Все», «Без связей», «С напоминанием», due reminders when present,
then collapsible facets for tags, linked contacts, organizations and tasks. A text search narrows notes.
Facets refer to explicit note links, not guessed mentions. Picking a filter opens its notes in the centre;
the latest notes come first except reminders, which follow reminder time. The note filter is independent
of chat/task filters. Choosing «Все» resets the notebook filter. Counts use the journal currently loaded;
older pages remain available from the list. This extends the existing note model, without a new event kind.

**A note is an entity of its own** (owner, 2026-12-03: «заметки — это не отдельный чат со мной в чатах; скорее как
задачи, только без признака выполнения»). It is my record with no addressee and nothing to be done. Notes are not a
conversation: «Я · мои записи» is gone from the queue, from «Контакты» and from the badges.

**Which message is a note** — derived, no new event kind and nothing migrated: a journal message of mine that went
nowhere (written in the app or shared; text, voice, photo, file, link; a call description from the phone). So everything
written to myself before is a note already.

**Where it is born.** In an open chat with the reply switched off (or with nobody to answer) — a note linked to that
chat. In a task card with nobody chosen — a note of that task. On any general screen (the queue, a task list, «Сейчас»,
the Лента, «Заметки») — the input makes a **free note**. The input says so («Заметка», «Заметка в чат», «Сообщение в
задачу»).

**Links** — as everything else, any number, changed at any time:

| With | How |
|---|---|
| a chat | the note continues or is linked to a message of it (`continuation`, `link` / `unlink`) |
| tasks | the task holds the note among its messages (`task_change` add / remove) |
| people and counterparties | a correction `refs` on the note: the full sets `people` and `counterparties`, the latest wins |
| tags | the message's own tags (`edit`) |

**In a chat and in a task** a note is the **comment**: shown in the feed in order of time, in pale yellow (the AI's and
the system's records are not yellow). The head of a chat and of a task card carries «Заметки N» when there is any: «Всё» ·
«Только заметки» · «Без заметок». A note never counts as my reply and nothing waits for it.

**A reminder** (`remind` `{until}`, cleared by `unremind`) — a time when a note comes back. Notes whose time has come
stand in «Чат» as **one tile of their own, «Напоминания · заметки»**, with their number (in «Все», «Непрочитанные» and
the badge). It opens those notes; «Готово» clears a reminder, «Отложить» sets a new time; the tile leaves with the last
one. No push yet.

**The list «Заметки»**: its own navigation section, with the top-bar shortcut retained. Newest on top; filters
«Все» · «Без связей» · «С напоминанием» and the tag filter; every note shows what it is linked to (a tap opens it) and its
reminder. Archived and deleted notes leave the list. The AI triage still reads my notes as before: what it proposes on a
note is shown under it and in «Задачи» (Неподтверждённые, «Ждут решения ИИ»).

**The note window** («+» → «Заметка», the input's «+» → «Заметка», «Заметка» in a note's actions): the text, the tags,
the links (chats, people, counterparties, open tasks; × removes), the reminder (the «Отложить» times or a date).
«Сохранить» writes the events; «Отмена» writes nothing. Opened from an open chat or task it starts linked to it.

**What is typed goes along** (owner, 2026-12-03): with text in the input, «+» → «Заметка» opens the window with it;
«+» → «Задача» opens the quick add with the first line as the title (the whole text — the description, when it has more
lines); «+ задача…» in a chat head starts with it; «+» → «Чат» keeps it in the input while the interlocutor is chosen.
The input is cleared only when the note or the task is saved.

### 2.14 Work log of a task (2026-12-14)

Owner: «по каждой задаче должен быть лог работ — что установил, сколько проехал, сколько времени потратил, на какую сумму
договорился», «к каждой записи свой тип и набор параметров». A task keeps **work lines**: when, a type, a description, a
quantity with its unit, what it cost me, what the client pays, the currency, «в акт» and the type's own parameters. The
money is for the whole line; every field is optional. This is the working form of the field blocks of §2.6.

- **Events.** Lines live in `task_change`: `works_set` writes whole lines by id (a correction is the same id again),
  `works_remove` takes lines out. No separate record without a task.
- **Types are data.** `registry/works.json` gives the first ones with fixed ids (work, trip, equipment, parts, consumables,
  other expense, agreement, payment); `work_type_change` renames, archives and adds the owner's own with any parameters
  (text, number, minutes, money, date, yes / no). A type's `role` says what its line means: `line` — work, goods, costs;
  `deal` — the agreed price; `payment` — money received.
- **Totals are computed:** time in fact and billable (a line's own value, else rounded up to `billable_step_min`),
  kilometres, and per currency the costs, what is to be paid (the latest agreement, else the lines «в акт»), received and
  left. Currencies are never added together.
- **«Ход работы» — records, report and events in one (owner, 2026-12-19 as «Процесс», 2026-12-24 on the task's page).** One timeline, the
  oldest first, with «Всё · Записи · Отчёт» and the totals over it. What is written is a **record** (a note linked to the task, a shared
  comment in a task given to people — §2.16), offline too. When the words hold something measurable (the pattern `measure_hint` of
  `registry/works.json`) and the AI is on, the AI (`works-ai-v1`) lays them out into report lines that point at the record (`note`, the words in
  `said`); they show under it, «Вернуть» takes them away, the record stays. A record without lines has «✨ Разложить». A line added by hand
  stands at its time. A record is plain words under «кто, когда», its lines a soft block (kind · how much · sum) that does not repeat them. Between them
  stand the task's events (what the «Лог» tab showed), a run of more than two folded. «Отчёт» is the lines'
  table for checking and the act. Data stay apart: records are events, lines are `works_set`; only the view and the input are one.
- **Words into report lines on the device (owner, 2026-12-24).** «Полтора часа, 36 км, купил кабель 45 zł» is read without the AI
  (`web/wordrows.js`): time, kilometres, and money when the words say whose it is (потратил / купил — my cost, получил / оплатил — a payment,
  договорились — the price). What will be written shows as chips over the input. When everything measurable is understood, the lines are
  written at once — offline and in the tasks app too; anything unclear (two times, a bare number, a sum nobody owns) goes to the AI where it is on.
- **The closing report is the last record.** The window shows the totals so far and one field for words; they become a record with its lines, and
  the report takes time, price and costs from the lines — nothing is typed twice. The template's other fields are asked as before.
- **«Отчёты» (owner, 2026-12-24, after Planfix's analytics)** — a window over the lines of all tasks: a period (week, month, last month, year, all, own
  days) by client, project, person or type; a row opens its tasks, a task its page; «В таблицу» saves the lines as CSV. A subtask counts for its task's
  client and project. An agreed price stands for the task's lines, on the day of the latest agreement, as on the task's page. Currencies stay apart.

Next, by the owner's decision of the same day: no «spaces» above projects — a **project** gets its handler (where its tasks go
and by what rules: a table now, a CRM later), and partners get a light app of their own outside Stream with planners
filtered per person (`docs/plans/2026-12-14-work-log-design.md`).

### 2.15 A project's handler: the order bot (2026-12-14)

Owner: «можно задать отдельный скрипт или обработчик выгрузки или синхронизации … задачи в проекте синхронизировались по
заданным правилам»; «чтобы существующий механизм по бел заявкам продолжил работать». A project may have a **handler**
(`project_change.handler`): a connector of `registry/orders.json` and what goes both ways. The first one is the Belarus order
bot (`it890-orders`): Telegram group, accepting, the timer and the Google sheet stay its own; Stream is one more entrance.

- **Out.** «Отдать в работу» on a task of such a project shows the text, the topic (срочно · не срочно · выезд) and only then
  publishes it in the group as an ordinary order. The task's id is the order's key: a retry returns the same order.
- **Back.** Every `poll_s` the bot tells its orders; what changed becomes a `task_change` of the system: who took it, done with
  its report, cancelled, back in work. Finished time comes as lines of the work log (§2.14) with «Кто». `task.remote` keeps the
  order as it was seen last, so only a change in the bot is written and the owner's own edits stay.
- **Orders filed in the bot** become tasks of the project (`take`); those closed before the link are history. One order is one
  task, one number `Б-N`. Someone else's order is in the project, not in my boxes, until I accept it.
- **Works** written in Stream go to the same row of the bot's sheet, into columns of their own («Работы», «Сумма работ»;
  «Затраты работ» only when the project says so). The manual columns are never touched.
- **States are a table, not code (2026-12-24).** What each state there means here stands in the connector's registry (`states`, read by
  `src/exchange/states.ts`): the common status, the stage by the key of a kind (§2.17), what the report says. A state nobody named closes nothing. In a
  project of visits «Б-12 accepted» moves the task to «Назначено»; a stage only goes forward, what the owner set here is not taken back. The next system —
  a CRM, Planfix — is a new table and a connector, the tasks and their stages stay as they are.
- **The works of the task's parts** (§2.8) go to the same row of the sheet; a part that is an order itself has its own.
- **Command bridge (2026-12-27).** Stream and the existing tasks app can submit authorized order commands through the shared
  task-action API (§2.18). Claims, intervals and billing still execute once in the bot; the confirmed result appends to the same
  Stream task. Raw edits of managed execution fields are refused. The bot without the key works as before.

### 2.16 The tasks app: other people's own spaces (2026-12-14)

Owner: «чтобы пользователь мог им пользоваться как менеджером задач для своих задач … база кода была одна и та же». Design with the
screens and the five stages: `docs/plans/2026-12-14-tasks-app-design.md`.

- **A space per person.** An invited person has a journal of their own (`data/people/<id>/`), the same model and the same `me`.
  The owner's journal stays where it was. One process serves both.
- **One client.** `web/` is shared; the server says which features are on (`web/features.js`). The tasks app has «Задачи» and
  «Заметки» and opens on «Сегодня»; no chats, channels, the owner's contacts, Google or AI.
- **An entrance of its own.** The people's server listens on another port with a router of its own: the owner's routes are not there.
  Sign-in is a one-time link from the owner, then a token per device; a short code adds a device (an installed iPhone app does not
  see the browser's sign-in). No passwords, no open registration.
- **A shared task is stored once**, with the one who keeps it (stage 2, 2026-12-14). Others get its state (`/api/shared`) built from a list
  of allowed fields (`web/sharefields.js`), never the events; what they change is written to the keeper's journal in their name, their
  own plans — day, context, priority, project — to their own journal. The log and the comments begin with the giving.
- **Giving.** «Поручить» shows what the person will see and what not; the client's name, number and address go only when ticked. The
  person accepts (planning it is accepting too) or declines with a reason, and it is back in my «Входящие». Their «Готово» is «на
  проверке» while I control it. The title, the description and the term are the giver's. It works both ways: a person gives to the owner.
- **Several people** (stage 3, 2026-12-15). «Поручить» takes several people and then the way: «Кто первый» — all see it, the first who
  accepts takes it (a second acceptance gets «уже взял …»), the others lose it with «взял Пётр»; «Вместе» — one task, items and works
  shared, each answers for themselves, one refusing leaves it with the others; «Каждому своя» — a copy for each. «Забрать» takes it back
  from one; the last one taken back returns it to me.
- **Comments** of a shared task are seen by its people unless «Только мне» is chosen; everything written before stays private.
- **Notifications** (Web Push) come to a closed app: given, answered, shown for checking, returned, a comment, a new term. In the quiet
  hours they wait for the morning. They name the person and the task, never the client.
- **New messages** (owner, 2026-12-19): the owner's own private chats ring through the same Web Push — the person and channel, the
  start of the text, one notice per chat; again after 1, 3, 7, 15 and 30 minutes while the chat stays unread (read, archived, put off or
  answered here or on any device stops it). Groups, letters and history a channel reads back do not ring; a repeat in the quiet hours is
  skipped. The app's icon carries the count of chats with unread messages. Stream becomes the one place that rings.
- **An app of shared projects** (owner, 2026-12-25: «не менеджером задач а конкретно приложением под проект»; design
  `docs/plans/2026-12-25-project-app-design.md`). Without the feature `own` a person has no personal layer: the sections are «Проект · Мои ·
  Уведомления», the project and its view (list, board, calendar) are in the top bar; tasks given without a project stand in «Поручено мне».
  Stage 1 done. **Members** (stage 2, done): ✎ → «Участники» opens a project to people of the app — «Все задачи» or «Только свои», «Видит деньги»,
  «Видит клиентов» (an executor sees their task's client anyway), «И вложенные». The tasks stay in my journal; a member sees, changes and adds them by
  their rights, in their name; a member set as executor has the task at once. **Their messages in my «Чат»** (stage 3, done): a person's comments in my
  tasks are one conversation with them, channel «Задачи» (`user:<id>`), with a line of the task under each message; it rings like a private chat. My comment
  in a task stands in the conversations of everyone who reads it (its roles, the members it is open to, those who wrote in it) — a view, not a copy. An answer
  from the conversation is a comment in the task chosen over the input (by default the one of their latest message).
- **A task manager again** (owner, 2026-12-25; design `docs/plans/2026-12-25-tasks-app-manager-design.md`, stage 1 done). Features of a person, each given
  by the owner (the person's card in Stream) and switched off by the person («Настройки» → «Возможности»): `focus` — «Сегодня» and «Фокус» over every task
  they have a role in (own, given, of a project; a project's task they only see stays on its board), with «Всё · Делаю я · Поручил я · Участвую»;
  `calendar`; `own_tasks` — their own tasks outside projects, the only personal thing besides notes «Только мне». Of a given or project task the day,
  «когда-нибудь» and priority are the task's, seen by the owner; reminders stay personal. No notes section: notes are records in tasks and chats.
  **Answering the client** (stage 2, done): the executor of a task sees the correspondence of its client (the chats tied to it by a role or a message) from
  the close of the client's previous task to the close of this one, and answers through the owner's channel if the owner opened it («Люди в приложении» →
  «Отвечают клиентам через»; none by default — a Telegram reply goes by one connector for the bot and the own account). The answer is the owner's reply
  (`outbound.by`), «Ответ: Анна» on it in Stream; the client sees the owner's account or bot, with the person's name under it if the owner chose so.
- **Privacy.** The owner does not see personal tasks in Stream; the app says plainly that the data lie on the owner's server. A person
  downloads or deletes their data by themselves, even after the access is closed.

### 2.17 Kinds of tasks and their stages (2026-12-24)

Owner: «вообще думаю у задач должен быть свой бизнес-процесс. разделять это или по виду задачи или по проекту». **The process belongs to the kind of
a task; a project says which kind its tasks are by default.** One project holds visits and purchases, and a visit happens in many projects, so a process
tied to the project alone would be copied from one to another.

- **A kind is data:** a title and stages. The first ones are in `registry/kinds.json` («Дело» without stages, «Выезд»; «Закупка» and «Предложение» as
  examples to take); `task_kind_change` renames, changes and makes them, ⋯ → «Вид…» → «Настроить виды и этапы». A new kind — when the
  matter was met three times (rule 5).
- **A stage** stands on one of the common statuses (`base`: к работе, в работе, жду, на проверке), so the boxes, boards, repeats, reports and outside systems work
  with any kind and know nothing of its stages. It may have the words of the button that leaves it, what it makes no sense without (a day with an hour;
  report lines), subtasks it brings and a reminder before the start.
- **On the page** the stages stand under the title with one big button to the next one. A stage asks only for what it lacks, and that can be skipped. Any
  stage can be chosen, forward or back; the last button closes the task. ☐ closes at any stage. A stage that is work in progress takes ⚡.
- **Which kind:** the task's own (`kind_id`), else its project's (`task_kind`), read at once for the tasks already there; a subtask and a task given to me have none
  unless said. `stage` is kept in the task; one its kind no longer has reads as the first. The next time of a repeating task begins at the first stage.
- **Lists** say the stage in place of the status; a board has «Вид» → «Этапы».
- Nothing is sent to a client by a stage. A person a task is given to sees its status, not my stages.

### 2.18 Executor mode of the existing tasks app (owner, 2026-12-27)

The owner authorized replacing the project tasks application's UI from scratch. Stream keeps its current UI.
The replacement provides a dedicated workspace with five left navigation sections, a project selector in the header,
searchable order cards, a readable detail panel, a single report input and persistent active-work controls.
Capture accepts pasted/shared text and contacts as reviewed drafts. Scheduling and waiting pause bot timing before
writing Stream execution metadata. Resume clears this metadata. No records are deleted by the UI replacement.
The workspace reuses the authenticated shared command API and existing task journals.

The owner requested the working mechanics of the 890 order bot in the existing tasks app of §2.16, integrated with Stream and the
890 project. The app keeps receiving tasks from Stream; this is a mode of that app, not another application or another task store.
It uses the same client and shared tasks. The requested navigation replaces the
general task manager in this mode: **«Входящие · Сегодня · Запланировано · Ожидание · Выполнено»**. The project tasks application uses this workspace; the Stream owner interface keeps its existing navigation.
The implementation design and source audit are in `docs/plans/2026-12-27-executor-app-design.md`. Stage 1 is the common
server command API and 890 bridge (`docs/architecture/task-actions.md`). The existing order page now shows authorized
commands. The new project workspace opens an incoming queue grouped by work mode. A member limited to their own tasks needs
explicit queue access to see its minimal cards. The executor mode is advertised independently of queue permission and opens from the tasks app home for members of handler projects. The five executor sections live in the left navigation. The project is selected through its header. The executor project shows five sections and a globally visible active-order strip. Remote elapsed time comes from confirmed bot intervals. Web notifications show the latest confirmed state and open the order controls. Browser support controls their persistence and actions.

- **Incoming:** free orders offered to this project's executors, in «Удалёнка» and «Выезд». «Принять» assigns an order to the person
  and puts it in Today. «Могу через» is an availability response, not an assignment or a scheduled order; «Не могу» is this person's
  response, not cancellation of the order for everyone. Claiming must be serialized across the app and Telegram.
- **Today:** the person's accepted orders, grouped by the same work modes, with start/stop, work reports, a new subtask or an already
  completed subtask, pause, scheduling, waiting, returning to the pool and cancellation. Pausing time keeps the order assigned.
- **Scheduled:** an assigned order deferred to a day or an exact time. Its start comes back to Today when due, without starting time
  accounting. This includes a time later today, unlike the general task manager's day-based boxes.
- **Waiting:** assigned orders awaiting the client, with the reason and the relevant conversation. A client reply must be visible to the
  executor and must never start a work timer. The exact return rule is proposed in the design, not an existing automatic behavior.
- **Completed:** completed orders and their reports; warranty return preserves previous work. Cancellation is a distinct outcome,
  accessible within this section without introducing a sixth main section.
- **Capture everywhere:** a floating «+» opens an order form for the selected project, including from an open task. Sharing a message or
  contact from another app opens the same form as a draft. The source survives normalization; the person reviews the contact,
  counterparty, ways to reach them, task description and work mode before publishing. No order is published just by sharing.
- **Integration:** one task, one order number and one work log across the app, Stream and the existing 890 bot/table. The common
  command bridge executes bot operations. Stream stores scheduling and waiting metadata after confirmed pauses, and clears it on a bot resume. Odoo remains a separate connector under §2.3.

**Acceptance starts work** (owner's clarification in this session): keep the bot's accounting rules. Remote acceptance opens the
timer immediately; on-site billing remains manual. The active task stays visible above every app section, with pause, completion,
subtask and cancellation actions, or a compact strip leading to that task. It must also be visible in the phone's notifications.
The proposed global strip, multiple active tasks, notification actions and the PWA/Android boundary are specified in
`docs/plans/2026-12-27-active-work-design.md`. Native phone integration is proposed, not shipped or approved as a platform choice.

**One task operation model** (design clarification): the kind defines stages and supported actions; the project selects its presentation
and execution handler. A server-authorized action is presented in both Stream and the tasks app, with roles deciding who may use it.
The existing project membership is not itself an offer of a free order. Queue visibility and claiming need explicit rules.
An external execution handler is reached through Stream, never directly from a person's device. During migration the existing 890
executor remains authoritative for claims and time; its confirmed result becomes the same Stream task's next event. Later switching
execution to Stream must be explicit, not a second timer started in parallel. Native notification/share support only adds device
capabilities to the existing interface and never becomes a second workflow. Details: the executor design, «Как расширяем существующее приложение».

**Stage 1 authorized:** implement the common server action API and the 890 bridge before any new buttons or navigation
(`docs/plans/2026-12-27-task-actions-stage1.md`). Commands carry an operation id and expected version; the server resolves the keeper
and actor. For 890, a Telegram identity must be explicitly linked by the owner at this stage. Commands use the existing bot's
transactional state transitions; a receipt survives retries/restarts, and confirmed snapshots append changes to the same Stream task.
No new scheduling/waiting states or automatic changes to billing are introduced by this foundation.

## 3. Pipeline

A message is saved first and processed after: if AI is down or wrong, nothing is lost.

1. **Intake.** The event is written, the owner sees «принято». No AI, instant.
2. **Normalization.** Voice → text, photo → text; amounts, dates, names found.
3. **Task.** A reply stays with its source's task. Otherwise triage finds a matching open task (time is a hint)
   or creates one; two matters give two tasks (§2.8).
4. **Intent and fields.** One `interpret()` call returns an Interpretation by schema.
5. **Decision.** By confidence and risk class: do, propose or ask.
6. **Execution.** A connector runs the action; the result with a link returns to the journal as an event.
7. **Correction.** An owner edit is a new event and a new interpretation version; edits accumulate as examples.

### 3.1 Confidence and risk class

| Class | Examples | High (≥0.85) | Medium (0.6–0.85) | Low (<0.6) |
|---|---|---|---|---|
| **A.** Internal, reversible | tag, task link, expense record, task | do | do, marked «проверь» | ask |
| **B.** Draft going out | reply to a client, offer draft | prepare, wait for «да» | prepare, wait for «да» | ask |
| **C.** Irreversible, outside | send to a client, review reply, invoice | only after confirmation | only after confirmation | not prepared |

The model's own number is poorly calibrated. Real confidence per intent is the share of interpretations accepted
without edits. Class C becomes automatic only for template messages and only after 20 confirmations in a row
without edits.

### 3.2 Clarifying questions

One question at a time, with buttons, inside the conversation. No answer within a day — the question moves to the
evening summary and the event stays a note. Processing never blocks on it.

### 3.3 Starting intents

MVP: task, expense, request, note, «не определено». Later: income, idea, reminder, document request, assistant
command. «Не определено» is a legitimate intent; its share is the main signal of what is missing.

## 4. Contracts

Versioned JSON Schemas in `contracts/`; modules talk only through them. A breaking change needs a new schema
version and a `decisions.md` entry.

| Contract | Written by | Read by | Required fields |
|---|---|---|---|
| Event | sources | pipeline, client | id, source, author, ts, kind, payload, reply_to |
| Normalized | pipeline | pipeline, client | event_id, text, entities, processor, version |
| Interpretation | pipeline via AI, owner | client, dispatcher | event_id, topic_id, intent, fields, tags, confidence, version |
| Task | dispatcher, owner | client, connectors | id, topic_id, title, status, due, priority, remind_at, source_event_id, external_refs |
| Action | dispatcher, automations | connectors | id, connector, operation, params, risk_class, status, idempotency_key, external_ref |
| Intent | owner via the registry | pipeline | name, schema, instruction, examples, thresholds, default_action |

Today tasks live as `task_change` events in Event v1 (`payload.data.task`: roles, status, dates, `proposed`,
`report`, `alternatives`). Delivered / read receipts of the owner's messages are `receipt` events in Event v1 (§8.4).
`topic_id` in Interpretation and Task v1 is legacy from the "topics" model; both schemas
are to be brought to §2.5 / §2.8 with step 3 (new versions).

## 5. Interface: our own app

**Contextual composer and expanded editor (owner, 2026-12-04).** The input grows with visual lines; at three lines
an expand icon appears at its upper right, while the combined create/send control stays at the lower right.
Empty draft: plus opens creation actions. Text/files: send performs the contextual action. The floating plus is removed.
Holding send opens «Обработать с ИИ» first, existing creation actions, recipient choice when relevant and scheduled
sending when a messenger recipient is selected. Holding must never also send on release. Voice has a separate control.
Explicit edit/reply/recipient choices take precedence; a chat without a recipient writes a linked note/comment.
A task list creates a task inheriting its current box, project, contact/context and satisfiable filter conditions;
ambiguous or incompatible conditions require the task sheet instead of silently creating outside that filter.
Notes create a note, carrying the notebook's selected tags/explicit links. No action clears a draft before durable enqueue.

Expansion moves the same draft into a modal editor: back at upper left, undo/redo icon controls at upper right,
and AI, emoji, text formatting, list, table, attachment and send controls below. Closing preserves the draft.
Rich content is a validated structured document alongside plain fallback text, rendered through safe DOM nodes;
no arbitrary stored HTML. Lists/tables remain editable and survive saving in Stream. External channels receive a
readable text fallback where rich formatting is unsupported; existing attachment restrictions remain enforced.
AI opens a panel with correction, style and translation, a preview and explicit apply; no automatic sending.
Use the configured AI provider/budget, retain the original in undo history, and reject stale AI results after draft changes.
Scheduled sends are approved durable actions with a server-enforced not-before time, including after restarts;
the UI shows the time and allows cancellation until claimed. Scheduling does not depend on keeping the PWA open.

**Navigation buttons and chat directory (owner, 2026-12-03; presses 2026-12-06).** The panel modes are «Чат · Задачи · Заметки».
A press on another section than the one in front opens that section's default in the centre at once («Все» chats,
«Сегодня» tasks, all notes) and closes an overlay panel. A press on the
section in front keeps its current view (a filtered «Непрочитанные» stays): when the left column is not docked the
first press slides its panel out and the next one takes it away; a docked column only shows that section's content.
This applies to narrow windows with a mouse too.
**«Календарь» and icons only (owner, 2026-12-19).** The sections are «Чат · Задачи · Календарь · Заметки», drawn as icons
without words: the name is a tooltip and the accessible name. «Календарь» opens «Сегодня» as the calendar, pressed
again — today; «Задачи» opens «Сегодня» as the list. The bottom bar of a phone is always there — in a chat, a task
card and a selection too; only the on-screen keyboard covers it while typing (and the full-screen task editor). In a
chat «Чат» goes back to the chats. Labels go wherever an icon says enough: the task's action bar, a swipe's reveal, the
calendar's head; the words stay in menus, where the icons are learnt.
**Tabs of «Задачи» (owner, 2026-12-31).** The sections are «⋮ · Чат · Задачи · Заметки» (⋮ first). «Календарь» left them: in
«Задачи» a row of icon tabs stands fixed over the sections — at the foot of the left panel on a computer, over the bottom bar on a
phone — «Задачи · Проекты · Цели · Календарь». A tab sets what the left panel holds: the lists (boxes, contexts, own filters), the
project tree, the goals, the lists beside the calendar; and what the centre shows: «Сегодня» as a list, the project or goal open
last (none yet, or pressed again — its tree in the panel), the calendar (again — today). The tab in front follows the centre. The
calendar is also an icon held at the right edge of the boxes' row over a list on a phone. The long press on «Задачи» still lifts the
column of boxes. Contexts and own filters may later move into the search field (as in Odoo). The tasks app keeps its own sections.
System back closes an overlay panel once; changing its section
must not stack extra drawer history entries. Opening a row/filter closes the overlay and opens its content.

**The right panel follows the centre (owner, 2026-12-06; `docs/plans/2026-12-06-context-panel-plan.md`).** There is no
«План» section any more; the bottom navigation is «⋮ · Чат · Задачи · Заметки» (since 2026-12-31; the calendar is a tab of «Задачи»). The right panel shows what belongs to the
centre: a task list (no task open) — the day plan; an open task — its card (dates and project, the action bar, the
description, subtasks, project, people, counterparty, recheck, report, foot) while on a wide screen the centre keeps
only the title with its mark and the conversation; an open chat — its context: the contact and their organizations,
the contact's other channels, the chat's tasks with a field for a new one, and its acts (archive, remind-and-archive
with the dials of a tile's long press, end of the queue); a chosen note on a wide screen — its editing (text, tags,
links, reminder, delete · cancel · save) in place of the note window; otherwise a hint. A contact, counterparty or
message card opens over that context: back, the system back or a press anywhere outside the panel returns to it, and
so does a change of the centre. On a phone the centre stays as it was and the panel slides out by a swipe from the
right (the top bar's panel button went on 2026-12-30). **In «Чат» (owner, 2026-12-30):** an open chat with a selected task (§2.5) shows that task, one
without a task — the contact as before (its editing through «Изменить» stays: the owner postponed fields open at once);
the chat list with no chat open — the latest contacts, the archived ones too, newest first, more as the list scrolls, a tap
opens their chat. The screen's swipe edges are 12 % wide on each side (they were 25 %); a swipe from the right edge opens
the panel in the chats too (2026-12-24 switched it off there), a chat row is still swiped from the middle.

**A chat is its contact (owner, 2026-12-15).** A personal chat already gathers every channel of one person into one
feed, so the panel beside a chat with a known person is that person's card itself (Данные · Задачи · Аккаунты), with
the chat's acts as icons over the tabs and «Новая задача из чата» on top of «Задачи» (the person's and their
counterparties' tasks). An unknown number is a contact without a name: its card shows the number, its channel icons, the
chat's tasks and «Добавить в контакты» — naming it or joining it to an existing person, which then simply gains one
more way to reach them. It enters the directory (and Google) only then, so a stray number never lands in the owner's
Google account. A group stays a chat. The ways to reach a person are icons without captions, one row per number: call,
SMS, WhatsApp, Viber and Telegram when its account matched the number (otherwise a row of its own), with the small PL/BY
mark of the account; the full name and number are the tooltip and the accessible name. An icon of a channel the
conversation already uses is marked; a tap inside the open chat switches the input's channel, elsewhere it opens the
chat. The card's own data is edited in place in the panel («Изменить» → fields, «Сохранить» · «Отмена»); a contact
gathered from several Google accounts is edited per copy in «Аккаунты», as before.

**Numbers are checked in the background (owner, 2026-12-15).** Off until switched on («Проверка номеров» on the System
screen). Every directory number is asked once, again after 90 days, people with recent chats first: Telegram — a search
by number from the owner's own sessions (BY, then PL; the number is not added to Telegram's contacts, the person sees
nothing), WhatsApp — whether the number has an account. Slowly, so the owner's working accounts are never limited: about
20 numbers a day per Telegram account and 50 for WhatsApp, spread over the day; the first «too many requests» pauses that
channel for a day. A result is evidence, not a binding (like a visible Telegram phone, §8.2.1): a Telegram account found
for a number owned by one person is that person's (its chat joins their feed, its icon stands in the number's row); a
number of two people joins nobody. The Telegram name is shown on the card («В Telegram: …», «Взять имя») and names a
number-only contact in Stream; it never replaces the owner's name and reaches Google only when taken. WhatsApp absent —
the icon is pale. Viber cannot be asked: only its messages tell.

**Chat rows and column widths (owner, 2026-12-15).** A row of the left chat list has the queue tile's right column: the
time, the unread badge with the waiting time under it (minutes, hours, days), or the bell (remind or archive) when all is
read; the queue's tiles show the wait under the badge too. On a wide screen the left and right columns are as wide as the
owner drags their inner edge (Telegram-like), kept in this browser; a double click on the edge brings the usual width.

**Left chat list (owner, 2026-12-13).** The left panel starts on Chat with the home screen and follows
section changes, including Back. After the group filters the default tab is «Чаты», followed by
«Контакты» and «Организации». The list uses the same group, tags and ordering as the centre. «Все» excludes
archived and snoozed conversations. Archive, undo, new incoming and read marks immediately update both lists
and counts, including during search. Unread rows use stronger type and a count. Contacts keep their latest-message order and search.
Organizations expand/collapse to their contacts, ordered by the newest message among those contacts;
contacts inside a group use the same order. Equal times use the displayed name, missing times go last.
Use explicit counterparty roles and active Google organization fields; group Google-only company names for display,
without merging directory records. A contact may appear in several organizations. Keep unassigned contacts under
«Без организации». Expand/collapse and searching do not open a conversation or mark it read.
Picking a contact keeps the existing chat/person-card behavior. The old stored `contacts` panel mode migrates to «Чат».

**Reading rule (documentation reconciliation, 2026-12-03):** dated paragraphs below retain the evolution
of the interface. Later owner decisions override older layouts; do not rebuild an older dashboard,
input-row view switch or task card from a historical paragraph. The current navigation table below,
the 2026-12-02/03 refinements and §2.13 are the entry points; open acceptance checks are in `docs/OWNER-CHECKS.md`.

Input, feed and tasks live in one app: a PWA installed on Android, with a separate Kotlin phone companion
for calls and SMS (§8.1). Telegram is a source of the two accounts' chats; own TDLib sessions and the bot connector
are distinct transports (§8.2/§8.2.1).

**One screen: centre, filters left, details right** (current navigation, 2026-12-03):

| Where | Question | What |
|---|---|---|
| Centre | what am I looking at | «Чат», a task list/card, «Заметки», a contact or the plan; technical «Лента» from ⋮ |
| Left | how to narrow it | «Чат · Задачи · Заметки», conversation groups and directory, task lists and notebook facets |
| Right | what is this | details of what was tapped: a task, a conversation or a message |
| Bottom | what to say | input with chosen links/recipients (§2.9); on a phone, section navigation below it; tag suggestions temporarily off (§2.2) |

**Task card as a conversation 2026-11-22** (owner; it overrides the card described below where they differ): a task
reads like a conversation. On top — the title, the line of dates and the counterparty (when, due, project, repeat)
and the cuts «Описание», «Чеклист», «Подробности» (roles of Я / ИИ / Система, how it was made, the report): one open
at a time, all folded when the conversation is shown (💬). Under them — the conversation with the chosen interlocutor
(the most recent one at first), all of it in a row — the task's own messages marked, nothing folded (2026-11-24); at the bottom over the input — the
interlocutors' tiles: the people with roles and the people of the conversations its messages come from. A tile shows
its roles as icons, no words (owner, 2026-12-19): person — Участник, pen — Постановщик, briefcase — Контрагент, wrench —
Исполнитель, shield — Ответственный, magnifier — Контролёр, eye — Наблюдатель; the icons open the menu of roles, which
stays open while roles are switched and holds «Не отвечать» and «Убрать из задачи» (no × on the tile). Someone just
added through «+» gets that menu at once. A tap on a
tile chooses whose conversation shows and gets the reply; a tap on the chosen one switches it off — then the card
shows the task's comments (notes of mine, the AI's, the system's and the task's changes) and the input writes a
comment there, later other executors too. A comment never joins someone's chat.

**Task card head 2026-11-24** (owner: the conversation must have the room): under the title one quiet line of
what is set — when, due, project, counterparty, repeat; nothing when nothing is (no «Когда?», «Срок?», «без проекта»,
«Без повтора»). A tap opens «Подробности», which starts with the chips that set and change them; «✨ Сверить с
перепиской» is there too, the tab title counts its waiting proposals («Подробности ✨2»).

**Task card «по задаче» 2026-11-24, 💬 and several recipients 2026-11-25** (owner): the task's discussion gathers itself —
messages are linked to records selectively (§2.8), and the card shows them. A 💬 stands left of the participant tiles,
on at opening. **On:** the task's thread — every message of the task from every person and channel in time order, each
with who → whom and its channel, and a folded «контекст» (the neighbouring messages of its conversation that are not in
the task). The tiles toggle: the selected ones move left, and a send goes to each selected person in their own chat as a
separate message (one event per recipient, sharing `outbound.broadcast`), shown once in the task thread with delivery per
recipient; none selected → a task comment. **Off:** a tap on a tile opens the whole chat with that one person, one
selected, and the send goes only there. A tile per person; the channel is an icon in place of 📣, and a long press on the
tile picks the channel when the person has several chats. At opening only the last writer is selected; «Ответить» in
the message menu selects only that person and quotes the message; the input names the recipient(s) («→ Анна · TG BY»,
«Сообщение для 2: Анна, Борис») or says «Комментарий к задаче». Kept (owner, 2026-11-25): the head toggle «По задаче /
Вся переписка с …» switches the same mode as 💬, and the long press on «Отправить» lists «Кому отправить» — choosing
selects only that person with that channel.
**«Лента» and chats, 2026-12-01** (owner: «нужна общая лента комментариев по задаче и чаты с собеседниками»): the 💬 toggle
became the first tile, «Лента» — filled while on: the task's thread with its comments, the input writes a comment or, when
a person is chosen in it (outlined — a recipient, the last writer at opening), to them. A tap on a person's tile opens
that person's whole chat (the tile filled) and the input answers them; «Лента» goes back. In the thread a long press on
a tile adds or takes out a recipient (several — one message each, as before). The strip scrolls sideways; with two people
or more «N ⌄» at its right unfolds the whole list, one person per row with role and channel.
**Whole chats and links by contact, 2026-12-06** (owner: «в задаче остаются все беседы, которые с ней связаны… целый
чат… привязка будет конкретно по чату или контакту в роли»): the shared thread «Лента задачи» is gone together with the
broadcast from the card. A task's conversation is the **whole chat** of each person of the task — everyone in its roles,
the author of its source message and the people of messages linked before; nothing in a chat is hidden or marked as the
task's, and one chat may show in several tasks. The first tile is «Комментарии» (my records in the task with nobody
chosen); a person's tile opens their chat. A chat is linked to a task by its **contact in a role**: «Связать» in the card
and the link icon in a chat's head put the chat's party into the task's roles («Участник» by default), «Убрать связь»
takes it out of every role and takes that chat's messages out of the task. The per-message controls are gone: the ☐ mark
on a message, «→ «задача» ↩» under it and × in the card. The source message and what I write from the task are still
added to the task's messages (the journal is unchanged); the queue's rules and the AI's links stay for now. No task ↔ task
links: subtasks (the checklist) and the project go up and down, a shared project or counterparty goes sideways.
«Изменить» is the ✎ icon by the title (left of ⚡) and at the top right of the right panel with 🔗 «Связать» — a menu:
contact or chat, a note (an existing one or a new one), the project. «В проект» (make a project) stays only in «Ещё».
**The task page (owner, 2026-12-24, stage 1 of `docs/plans/2026-12-24-task-module-rework-design.md`, replaces the four tabs of 2026-12-19).**
Everything of a task stands on one page: what waits for me (an answer, an order, proposals), the **fields as chips** — what is set with its
value; of the empty ones the daily (when, due, who, people, reminder, priority, project) as icons, the rest behind «Ещё поля» — the description, the subtasks, **«Ход работы»** (§2.14). A tap on a chip opens that field alone, a choice
is saved at once with «Вернуть»; the description is edited in place. The head: ←, the icon tabs, ⚡ and ⋯ in the top row, ☐ and the title in the whole row under it (owner, 2026-12-24) — ⋯ is the one menu of what is not
a field: Принять, Жду, Переместить, Превратить в проект, Связать, Сверить с перепиской, Все поля сразу (Doit.im's window), Отменить, Удалить (to the bin).
**People of a task (owner, 2026-12-24).** «Участники» is a list: each with their roles, a tap changes them or takes the person out, a field under it
adds one. Whoever has a chat brings it to «Переписка». The role «Исполнитель» is the same as «Поручить»: they do it instead of me and I check; the
last of them taken off — the task is mine again.
**The input of the tasks (owner, 2026-12-24)** is «+», the words, then the microphone or «Отправить»; files and the AI are behind «+». A task chosen — open, or
beside its list on a wide screen — takes the words like the field of a row's window: a subtask (Enter), work done, a note. No task chosen — a new task in the open
list («Жду» — waiting, «Запланировано» — its first day, the day after tomorrow). On «Переписка» the words go to the person.
**The task's page with a cut (owner, 2026-12-24, `docs/plans/2026-12-24-task-cut-prototype`; replaces the tabs below, a phone and a computer
alike).** The head names the box the task is in («Жду ⌄»): a tap lists the boxes, a pick moves it at once with «Вернуть», a second step under the
list makes it exact — a time for «Сегодня» and «Завтра», a day (needed) and a time for «Запланировано», a year and a goal for «Когда-нибудь», a
project for «Следующие», whom or what we wait for and when to check for «Жду». Under the title and the description stand the stages, then one
line of the main facts (subtasks, people, who does it, when, the due, the reminder) with a round button: unfolded — «Когда» (a line each),
«Люди» (a list: roles under a tap, × to take out, «+ Добавить человека»), «Подзадачи», «Ещё» and «Ход работы» with the comments; folded — the
conversation (the newest chat on a computer, the last writer's on a phone), its tiles over the input; with nobody to talk with — «Ход работы».
The input taken, the first words or another interlocutor fold the details up. «Отправить» sends to the person shown; three icons over the
words — a subtask, a comment, work — and the same three by a long press on «Отправить» write to the task instead.
**Before it, the same day:** a computer's panel had three icon tabs. Under the title and the description —
three icon tabs: «Подробности» (stages, fields, subtasks), «Чаты» (the chat with the newest message at once, the people's tiles over the
input; a tap on another tile — their chat, on the shown one — off: the words become a note in that chat and in the task), «Ход работы».
Each has its own input at the bottom; the centre's input stays for the list (a new task). Opening goes deeper in the same panel and never
changes the centre: a tile's icon — the person's card (a number nobody named — the card of their chat), a task there — that task, a subtask
— itself. ← in the head, Alt+← and the mouse's «back» button go back one step, the line of steps under the head — straight to one; × closes
it all. A choice on the left, in the list or in a chat starts over. ⤢ shows the same view in the centre (the main input hides), ⤡ — back
into the panel. Icons without words wherever they stay clear (owner, same day). The «Задачи» app has no «Чаты».
**A task beside the list on a computer (owner, 2026-12-24, `docs/plans/2026-12-24-desktop-task-prototype`).** The right panel's head is
«Задача», ⚡, ⋯ and ×; under it ☐ and the title in one line — a tap shows the whole title in a field up to four lines high (Enter saves,
Escape leaves it) — and the description in small words: details that are not subtasks. An empty one shows where it is written.
On a phone too (owner, same day): the description stands first on the task's page, right under the title of the screen's head.
**«Переписка» like a chat (owner, 2026-12-24).** A tap on the chosen tile switches it off: the chat stays in view and the input
writes a note into it — in that chat's feed and in the task's «Ход работы» both. Unfolded, the tiles fill the field side by side;
a tile not chosen has × at its right: out of the task — the roles and the messages of their chat, or the chat would bring them back — with «Вернуть».
**«Вернуть» (owner, 2026-12-24)** is a round button with the undo icon and a ring that runs out in three seconds — no words.
Messages without undo keep their words.
**The actions of a row (2026-12-24):** on a computer a right click opens them beside the row — under it, above it near the bottom of the screen; on a
phone a long press keeps the sheet at the bottom. «Удалить» is the last of «Ещё»: to the bin, with «Вернуть»; a task given to me has none.
Over the actions stands a field: while it is empty the actions are there, with words — three icons: a subtask (Enter), work done, a note. Work and a
done subtask are different things: a subtask is what is to be done, with its own person and day; work is a line of the report with time, kilometres
and money (§2.14). Work written here is a report line without a comment beside it.
The conversations stay apart, so that service records and words to a client never mix: a task whose people have a chat has two icon tabs —
the page and «Переписка» — and the input writes into the open one, a record of the task or a word to the person. A task opens on «Переписка»
from a chat, else on the tab last open for it, else on the page. On a wide screen the page stands on the right with a field of its own, the
conversation (or, with nobody to talk with, «Ход работы») in the centre.
**Dates in words (owner, 2026-12-24: «если в задаче есть текст даты, срока или времени, то это используется»).** Read on the device without
the AI (`web/textdates.js`): a day with an hour is a start and so a place in the calendar, a day — a start, «до / к / не позже / срок» — the term,
«напомни …» — a reminder, «каждый … / по будням» — a repeat, «на 2 часа» — the estimate. In a **new task** they are set at once and shown as
chips over the input; a tap switches one off and its words stay in the title. In a **record, a person's message or the description** a chip only
offers: a date there is often about something else; × puts it away. «Завтра» counts from when it was written. An invoice «от 12.12», a sum, a
version, a passed day are no dates. A task's words decide where it goes, whatever list is open.
**The boxes on a phone (2026-12-24)** stand in one row over a task list with their counts, at its end the projects (the left panel) and «Отчёты»; the wide
screen keeps them in the left panel.
What follows (2026-12-06) is the earlier layout.
**The task page's tabs, 2026-12-06** (owner: «чат — сообщения по задаче, заметки — комментарии, лог — технические
сведения»): the right panel's task page (and the phone's «Задача» tab) has three tabs. **Задача** — the page as before,
its last line «Результат: …» (the closing report's result, for a cancelled task its reason — stage 3). **Комментарии N**
(since 2026-12-19 «Процесс N» together with the work log, §2.14)
— my records in the task with nobody chosen and the notes linked to it, by time, with a field at the bottom that writes
one more (a note linked to the task). **Лог** — read-only: when and how the task came (from which message, whose and
which channel — a tap opens the message), status changes and time «в работе», who was given a role or taken out
(«Исполнитель: + Анна»), messages and notes added, the result; who did each — I, the AI or the system. The log no
longer mixes into the comments.
**What a comment is, 2026-12-06** (owner: «в комментариях могут быть только те заметки которые я отправляю в задачу без
собеседника. или привязанные к задаче заметки»): the comments — the tab and the «Комментарии» tile — show only my
notes (§2.13: written in the app or shared, in «Я»): those written in the task with nobody chosen and those linked to
it. A message of any chat never shows there, mine included — what I write in Telegram, WhatsApp or Viber itself comes
as mine with no outbound and belongs to that person's chat tile; nor calls, SMS, the AI's or the system's records.

**Quick task under a message 2026-11-30** (owner: «внизу сообщения… иконка добавить задачу с открытием быстрого поля»):
in the icon row under a message (continue · link) a «☑+» opens a quick sheet over the input — the title (the message's
start, selected) and the same participant tiles as the task card: the interlocutor of the message (its author; for my
message in a private conversation — the other person; none for my message in a group) as «Участник», the role changed
by the tile's icon, × takes out, «+» adds; me as author, responsible and executor, as any task I make; the
interlocutor's counterparty from the directory (who the service is for) as its tile, changed or removed there, or chosen
when none. «Создать» makes the task with this message in it; the message stays in its conversation (no split). While
the triage is switched off (owner, 2026-11-30: «пока отключить автоматическое предложение ии задач и привязки») this
is how messages get tasks.

**Queue tile 2026-11-24** (owner): the line under the name shows the conversation's task only when it has one — no
«+ задача…» field on the tile, no empty line; a tap anywhere on the tile opens the conversation card, never the task
card (a task opens from the conversation's head or by a swipe).

**Queue tile swipe 2026-11-22** (owner): a left swipe puts one row in the tile's place, no taller than the tile:
dials like a bike code lock — ⏱ minutes (5 / 15 / 25 / 55), 🌗 the part of the day and 📅 the date, which are one
wheel through the parts of the days ahead (📅 steps by days, a tap opens the calendar). Nothing dialled — the three
icons; a dialled wheel spreads over the three places with «до …» small under its value, turned back past its start or
tapped — the icons again; «🗄» stays «архив». A dial turns by
︿ ﹀, the mouse wheel, or pressing it and moving the finger: it keeps going round while the finger moves and stays
where it is let go. Then «🗄» puts the
conversation away until the dialled time (a part of the day already gone means the next day; a date alone — its
morning), or with nothing dialled into the archive until the task day or a new message; «↧» to the end of the queue;
«✕» or a tap outside gives the tile back (registry `queue.swipe`). An archive tile swiped
either way comes back to the end of the queue («из архива»), a snooze is cancelled; «Вернуть» takes it back. Tiles
have no buttons (owner, 2026-11-22): swipes do it; with a mouse the pointer near a tile's right edge slides it a
little and shows the left-swipe action (⏱; on an archive tile ↩), near the left edge the right-swipe one (☑), a click
on it runs it. The open conversation's head keeps ⏱ ↧ 🗄.
Since 2026-12-02 (owner) that row has no «↧»: dials, «🗄» and «✕».
**Since 2026-12-01** (owner): that row opens on a long press of the tile (a right click with a mouse); a left swipe
archives at once with «Вернуть» — unless the AI waits for a decision there (an unconfirmed task, a question, a
proposal): then «Перед архивом — решить» first. With the AI switched off its unconfirmed tasks are hidden, so the swipe
archives. The mouse near the right edge shows «🗄 В архив».

**Left panel 2026-11-29** (owner; supersedes earlier left-panel layouts): the icons at the foot switch «Беседы»,
«Задачи» and «Контакты». «Беседы» shows the newest message first across conversations, with a search by name or
number. Tapping a row opens that conversation in the centre. The centre still opens on the conversation queue,
whose order follows §2.5. «Задачи» starts with recent tasks by their newest linked message, followed by «Сейчас»,
filters, projects and tags. «Контакты» orders people by the newest message across their conversation points, then
lists people without messages alphabetically. It keeps «Я · мои записи», favourites and search.

**Queue home 2026-11-22** (owner; it overrides the redesign below where they differ): the centre opens on the
conversation queue again — the longest waiting on top (since 2026-11-25 in three sections: Новые · Ждут решения ·
Прочитанные), the folded archive under it; a conversation opened from it goes
back to the same tile. A tile's actions (by swipes since the same day, below): «Отложить», «В архив», «В конец очереди». 🗄 takes the conversation out until the
day of a task of mine in it (its planned start, due date or reminder) or a new incoming message, whichever comes
first; with no such task — until a new incoming message. On the task day the tile says «сегодня: <задача>» (or
«просрочено: …») until I deal with the conversation that day.

**Redesign 2026-11-21** (`docs/DOCUMENTATION.md`, deploy 1 of 2 shipped; it overrides
what follows where they differ): the left panel has three bodies switched by flat icons at its foot — «Беседы» (the
queue with its archive, favourites, search), «Контакты» (the address book) and «Задачи» (filters: current, active,
control, waiting, future, unconfirmed, done, cancelled; projects, saved views, tags); the mode is kept on the device.
The centre opens on the dashboard, read top-down like the queue: the task in work on top, paused ones under it,
the next ones in the order of «До конца дня» under them. There is no view switch by the input; the dashboard is the
root of the system back, a conversation opened over a list goes back to it, one opened from the queue on a phone goes
back to the panel on the same tile. Deploy 2 (shipped the same day): a conversation and a task are one card. A conversation's head:
who and the channel, the record line («+ задача…», the AI's offer or question with ✓ ✕), «ждёт …»
with ⏱ ↥ 🗄, folded details; its messages run in one row (owner, 2026-11-24: the cuts by task — a centred line with a
task's title folding its run, and «≡» — are gone with the topics). A task opens with its fields open; a tile folds
them and shows that person's conversation; a swipe moves to the next person, whose tile goes leftmost once typing starts. ✨ at
the right of the tags row: «Создать задачу», «Завершить задачу»; AI help and translation later.

**Redesign 2026-11-20** (`docs/DOCUMENTATION.md`, stage by stage; what it replaces
below holds until its stage ships): the queue of conversations is the root screen — the system back always ends
there; the left panel has one layout for «Беседы» and «Задачи», with a queue shortcut, conversation search, task
filters and pinned conversations. A task opens in the centre with a completion mark, title, editable
chips for planned time, due, project and repeat, a counterparty link, description, open checklist and folded details.
The task groups «Я», «ИИ» and «Система» above the other participants. Tapping a participant's tile keeps the title,
folds the task fields and expands the selected conversation in the same card. Messages linked to the task are
highlighted; «◐» can fold the rest. «Я» shows the task timeline, and AI and system have their own entries when
involved. Tapping the chosen tile, the task title or Back restores the card. A flat conversation control opens the
last participant. The plus at the right opens a small modal beside it, with a search field above pinned and frequent
contacts and chats. Typing replaces suggestions with matches. Picking a result adds a participant. The input adds
a task note in the card and addresses the selected chat in the conversation when it can be answered.
The header menu opens the task's action bar; message details — a bottom
sheet; the right panel of a task list is a day planner (day · 4 days · week; Stream tasks and, grey, the events of the owner's Google calendars — 2026-11-21, `deploy/GOOGLE.md`) that
also picks dates and durations; forwarding to other conversations and merging conversations into a task (stage 5);
the view switch is an icon. Stage 1 shipped 2026-11-20: the queue, its tiles, ⏱ / ↥ / 🗄, the left panel and the
root; the paragraphs on «Беседы» states, «Завершённые» and the drawer below are superseded by it.

- **Top bar** (2026-11-19; reworked 2026-12-30, owner: «верхняя строка … по факту лишняя»): the first row of the centre column
  only — on a wide screen both side columns go up to the top. It names the list and carries its own tools (the list menu,
  the calendar's ‹ ›, a filter's reset) and 🔍 at its right end (2026-12-30, owner: «заголовка текущего раздела … не хватает»):
  «Чат» has it too, an open chat has none — its own head stands first and carries 🔍 beside its icons. The network
  status is said by the window's title («нет сети · Stream»), and under the name only while something is wrong. ⋮ stands
  at the end of the sections (the left column's row on a wide screen, the bottom bar on a phone); «Архив» (archived
  messages shown) is its item. The top bar's «Заметки», «Архив» and the buttons of the side panels are gone: the sections,
  a second press on the section in front (the left panel) and the swipes from the edges do it.
- **Search** (2026-12-30, owner): 🔍 turns its row (the top bar, or an open chat's head) into a field, the other buttons of the
  row step aside until × or Esc; on a wide screen `Ctrl+K` and `/` open it too. One search over everything: the results take
  the centre in groups — the section in front first, then «Чаты» (a chat by its name or number and a message by its words — one
  group, a message row names its chat), «Контакты», «Задачи» (tasks with their description, subtasks and work, and projects),
  «Заметки»; five rows each and «Ещё N». Every word of the query must be there, case and «ё»/«е» aside; a number matches by
  its digits. Contacts, projects and tasks are whole on the device; messages and notes are only partly there (the feed's
  pages), so Stream also asks the server, which reads the whole journal (`/api/search`); without the network the results say
  «только загруженное». A tap opens what was found: a message — in its chat at its place (older pages load down to it).
  The tasks app searches its own data on the device only.
- **View switch** — the button at the right end of the input row: «Задачи» on Беседы, «Беседы» on Задачи and Лента.
  Its counter belongs to the open context: the Беседы list — tasks for «Сегодня»; an open conversation — its open
  tasks (a tap shows Задачи filtered by it); the Задачи list — conversations «срочно» and «ждёт меня»; an open task —
  its conversations in those states (a tap opens the first of them, or its first conversation).
- **«Беседы»** — the queue (§2.5, 2026-11-20; top-down since 2026-11-21): the longest waiting on top, opening starts
  there; since 2026-11-25 in three sections — Новые · Ждут решения · Прочитанные (§2.5); the folded «🗄 Архив» under
  them, opening downward five at a time.
  A tile of four lines: chat kind icon, channel short name — contact; the conversation's task (a tap opens it) or
  «+ задача…» to type one; two lines of the last message; on the right the time and two buttons — «⏱ Отложить»
  (15 min, 1 h, 3 h, noon, evening, morning — offered by the time of day; «📅» — a date) and «↥ В конец очереди»;
  under them a small line: waiting for, waiting messages, counterparty, a tag or two. The bar of an open
  conversation has ⏱, ↥ and 🗄. A tap opens the conversation: messages and its task plaques on top; the input writes
  into it. Default view. **Swipes on a row:** right-to-left — to the archive (§2.5); left-to-right —
  open the conversation's task (the most urgent open one) or, if it has none, make a task from its latest message
  and open it. Each with «Вернуть» in the toast.
- **«Задачи»** — the pulse fills the screen; there are no list chips (2026-11-19). The saved lists («Сегодня ·
  Разобрать · Жду · Контроль · …») are in the left panel; one opened there shows «← Пульт», its name, count and the
  grouping. **Default — «Пульт»** (2026-11-19, `docs/plans/2026-11-19-task-manager-spec.md` §5): the task in work
  («Готово», «⏸ Пауза») or «Вернуться к…», then blocks «⏸ Ждут возврата · ▶ До конца дня · 👁 Слежу · 📊 Проекты
  · ⏭ Дальше». My overdue tasks and tasks due today are at the top of «До конца дня». Delegated tasks and tasks
  waiting on someone stay in «Слежу» with their due dates and inactivity alerts (`watch_alert_days`). Conversations
  awaiting my reply appear in the «Беседы» queue and its counter. Each task belongs to one block; order is a
  computed importance (due or overdue, money, blocks others, due tomorrow, stale) — weights in
  `registry/pulse.json`; «▶» on a row takes it into work. «Сегодня» as a list: my open tasks in sections «Просрочено · Сегодня · Проверить · Разобрать · Дальше»
  (`sections`, data; «Дальше» folded). Waiting — in «Жду», delegated — in «Контроль»; a deferred task is hidden until
  its date and returns by itself. A row: the «Готово» mark, title, with whom and what, checklist progress (2/5); due on the right. The
  last chip groups the list: «По срокам» (sections, default), «По меткам», «По людям»; the choice is remembered on
  the device.
- **«Лента»** — all messages in a row like a chat, newest at the bottom; for analysis and history (filters by tags,
  sources, people, dates; later an AI analyst selection, §9). Opened from ⋮ → «Лента» (2026-11-19);
  back — «Беседы» or «Задачи». The chosen view (Беседы or Задачи) is remembered per device; Лента is not.

**Saved task filters are data**: conditions over task fields and conversation state (field, operator, value;
and / or). System filters in `registry/filters.json`: «Сегодня», «Разобрать», «Жду» (waiting on people, involves
me), «Контроль» (I control, someone else executes, open), «Все мои», «Просрочено», «На проверке», «Команда» (tasks
without me), «Не учтено», «Готовые». The owner saves own ones from the left panel as events. Lists, a future board,
the morning three, process rules and mirrors all select tasks with the same filters.

**Left panel.** The search button beside «Беседы» finds a conversation by name or number, including chats outside
the queue. Results only appear while searching. The first task entry is «Пульт», which resets the task view. It is followed
by «Входящие», «На проверке» and «Все открытые» with counts. «Проекты» expands the project tree (§2.11).
«Ещё фильтры» combines time and status, role, person or counterparty, and keeps device-saved views accessible.
Pinned conversations appear below when present. «Метки» is expandable; selected tags still filter a message or
a task through at least one message carrying all of them. «Лента» has source filters and «Завершённые».
While a tag or source filter is on, the top bar
shows a reset button. **«Архив»** (⋮ → «Показать архивные сообщения», a top-bar button before 2026-12-30) works for all views (archived messages paler), off by default.
The panel sits between the top bar and the input row; opened only by the filter icon (no opening swipe — horizontal
swipes belong to rows), closed by a swipe right-to-left, the backdrop or «назад».

**Right panel** opens only on a tap: a task plaque, a task row, the task or history icon under a message, the
title over a message. A swipe left-to-right closes it.
- **Task:** title (tap — rename), status and actions (§2.8, «Готово» closes at once, §2.9; «Отменить»,
  «Вернуть»), due next to the actions, the checklist (tick, add, «Отдельной задачей»), roles in one
  folded line, triage note and confidence, report, «Задача
  выполнена?», the task's messages (× removes from the task), its conversations, change history.
- **Message:** versions down to the source, tags, where from and when, its tasks (tap — task details) or
  «Сделать задачей». Under a message, when triage is unsure — «О каком деле?» (§2.8).
- On a phone the panels slide over the list between the top bar and the input row. From 1100 px all three are
  visible as columns (with a hint while nothing is selected).

**Input.** Right of the field — the paper clip (photo, file) and the voice button, which becomes «Отправить» once
text or a file is there. Tags chosen in the row are saved in the event (`payload.tags`) as a hint for triage. One
feed for all devices: what is written on the phone appears on the computer at once and back. A new device connects
with the owner token: on the old one ⋮ → Настройки → Доступ → «Скопировать токен», on the new one paste and «Сохранить токен»; the
token is never shown on screen.

**Input faster than a messenger:** at most two taps from unlock to recording. A home-screen shortcut opens voice
recording; «Поделиться» from any app sends text, a link or a screenshot; offline, the record stays on the phone and
goes later (the phone makes the event id, so a resend never duplicates). Later in the native shell: a widget and a
quick-settings tile.

**Message actions** (2026-11-14). A short tap opens the action panel (reply, edit, link, copy, archive, delete);
on a computer also «⋯» and right click. In an open chat or a task's correspondence a long press opens
this menu too (2026-12-14). «Ответить» appears only in the menu, with «Выбрать» for multiple selection.
Elsewhere a long press (or Ctrl/Shift+click) starts selection: further taps add
messages, and instead of the input a bar for the selection appears (link, tag, copy, archive, delete); «Назад» or ×
ends it. In selection the tag row acts on all selected: «привязать», «отвязать», and tags (a tap adds the tag to all;
if all have it — removes).

**Message link picker** — for linking a single selection (the input row uses the link
window, §2.9): search, open tasks, recent messages and «Выбрать в ленте» (a banner shows the mode, «Назад» cancels).

**Messages** (2026-11-14):
- Only linked messages share one bubble with thin dividers: a continuation right under what it continues; each
  part keeps its own time, actions and history.
- A **chain line** over a linked message: on the first — «N ниже ›»; on the others — «‹ N выше · N ниже ›», the last
  without «›». Arrows go to the neighbour in the chain; a tap opens task details of that message (or the message's
  own details). It shows links, not topics.
- Under a message on the left, icons without labels: «продолжить»; «отвязать» if the next message is linked to
  this one; «связать». On the right — time and the history icon.
- Long text is cut with «Показать полностью»; photos are thumbnails, a tap opens full screen.

**No jumps** (2026-11-18): everything that expands, collapses, appears or leaves does so smoothly (task plaques,
list rows, folded «Завершённые», panels, the link window, details, toasts; a new message slides in from below). The
system "reduce motion" setting turns animation off.

**«Система» screen** (2026-11-17) — the record of everything that works without the owner, instead of a separate
automation tool: sources, connectors and automations, each with a state (working / silent / error / needs login),
the last signal and event, queue, errors per day, and a log of runs and actions with results. Telegram bots and
the companion send a pulse; a lost pulse or login is a service message in the feed, and so is its return. Source
exclusions («Не отслеживать») and their return are here too. The pulse is current state in its own table, not the
journal; only state transitions go to the journal.

**The conversation on a phone** (owner, 2026-12-01, archived mobile review step 1; archive inventory: `docs/DOCUMENTATION.md`;
before: four rows over the messages, three under them, a row of icons under every message):
- **one row on top**: ←, the name with the channel quiet beside it, one line under it — the conversation's task (a tap
  opens it, «+N» for more) or how long it waits; ⏱ and 🗄; ⋮ — «В конец очереди», «+ Задача» (no task yet), «Контакт»,
  «В Telegram», «Не отслеживать», the state. The app's own top row steps aside while a conversation is open on a phone
  (it stays offline, so «нет сети» is seen). The topic line keeps a row of its own only for a decision: the AI's
  question or its unconfirmed task with ✓ ✕;
- **a message's actions on a tap or right click** (updated 2026-12-04): Ответить · Переслать · Задача (the quick task sheet) ·
  Копировать · Отвязать следующее (when one continues it) · Удалить; notes also offer their note window. Split, link and archive are absent from this panel; bulk operations remain. Nothing under the bubble but
  the time and the task mark;
- the channel line «Telegram PL · Анна» once per series (in a conversation — when the channel changes, the side tells
  who wrote; elsewhere — when the author or the channel does);
- **one row at the bottom**: «+» (Связь, Заметка — the note window, §2.13; Камера, Галерея, Файл) · the input saying whom the reply goes to
  («→ Анна Тестова · TG PL») · ✨ · send or voice. The tile of the interlocutor shows only when there is a choice
  (two chats or more) or the reply is switched off (a tap on the chosen tile); the tag row only when it carries chips.

**Forward selected messages** (2026-12-14). Offer other routes to the current person, the selected
task's or person's counterparty and its contacts, neighboring chats and directory search. Choose one
explicit account and destination. Show all selected texts and confirm once. Queue separate copies in time
order, stop on a failure, never repeat already queued copies on retry. Do not silently link unrelated tasks.

**Forward a message** (2026-12-04): «Переслать» opens a modal with contact search, the source text preview and the other chats linked to the source message's task. Show each channel/account explicitly, without merging BY/PL. A source's direct task links take priority over the conversation's current task; multiple tasks offer a selector. The source chat itself is excluded. Without a task show a clear empty state and contact search. Search uses the existing directory matching (name, company, job, number, address, email); a contact without a usable channel remains visible with an explanation. Selection alone does not send: the owner confirms «Переслать». No unsent composer draft is replaced.

Forwarding creates a new owner text event for the chosen channel, retaining the current edited text and Stream rich document; `payload.ref` (type `event`) points to its source, without making a reply or cross-chat continuation. The outgoing copy is added to the selected task, so a newly found contact's chat becomes a task chat. The original journal entry stays unchanged. Native messenger forwarding metadata is not promised across different channels. Current outbound connectors deliver text only: media is never silently discarded and the modal explains that attachment forwarding is unavailable. Window/phone restrictions and delivery errors use the existing outbound checks. A failed task-link write after a queued send must not invite sending the message again.

**Sections at the bottom of a phone** (owner, 2026-12-01, review step 2): a navigation bar **Чат · Задачи · План ·
Контакты** under the input — any section in one tap. Чат — the queue (the count of conversations waiting for a
decision on its icon); Задачи — the list of the chosen view, a tap on it again opens the filters (the left panel holds
only them now: boxes, projects, saved views, tags); План — the days over the whole width; Контакты — the directory over
the whole width. The bar hides in a conversation, a task card, a selection and while typing; ▯ in the top row opens
what fits the section (filters in Задачи, conversations elsewhere); 📅 is gone from the top row on a phone. A wide
screen keeps its columns.

**«Чат» and one heading per screen** (owner, 2026-12-03): the mode and section «Беседы» are called **«Чат»**, and the
interface says «чат» where it said «беседа» (this document keeps *conversation*; older paragraphs may quote the old
name). A screen is named **once**. The top bar says what stands in front: the group of «Чат» («Все», «Архив»…), the
open list of «Задачи» with its count and the list menu beside the name, «Проект» or «Цель» over a page that names
itself, «Сейчас», «Лента»; over a conversation — nothing (it has its own head).
The left panel has no heading: the pressed button of its switch (a phone — the bottom navigation) names it. Gone:
the head row of a task list, «Ждут решения: N» in the top bar (the count stays on the navigation badge and the
group's row), the line repeating the view inside the panel; a person's or counterparty's card is headed «Контакт» /
«Контрагент», its first field names them. **The switch at the foot of the left panel** (wide screen): a press shows
that mode in the panel; **one more on the pressed button opens the mode's default in the centre** — «Чат»: the group
«Все»; «Задачи»: the box «Сегодня»; «Контакты» has no screen of its own — its search takes the cursor.

**One «+» in every section** (owner, 2026-12-02, as in Doit.im): a round button at the bottom right of Чат, Задачи,
План, Контакты and the Лента. A tap lifts a list — Задача · Заметка · Проект · Контакт · Чат («Заметка» — 2026-12-03, §2.13). «Задача» is the quick add (in a
task list it starts from that list, elsewhere from «Входящие»); «Проект» asks a name and a kind and opens the new
project; «Контакт» asks a name and a phone and opens the card (a number already in the directory opens that person);
«Чат» offers the existing conversations by latest message and a search by name or number — a typed number can be
written first (SMS; with a country code also WhatsApp and Viber): it becomes the recipient of the next message, nothing
is sent by itself. The button hides inside a conversation and a task card, over a side panel that is not a section,
while selecting and while typing into an empty input — with a text in the input it stays, so the text can go into a
task, a note or a chat (2026-12-03). The pull of a task list down no longer adds a task (it fired on an ordinary swipe).

**Touch, «+ Задача», empty lists** (review step 5, 2026-12-01; the button and the pull were replaced by «+» above): on a phone every control takes a finger — rows at least
48 px, small icons keep their look with an invisible zone around them. On «Задачи» an extended button «+ Задача» at the
bottom right opens a sheet: the title and a box (Входящие · Сегодня · Завтра · Следующие · Когда-нибудь), the open
list's box chosen; in a project's list the task goes into the project. An empty list says the next step («+ Задача»,
«Когда?», «Свой фильтр»); a reply not sent is red with a mark and «Повторить».

**⋮ is a menu** (owner, 2026-12-28): Настройки · Обновить сейчас · Лента. One «Настройки» screen (a card on a wide device)
includes the ordinary preferences and the former System screen: «Чат», «Доступ», channel and service cards, journal.
Each channel has one appearance editor next to its connection controls; Telegram's bot and own session share one appearance.
Mailbox appearance is common to all mailboxes. Local-only channels (notes and tasks) have their own appearance editors.
Connection status, keys, authorization and logs stay intact; local general settings remain available without a network.
**A connection's state in the feed only when it lasts** (2026-12-30): the card shows the state at once, but a `system` note
is written only when an error lasts 2 minutes or a silence 15 (`state_note_after_s` in `registry/telegram.json`); what
needs the owner (a sign-in) is said at once, «снова работает» only after a note. Before, the bots' one-minute drops wrote
some 2 600 notes in six weeks, each sent to every device.
**AI triage off by default** (owner, 2026-12-01: «отключить обработку чатов ИИ»): the switch «Разбор задач (ИИ)» on
«Система» is off until switched on; while off nothing of the AI is shown — no proposals, questions, unconfirmed AI tasks,
nor «Ждут решения» for the AI; only a day of my task brings a conversation back to the queue.

**Icons, type, contrast** (owner, 2026-12-01, review step 3): one set of drawn icons (`web/icons.js`: 24-px grid, one
stroke) for everything structural — boxes, kinds of conversations, the archive, snooze, the task's action bar, «Когда?»,
the ✨ menu, the card's contacts and chips; emoji stay for what people write. Five type sizes as tokens: 12 caption · 13
secondary · 15 body · 17 heading · 20 screen title (`--fs-xs … --fs-xl`). Blue text uses `--link` (≥ 7 : 1 on the dark
panel); `--accent-strong` is for fills and underlines only.

## 6. AI

Everything behind one interface `interpret(event, context) → Interpretation`; the provider is a setting.

- **Stream** (each event, triage): a cheap API model with a spending limit (~$10/month) — now Claude Haiku 5.5.
  Estimate: 100 events/day ≈ $2–5/month; voice transcription ≈ $0.005/min.
- **Heavy work** (weekly analysis, offer drafts, code): the owner's subscriptions through headless CLIs
  (`claude -p`, `codex exec`, `grok -p`) — for the owner only, never shared.
- Before sending clients' messages to a free tier of any provider, check its data-use terms.
- **Reply and translation on request** (owner, 2026-11-30): ✨ over the input has «Подсказать ответ» and «Перевести».
  The open conversation's latest messages (up to 30) and what I have typed go to the same API model; «Ответ» suggests my
  reply — it carries on what I started, in the language the other person writes, no facts that are not in the
  conversation (an unknown price or date is left as «…»); «Перевод» puts my typed text into the other person's language
  (corrects it when it already is). What comes back replaces the input's text — nothing is sent or written to the journal
  until I send it myself. Works while the triage is switched off (it is my request, not the stream); the monthly limit
  and the AI log hold as for the triage.

## 7. Steps

Each step ends in something usable; the next one comes after a week of use.

### MVP

| # | Step | Done when |
|---|---|---|
| 0 | Constitution repo, golden set | contracts and registry exist; 50 real messages in `golden/` |
| 1 | Journal and fast input | PWA on the phone; voice, text, photo, «Поделиться», offline queue; nothing is lost |
| 2 | Normalization | voice and photos become text |
| 3 | Interpretation | intent, fields, tags, confidence; ≥80% of the golden set without edits |
| 4 | Feed | conversations, tasks, filters, «верно» / «исправить» |
| 5 | Tasks | projection from the feed, views, Web Push reminders |
| 6 | Rituals | morning three, evening summary |

Pulled ahead of the plan because the owner needed them: phone calls and SMS (§8.1), Telegram BY and PL (§8.2),
tasks with roles and AI triage (§2.8). Still outside the MVP: external task managers, Planfix, iCRM, offers, reviews.

### After the MVP (order by value for naserwis.pl)

| # | Stage | Extension point |
|---|---|---|
| 1 | Finance from the feed: expense and income log, monthly export | automation + report |
| 2 | Requests and clients in a CRM: iCRM or Planfix connector (Planfix REST API — paid plan only; `silent=true`) | connector |
| 3 | Check after a job: two days after «выполнено» — "is everything working?", then a review request | automation, class B |
| 4 | Mail: Gmail API or IMAP | source + connector |
| 5 | Offers on request: templates and prices in the registry, a draft from the client conversation | intent + document connector |
| 6 | Google reviews: API by application, profile ≥60 days; fallback — notification mails | source + connector |
| 7 | More messengers: WhatsApp BY / PL, Viber, IP telephony — like §8.2 | source + connector |
| 8 | Android companion: reading notifications (§8) | source |

## 8. Phone: Android companion

| Capability | How |
|---|---|
| See push notifications of all apps | notification listener; access enabled by hand |
| Reply in a messenger from a notification | the notification's «Ответить» |
| Call log and SMS, "what was it?" after a call | call log and SMS permissions, a notification with a reply field (§8.1) |
| Recording a call | usually unavailable to third-party apps; dictate the outcome |

Limits: since Android 15 notifications with one-time codes are hidden from such apps; an app outside the store
needs «Разрешить ограниченные настройки» by hand; exclude it from battery saving. Never published on Google Play —
a personal tool. Other people's messages are their personal data: store only tracked chats, the rest is turned off
with «Не отслеживать» (§8.2).

### 8.1 Calls and SMS in the journal (2026-11-17)

Every incoming, outgoing and missed call and every SMS is an event; after a call the owner describes what it was
about and how it ended. The PWA cannot see the call log or SMS, so events come from a separate source
`android_phone`.

- **Call** — `kind: call`: direction (incoming, outgoing, missed, rejected), number, name from the phone's
  contacts, start and duration. What the phone did not give stays empty; the event is still written.
- **SMS** — `kind: sms`: direction (in, sent), number, name, time; the text is `payload.text`, so tags, links and
  triage work as for any message. Classic SMS only (RCS chats and MMS are invisible to third-party apps). Senders
  with a letter name (banks, delivery, services — codes and alerts) are not saved by default; exceptions are set
  in the companion.
- **Call note** — an ordinary continuation message of the call (`continuation`): it joins the call's conversation
  and tasks and is triaged like any text. A call without a note is an evening-summary item (step 6).
- **In the feed** a call is a bubble «📞 Входящий · 4 мин · name or number» with «Описать»; an SMS — «✉ Входящее SMS
  · name or number» with the text. Someone else's SMS text is never edited.
- **Right after a call** the phone shows «О чём был звонок?» with a reply field; the answer goes in as the note.
  No notification after an SMS — the text is already there.
- **Server intake** — `/api/phone/*` with a separate phone token that can only write calls, SMS and notes. The id
  is built from number, time (and SMS text): a resend never duplicates.
- A number is linked to a directory contact later (P7). Numbers, names and SMS texts are personal data: database
  only, never git.

**Companion «Stream · телефон»** — a small separate Kotlin app; Stream stays a PWA. After a call and on an incoming
SMS it checks the call log and SMS, sends what is new (offline — a queue), shows the after-call notification, and
re-checks every 15 minutes (so sent SMS and anything missed still arrive). Almost no screen of its own: server
address, phone token, permissions, SMS exceptions. Built to move into a shared Stream shell (TWA) if one icon is
needed; notification reading goes there later (§8).

**SMS out and staying awake (2026-11-25, owner: «нельзя переделать приложение чтобы она могла отправлять
эсэмэски»; «если я его принудительно не открываю какое-то время то оно перестаёт быть активным»).**
- A call and an SMS of one number are one channel (owner, 2026-11-30): a number that only called has the «SMS» tile
  too (not chosen by default — a note stays the default after a call); in the task card such a caller counts as
  reachable. A hidden caller has none.
- A conversation with SMS from a number has an «SMS» tile over the input, like Viber and WhatsApp; a reply to it
  is an owner text with `outbound` to the connector `sms` (by phone only) and becomes a class C `send_message`
  action, as any reply. The server never sends SMS itself: the companion takes the next action, sends it from the
  SIM the last SMS of that number came through (else the phone's default SMS SIM) and reports «отправлено» or the
  error; the bubble shows it as for other channels. A send the phone took and did not confirm within 10 minutes
  fails «Телефон не подтвердил отправку — проверьте в SMS»: an SMS is not sent twice.
- **A minute to take it back** (owner, 2026-12-01): an SMS reply waits `sms_delay_s` (60 s, `registry/capture.json`)
  before the phone may take it; under the bubble «SMS уйдёт через 45 с · Отменить». «Отменить» makes the action
  `rejected` («отменено», the bubble pale — the journal keeps the text) and puts the text back into an empty input.
  Once the phone took it, it cannot be cancelled. Telegram, Viber and WhatsApp go at once.
- The sent SMS also appears in the phone's SMS store; the companion skips it there (the same number and text it
  sent itself), so the conversation does not show it twice.
- **A changed phone** (2026-12-21). Row ids of the SMS store and the call log start over on another phone or after a
  restore, so the companion remembers the date of the last row too and finds its place by it; rows older than its
  installation on this phone are history and stay there. An SMS still being sent is set aside and looked at again for
  a day, it never holds up the ones after it. Android 17 keeps some rows («restricted») from every app but the default
  messenger even with the permission given: an incoming SMS Android announced is then sent from the announcement, once.
- **One-time codes** (owner 2026-12-31: «нужны только коды, не только из банков»). An incoming SMS with a word of a code
  («kod», «code», «код», «hasło», «PIN», «BLIK», «weryfikacyjny», «autoryzacyjny»…) and 4–8 digits, from any sender — Profil
  Zaufany, a bank, a short number — goes to Stream at once as a code, not as a message: the server keeps it 15 minutes in
  memory and every open Stream shows it on top of the screen («Profil Zaufany · 48291375 · 2 мин», a tap copies the digits, a
  tap on the sender shows the text, × hides it). It never reaches the journal, a backup or search, and a restart forgets it:
  a code is useless minutes later, the amounts and accounts in it are not. An SMS from a real number still also goes to its
  chat as before; other service SMS without a code stay on the phone. A switch in the companion («Коды из SMS — в Stream»,
  on). The owner's Stream only, not the tasks app.
  The companion's screen shows the last SMS announced, seen in the store and sent to Stream. RCS chats are not SMS:
  they are not promised, Android may keep them from other apps; so are hidden SMS sent from the phone's messenger.
- **Staying awake.** The companion keeps a foreground service with a quiet notification «Stream · на связи»: it
  holds one request to the server (`/api/phone/actions/next`, up to 50 s) — an SMS written anywhere goes out within
  seconds — and watches the SMS store and the call log, so a sent SMS or a call is uploaded at once, without the
  15-minute tick. It starts again after a reboot, an update and a kill (the tick restarts it). Each request is the
  phone's pulse: the System screen shows the phone «молчит» when it stops. Battery saving must be off for the app
  (its screen asks); some makers also need «Автозапуск» (`deploy/PHONE.md`).

### 8.2 Telegram: two accounts' chats in the feed (2026-11-17)

The owner has two Telegram accounts: BY (work in Belarus) and PL (work in Poland). They hold clients and requests,
partners (personal and in groups), suppliers and subcontractors who get unsuitable jobs, and also family, friends
and acquaintances. Everything relevant must reach the feed, and a reply must go from the feed to the same chat from
the same account.

**Connected officially, through bots** (instead of a login "as one more device"). Each account has its bot —
«Stream BY» and «Stream PL». The owner connects it in Telegram: «Настройки → Telegram для бизнеса → Чат-боты»
(no Premium needed). The Stream server reads both bots' updates and sends replies through them — no extra
processes or logins; bot tokens are secrets in `.env`. Anyone who knows a bot's name could connect it, so **a
foreign connection does nothing** until the owner confirms it on the «Система» screen.

| Chat | How it reaches the feed | How to drop it |
|---|---|---|
| Personal chat | via the bot connection; which chats the bot sees is chosen in Telegram (all / selected, exceptions) | «Не отслеживать» in Stream; undo on «Система» |
| Group | the account's bot added as a member (visible as «Stream BY / PL») | remove the bot or «Не отслеживать» |
| Channel, Saved Messages, Telegram service chat | never | — |

- **«Не отслеживать» ≠ «В архив».** Archive hides one message but keeps and triages it. «Не отслеживать» stops
  writing that chat: no storage, no triage cost. What was written stays in the journal; Stream offers to archive it.
- **No history.** A bot sees messages only from the moment it is connected or added; Telegram does not give it old
  chats. After server downtime of up to a day the missed updates still arrive.

**Journal.** Incoming and own messages (also those written in Telegram itself) are ordinary `text`, `voice`,
`photo`, `file` events with `source: telegram`: own — `author: me`, others — `author: contact:…`.
`payload.data.telegram` holds the account (`by` / `pl`), chat, its kind and title, sender, message number, what it
replies to and where it was forwarded from. Voice, video notes, photos and documents up to 20 MB are downloaded
(voice is transcribed in step 2); larger ones — «файл не скачан». An edit in Telegram is a correction over the
source; a deletion is marked «удалено в Telegram», the message does not disappear.
- **The account sets the sphere:** BY bot — work BY, PL bot — work PL. Personal life (family, friends) is separated
  by contact roles (P7) and triage, not by settings.
- **Forwarding to a subcontractor** links itself to the original request: Telegram gives the author and time of the
  original message, so the forward becomes its continuation.

**In the feed** a bubble headed «Telegram BY · name» (in a group «group · author»); tasks from chats are built by
links and triage (§2.8); the left panel filters by source (mine, Telegram BY, Telegram PL, phone).

**Reply from Stream.** The recipient is chosen in the input row or the link window (§2.9); replying to a chat message preselects it.
Sending is the confirmation (class C, connector `telegram_by` / `telegram_pl`, operation `send_message`). In a
personal chat the reply goes as the account. No recipient — a note to myself; nothing leaves by accident. From
step 3 AI prepares a draft (class B).
- **24-hour window.** A bot can reply only in a chat with an incoming message within the last 24 hours; otherwise
  Stream says so at once and offers «Открыть чат в Telegram».
- **In a group** the bot writes as itself («Stream BY» / «Stream PL»), not as the owner — fine for sending a request
  to the partners' group; to write as yourself — «Открыть чат в Telegram».
- A repeat never sends twice; if the server fell during sending, the reply is marked «проверьте в Telegram» instead
  of being sent again.

**Limits.** Secret chats are out of reach. Bots only read and send replies on the owner's command — no mass
messaging. People's messages are personal data: only on our server, never in git; AI triage follows §6.

### 8.2.1 Telegram as the owner's own session — TDLib instead of the bots (2026-12-02)

The bots' 24-hour window (a business bot answers only a chat whose client wrote in the last day) is not enough for
the owner's work: a reply to a client two days later, or a first message to a partner, must go from the feed.
The owner chose to leave the bots. Each account (BY, PL) is signed in **as the owner** — a separate session of the
account, visible in Telegram → «Устройства» — through TDLib (Telegram's official client library, own `api_id` /
`api_hash` of the owner from my.telegram.org). It runs in the server process beside the bots and later instead of
them, one session per account, like the WhatsApp linked device (§8.3, `deploy/WHATSAPP.md`).

- **Sign-in on «Система»:** a QR («Telegram → Настройки → Устройства → Подключить устройство»), and the cloud
  password if the account has one — typed in the card, never kept in the journal or the log. Session keys and
  TDLib's database live in the data volume (`telegram-user/<account>`), never in git. `api_id` and `api_hash` are
  keys of the System screen (`secrets.ts`), shared by both accounts.
- **Reads:** personal chats (not bots, not Saved Messages, not Telegram's service chat) and groups; a message is
  written exactly as a bot's — same event id (`tg|account|chat|message`, TDLib's message number shifted to the
  Bot API's), same payload — so the two paths never duplicate each other while both run. Edits and deletions as
  before. **History** of chats comes with the session; the feed takes the last `user.max_age_h` hours of what
  arrives. Files up to the `capture` limit. The session never shows as online. Background ingestion does not mark
  anything read; native read marks are synchronized only after the owner reads the message (§2.5).
- **Groups:** a group is read once the owner allows it, and written to **as the owner**, not as a bot. Since
  2026-12-31 the session lists all the account's groups (main list and archive, no channels) on «Система» → the
  account's card → «Группы аккаунта», each with «Читать» / «Не читать»; the owner's choice wins over the bot's rule
  (a group the bot was added to by a trusted account), which stands where he has not chosen. So the bots can be
  switched off without losing groups; only the reply fallback while the session is down goes with them.
- **Replies:** the same `outbound` event and the same action as before; the session sends them as the owner in any
  chat, **no 24-hour window**. While a session of the account is ready the bot does not take replies; if it is
  not (signing in, lost), a reply falls back to the bot and its window as before. A doubtful send is never repeated.
- **A session is its account's user (2026-12-03).** The owner has several accounts in one Telegram app, and a QR
  can be scanned in the wrong one: then every message of that account is written twice and replies addressed to the
  other leave from it. On sign-in the session's user is checked against the owner of the account's confirmed bot
  connection (without one — no two sessions share a user). A wrong one reads and sends nothing and is signed out;
  the card says whose account it was and which one is needed, next to a new QR. What it had written is retracted
  from the feed by `delete` corrections with `reason: wrong_account` (the same private chat, message number and time
  as the real account's copy; replies that in fact left from there) — the journal keeps everything.
- **Not now:** secret chats (a secret chat lives on one device); channels; calls. Mass sending is not done, a
  session sends only the owner's replies (the account's risk with Telegram is the automation, so nothing else is
  automated).
- **Switch-over:** both paths run for a week; the bots are then switched off on «Система» (the keys stay) and the
  window text disappears from the interface.

### 8.4 Delivered and read: receipts of the owner's messages (2026-12-06)

The owner asked to see whether the other person got and read what he wrote (owner, 2026-12-06). Only channels that
say so honestly show it; nothing is guessed from silence.

| Channel | What it tells | Shown |
|---|---|---|
| Telegram, own session (§8.2.1) | `updateChatReadOutbox`: the chat is read up to message N | ✓✓ прочитано (in a group — someone read it) |
| WhatsApp linked device | per message: delivered to the phone, read, voice played | ✓✓ доставлено, ✓✓ прочитано; a contact who hides read receipts gives only «доставлено» |
| SMS | the operator's delivery report at most (the companion could ask for it, not done yet) | never «прочитано» |
| Viber (desktop base, 2026-12-31) | per chat: the other side has seen my messages up to one (`LastSeenMessageToken`) | ✓✓ прочитано, for my messages of the last week; a reply from the feed once the bridge finds its copy in the base |
| Telegram bots | nothing reliable | nothing beyond «✓ отправлено» |

- **Journal.** A receipt is an event of its own, `kind: receipt` (source `telegram` / `whatsapp` / `viber`, author `system`),
  `payload.ref` → the owner's message (a message written on the phone, or the reply sent from the feed),
  `data.receipt` — `state` (`delivered` / `read`), the connector, and for Telegram the `up_to` number it came from.
  Telegram's "read up to N" is resolved on the server into one receipt per own message of that chat at or below N
  within the last `user.receipt_days` (`registry/telegram.json`); an older message gets none. One event per message
  and state (`receipt|<message>|<state>`): a repeat writes nothing, and «доставлено» after «прочитано» is not written.
- **Never a message.** A receipt is not shown in the feed, does not touch the queue, the triage, unread counts or
  «Отвечено»; it only changes the mark by the time of the owner's own bubble.
- **The mark by the time** (owner, 2026-12-19; before — a line under the bubble): ✓ sent → ✓✓ delivered → ✓✓ read (the
  messengers' blue); ◷ while it waits, a red mark when it was not sent. The newest state wins (read over delivered); the
  words and the time it came are the mark's hint («Прочитано в Telegram, 19 дек., 18:16»). Under the bubble stays only
  what needs the owner: not sent with «Повторить», waits for the phone, the SMS countdown, a scheduled time.
- Outgoing receipts remain separate from the owner's inbox read synchronization (§2.5); background ingestion never sends read marks.

### 8.5 E-mail as a channel (2026-12-06)

The owner: «добавить в каналы почту, чтобы через email можно было общаться; выбрать в том числе email, привязанный к
компании, связанной с собеседником; почт на человеке может быть несколько и на контрагенте тоже — пометки». Any
mailbox, by IMAP and SMTP (owner's choice over a Google-only sign-in): a box on the owner's own domain works too.

- **Boxes** are added on «Система» → «Почта»: address, IMAP and SMTP servers and ports (guessed from the address), login,
  an app password. Kept in the data volume (`email/email-accounts.json`, mode 600), never in git or the journal; the
  password is never shown again. Any number of boxes; each is a connector `email_<8 hex of the address>`.
- **Reading:** INBOX idles for new letters, «Отправленные» are read every `sent_poll_s`; at the first connection only the
  last `max_age_h` (registry/email.json). **Kept** are letters from or to an address the directory knows (a person's or a
  company's) and letters in a thread I wrote in; the rest are not stored — «писали неизвестные: N» on «Система» says who,
  so the owner can add the address to a contact. A letter is a `text` / `photo` / `file` event, `source: email`,
  `data.email` — the box, the other side's address, from, to, cc, subject, Message-ID, In-Reply-To; the quoted history
  under «… wrote:» / «> …» is cut off (`quoted: true`), the letter itself stays in the box. My letters sent from another
  program come from «Отправленные» as mine.
- **Conversation:** `mail:<address>` — one per address; a person's addresses are their points (`mail:` parties), so their
  card and tasks find the letters like their phones and Telegram. The triage sees a letter as «[письмо «subject»] text».
- **Writing:** a reply in a mail chat goes «Re: subject» in the same thread (In-Reply-To); a new letter gets a subject line
  over the input. The reply is an `outbound` with `connector: email_*`, `chat_id` — the address, `subject`,
  `in_reply_to`; class C, sent by SMTP, a copy appended to «Отправленные» (Gmail keeps its own); never sent twice.
- **Addresses with marks:** a person and a company each have several addresses with a short mark (рабочий, личный,
  бухгалтерия, заказы — suggestions in registry/capture.json); the first is the main one. A person's card offers to write
  to their own addresses and to those of the companies where they have a role («ООО Ромашка · бухгалтерия»); the letter
  goes from the box that last talked with that address, else the first box.
- **Not now:** attachments in letters from Stream (text only, like the other channels); HTML letters; folders other than
  INBOX and «Отправленные»; a Gmail sign-in without a password.

## 9. Growth through an AI analyst

Once a week an analyst reads an export of the feed and the registry (through contracts, not the database) and
puts proposals into the feed — ready registry edits the owner accepts or rejects.

| Signal | Proposal |
|---|---|
| many «не определено» with similar meaning | a new intent with schema and examples |
| one field is often fixed by hand | a corrected instruction or a new field |
| the same thing done by hand three times | an automation |
| one service mentioned often | a connector or source |
| a conversation silent >7 days with open tasks | «закрыть, отложить или следующий шаг?» |
| 20 confirmations in a row without edits | raise the auto-execution threshold |

Against procrastination — three rituals over the feed: morning (three things), evening (summary, untriaged,
questions, «Не учтено»), week (forgotten things resurfacing, client promises without a mark).

## 10. Postponed and not doing

- Microservices, queues, a vector database — until there is a measured reason.
- Several users in the app: one owner; partners take part only through the task bot.
- Recording calls ourselves.
- Publishing the apps in stores.

## 11. Open questions

- Contact and counterparty directory (P7): journal directory, Google import and field-level sync on request.
  Owner acceptance, phone contacts and overlap with iCRM remain open — `PLAN.md`.
- Planfix: a plan with API access for the mirror (P14 stage 7).
- The naserwis.pl Google profile: is it verified and since when (for reviews).
