<!-- How the tasks app for invited people differs from Stream: one client, two servers, a journal per person and the share hub. -->
# How the tasks app differs from Stream

Read this before changing anything a person of the tasks app sees or does. It describes the code as of 2026-12-26; the concept
is `CONCEPT.md` §2.16, and the latest designs are `docs/plans/2026-12-25-project-app-design.md` and
`docs/plans/2026-12-25-tasks-app-manager-design.md`. Every task change must work in both apps.

## One client, two entrances

The same `web/` is served twice by one process (`src/main.ts`):

| | Stream | The tasks app |
|---|---|---|
| Address, port | `stream.sekond.pl`, 3790 | `tasks.sekond.pl`, 3795 |
| Server | `src/server/http.ts` (auth and the order of every route; the routes beside it) | `src/server/people/app.ts` — no owner route, no reference to the owner's journal |
| Sign-in | the owner's token | a one-time link or a device code → a token per device (`src/people/access.ts`, hashes in `access.db`) |
| Journal | `data/` | `data/people/<id>/` — an ordinary `JournalStore` per person (`src/people/spaces.ts`) |
| What it may write | everything | tasks, notes and their dictionaries in their own name (`src/server/people/guard.ts`, by an allow list) |
| `/capture-config.json` | `ownerClientConfig` | `peopleClientConfig` with `app` (`src/server/clientconfig.ts`, `registry/people.json`) |

## How the client tells which app it is

`web/features.js` is the only reader of `config.app`. The rest asks `has(name)`. A feature that is off is hidden
(`data-feature` in `index.html`, `styles.css`) and asks the server for nothing.

- Stream has every feature. The tasks app has no chats, channels, Google, AI, «Система», and no `own`: no notes, goals,
  contexts, reviews, own filters or own projects.
- A person's optional features: `focus` («Сегодня» and «Фокус» over all their tasks), `calendar`, `own_tasks` (their own
  tasks outside projects). The owner grants them (`registry/people.json` `person_features`, «Люди в приложении»); the
  person can switch them off in «Настройки» (`web/appfeatures.js`, a `view_change` of `when:app` in their journal). A change
  reloads the app.
- Without `own` the model is built by `web/projectapp.js` `projectAppModel`: given tasks and the tasks of projects the person
  is a member of. Given tasks without a project stand in the virtual project «Поручено мне» (`GIVEN_PROJECT`). So the top bar,
  the board and the list of a project work unchanged.
- Places that branch on the app: `feed.js` (views, «Мои задачи», roles), `drawer.js` and `apppanel.js` (the left panel),
  `bottomnav.js` (the sections), `taskdetails.js` (chips without project, context, tags), `details.js` (the head's box),
  `workswire.js` (no AI reading), `reportwire.js`, `settings.js`. Search for `has('` to find them all.

## The share hub — how a task is in two journals at once

A given task is stored **once, with its keeper** (whoever gave it). `src/share/hub.ts` (`ShareHub`) meets all journals:

1. Every event of every journal passes through `LiveFeed.onPublish`. The hub keeps who has what in memory (read from the
   journals at start). Project members are folded in `memberindex.ts`, the client's chats in `clientindex.ts`.
2. **Reading.** `/api/shared` (`src/server/shareroutes.ts`, the same for both apps) returns `hub.snapshot(user)`: the tasks
   given to the user, their projects and people. Each task is a **new object built field by field** by `src/share/view.ts`,
   never the keeper's events. The client keeps the snapshot (`web/sharedstore.js`), and `web/feedmodel.js` folds it in as
   `given` tasks.
3. **Writing.** A person's change of a given task goes to their `/api/events` → `hub.route()` → `src/share/split.ts` splits it.
   The shared part is written into the keeper's journal in the person's name (author `contact:user:<id>`, their party in roles `user:<id>`). The personal part goes
   into their own journal. A change that is not theirs to make is refused.
4. **The one table.** `web/sharefields.js` decides for every field of `task_change`: whether the person sees it (`see`) and
   where their change goes (`write`). `view.ts`, `split.ts` and the client's own check (`web/given.js`) read it. A new
   contract field without a line there fails `test/share.test.ts`, so nothing leaks by omission.
5. **Telling.** `src/share/notices.ts` decides whom to tell what (nobody about their own act; never the client's data).
   `src/push/` sends Web Push with quiet hours. Task reminders for everyone ring from `src/push/reminders.ts`.

The same rules run on both sides: the hub imports the buildless client modules (`sharefields.js`, `projectaccess.js`,
folds) — hence the `@ts-expect-error` lines in `src/share/`.

## The pieces of the tasks app's features

| Feature | Client | Server |
|---|---|---|
| Giving a task, «Принять» / «Отказаться», «Забрать», several people | `givesheet.js`, `sharedblock.js`, `given.js` | `hub.ts`, `split.ts`, `view.ts` |
| Project members: «Все задачи / Только свои», money, clients, subprojects | `projectmembers.js`, rule `projectaccess.js` | `members.ts`, `memberindex.ts` |
| «Уведомления» (seen up to a `view_change` of `when:notices`) | `notices.js` | built from the task history, nothing stored |
| Roles over «Сегодня» and «Фокус» | `roleswitch.js`, `viewstate.js` | — |
| A person's messages in Stream's «Чат» («Имя · Задачи») | `taskchat.js`, `personthreads.js`, `conversationkey.js` | `src/push/chatnotices.ts` rings it |
| The executor answers the task's client through the owner's channel | `clientplate.js`, `composersend.js` | `clientchat.ts` (rules), `clientindex.ts`, `ownersettings.ts` (allowed channels) |
| Entrance, settings, devices, export, deletion | `join.js`, `account.js` | `src/people/`, `src/server/people/me.ts` |
| The owner's side: invite, devices, close access | `peoplebox.js` | `src/server/people-admin.ts` |

## Checking a change in both apps

The common server-side task-command foundation (§2.18, 2026-12-27) is documented in
`docs/architecture/task-actions.md`: both entrances expose the same authorized action API. The 890 adapter keeps
claiming and timing in the existing bot, with explicit identity links and durable receipts; no new UI is wired yet.

Tests run both sides over real HTTP: `share`, `sharemany`, `projectshare`, `clientshare`, `people-app`, `access`. In the
browser, check Stream as the owner and the tasks app as a made-up person invited from a contact card, at 375 and 1440 px.
