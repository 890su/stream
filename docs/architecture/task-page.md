<!-- How a task opens and how its page is put together: the modules, the paths on a phone and a computer, the stale spots. -->
# How a task page is put together

Read this before changing anything a task shows when it is opened. It describes the code as of 2026-12-30 (after the
reworks of 2026-12-19 and 2026-12-24 and the split of `details.js`); the concept is `CONCEPT.md` §5, §2.14, §2.17. Module jobs are in `docs/CODEMAP.md`
under «Task page».

## One function draws every variant

`taskDetails(task, ctx)` in `web/taskdetails.js` draws a task everywhere. `ctx.part` says where:

| `part` | Where | What it draws |
|---|---|---|
| `null` | phone: `#task-screen` over the list | head goes to the screen's top bar (`headline`); the page with the cut |
| `'side'` | computer: the right panel, and the centre card of a computer | its own head (☐, title, description); the page with the cut; its own input (`panelinput.js`) |
| `'page'` | phone: the right panel slid out over an open task | the whole page without a cut (`taskpage.js`) |
| `'chat'` | the right panel beside an open chat (computer and phone), its selected task | the page edited in place without a conversation, tiles or reply input (`chatcard.js`); its own input writes into the task (2026-12-30) |

The page with the cut (`taskcut.js`): the stages (`stagebar.js`), one line of facts with a round button. Unfolded, the button
shows «Когда · Люди · Подзадачи · Ещё» (`cutSections`) and «Ход работы» (`processpane.js`). Folded, it shows the chat with
the person chosen (`cardtalk.js` `talkPane`), or «Ход работы» when there is nobody to talk with. Under it are the people's
tiles (`peopleStrip` in `taskdetails.js`).

`taskDetails` returns `{ node, headline, talk, hint, chats, chatOf, comments, conversation, … }`: the caller puts the node
in place and tells the composer where «Отправить» goes.

## Who calls it — `web/details.js` and its three parts

`setupDetails` owns the open task, the right panel and the cards over it. Since 2026-12-26 it is split in three parts beside it,
each set up with `(d, state)`: `detailstask.js` — the task on the main screen, `detailspanel.js` — the panel's base and the
cards over it, `detailsside.js` — a computer's task beside the list and the way deeper. `state` is one object the parts share;
`d` holds the options, the elements and the helpers (`save`, `directory`, `keepTyping` …), and each part adds its functions to it,
so a part calls another as `d.draw()`, `d.showTask(id)` — read when called, after all three are set up. The state:

- `taskId` — the task open on the main screen (`showTask`, drawn by `drawTask`, `part: null` or `'side'`);
- `sideId` — the task beside a list on a wide screen (`openTask` when `sidetask.js` `sideFits`), drawn in the panel;
- `current` — a message, person or counterparty card over the panel's base; `trail` — the steps deeper (`paneltrail.js`);
- `base` — what the panel shows by the centre (`contextpanel.js` `contextOf`: day plan, task, chat context, note, hint);
- `noteId` — the note edited in the panel on a wide screen.

The task screen's own view state (`fold`, `shownTab`, the folds per task) stays inside `detailstask.js`.

`cardCtx(task)` (detailstask.js) gathers what every variant needs (directory, conversations, save, the field sheet and menu from
`cardpagewire.js`, reports, recheck, people picker). `sideCtx(task)` (detailsside.js) adds the computer's parts: a person opens one step deeper
in the panel (`deeper`), a task from there too (`deeperTask`), and the panel's own input (`panelInputs`).

## The paths

**Phone.** A row tap → `openTask` → `showTask` (`sideFits` is false on a phone) → `#task-screen`, `part: null`. The task opens
on the talk when it came from a chat, otherwise on the page (`cardtabs.js` `openingFold`). Whom the app's composer writes to
is the card's talk state (`cardpick.js` over `tasktalk.js` `talkNext`): the person's chat, or a record of the task.
`app.js` asks `details.writesTo()` for `chosenTask` / `commentTo`, and the three icons over the input come from `quickwrite.js`
`writeButtons`. The right panel slid over the task shows `part: 'page'`.

**Computer.** A row tap → `openTask` → `sideId` → the panel's base is the task → `part: 'side'`. The chat shown is the
newest one, or the one picked (`sidetabs.js` `sideTalk`, `newestParty`). The panel's input writes to that chat, or a
subtask, work or a note (`panelinput.js` → `quickwrite.js`). A person in the page opens their card deeper in the panel. ←,
Alt+← and the mouse's back button return (`paneltrail.js`). ⤢ («whole») opens the same task in the centre (`showTask`), also
drawn as `'side'`.

**From a list row without opening.** The long press or right click opens `tasksheet.js` (the action bar from `taskbar.js`
and the writing field from `quickwrite.js`). That path does not go through `details.js`.

## What the page is made of

| Part | Module |
|---|---|
| Head: box ⌄ with its second step | `boxstep.js` (`boxHead` in `detailstask.js`) |
| Fields as chips, one field in a sheet | `cardfields.js`, `fieldsheet.js` (opened through `cardpagewire.js`) |
| ⋯ menu | `taskmenu.js` |
| Description edited in place | `taskpage.js` `noteBlock` |
| Subtasks | `subtasks.js`, rules in `family.js`; closing with open ones asks through `kidsclose.js` (called by `taskquick.js`) |
| Stages of the task's kind | `stagebar.js`, rules in `kinds.js` |
| A task of the tasks app: whose it is, «Принять» | `sharedblock.js`; the client's tile — `clientplate.js` |
| The order in a project's bot | `orderline.js` |
| «Ход работы»: records, report lines, events | `processpane.js` over `process.js`, `works*.js`, `tasklog.js` |
| Dates found in written words | `foundrow.js` over `textdates.js` |
| The chat with one person | `cardtalk.js` `talkPane`, state in `cardpick.js` / `tasktalk.js` |
| People and roles | `participants.js`, `participantpicker.js` |

## Stale spots

None known. Fixed with the split of 2026-12-26: the `taskdetails.js` comment over `taskDetails` (it described a `part: 'talk'`
nobody passes), the `details.js` and `taskpage.js` headers (tabs and cuts removed on 2026-12-24). `feedInCentre` in
`taskdetails.js` is live, not a leftover: a phone's panel over a task with nobody to talk with leaves «Ход работы» out, the
task screen under it shows it.
