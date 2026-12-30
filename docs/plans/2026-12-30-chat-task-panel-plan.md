# Задача в правой панели «Чата» — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In «Чат» the right panel shows the selected task as a card edited in place (Doit.im-like), without the conversation,
the tiles of people and the reply input.

**Architecture:** A new `part: 'chat'` of `taskDetails` (web/taskdetails.js), assembled by a new module `web/chatcard.js` from the parts
the page already has (head, `pageTop`, field lines, people, subtasks, `processPane`, `pageRest`). `detailspanel.js` passes `'chat'`
when the panel's base is an open chat's task (`contextOf` → `{ kind: 'task', chat }`). The people list (`fieldsheet.js` `peopleNodes`)
gets role plaques in the row and a name that opens the person's card.

**Tech Stack:** buildless ES modules in `web/`, node:test over pure functions (`test/*.test.ts`), CSS in `web/panels.css`.

**Spec:** `docs/plans/2026-12-30-chat-task-panel-design.md` (mock-up beside it).

## Global Constraints

- The panel's input writes only into the task (`panelInput(task, 'details')` → `quickwrite.js` `writeRow`), never to a chat.
- «Ход работы» stays one feed (`processPane`); work lines stay typed records (no change to `works`).
- Only the chat's task changes: `part: 'side'` (beside a list, ⤢ centre) and `null` (phone's task screen) stay as they are.
- Both apps: the tasks app has no «Чат» (`has('chat')` off), so `'chat'` is never drawn there; nothing there may break.
- UI words in Russian, code and comments in English; a file ≤ ~300 lines with an English header comment (rule 14).
- A new `web/*.js` module goes into `VERSIONED` in `src/server/static.ts` and into `web/sw.js` (a test checks it).

## Review Focus

- A given task (`task.given`) or a closed one: the title is not editable for a given task, closed shows no field popover for fixed chips — the card must not offer what `fieldChips` hides.
- A task with nobody but me: «Люди» shows only «+ Добавить человека», no empty plaques.
- A person of the app (`user:…`) in the list: its row keeps opening «Исполнитель» (as `peopleNodes` does), no plaques editing there.
- The read marks: the panel draws no conversation, so it must not call `trackRead` (the centre marks reads).
- Switching the selected task in the chat head redraws the panel on the new task, and typing in the panel's input survives a live redraw (`keepTyping`/`holdRender` as for `'side'`).

---

### Task 1: The card's field lines — `web/chatcard.js` (pure part)

**Files:**
- Create: `web/chatcard.js`
- Test: `test/chatcard.test.ts`
- Modify: `src/server/static.ts` (`VERSIONED`), `web/sw.js`

**Interfaces:**
- Consumes: chips from `cardfields.js` `fieldChips` (`{ key, icon, title, text, empty, late, fixed }`).
- Produces: `chatRows(chips) → { lines: Chip[], more: Chip[] }` — `lines`: the always-shown keys in order `start, due, remind, repeat, project`
  (empty ones too, unless `fixed`), then the rare keys `kind, context, tags, priority, client, estimate` that have a value; `more`: the rare keys empty.
  Keys `who`, `people`, `note` are never in either (people and description have their own sections).

- [ ] **Step 1: Write the failing tests** in `test/chatcard.test.ts`:
  - `'the card shows the five daily fields always, the rare ones with a value'`: chips start(text), due(empty), remind(empty), repeat(empty),
    project(text), priority(text), tags(empty), who(text), note(empty) → `lines` keys `['start','due','remind','repeat','project','priority']`, `more` keys `['tags']`.
  - `'a fixed empty field is not offered'`: due `{ empty: true, fixed: true }` → not in `lines` nor `more`.
- [ ] **Step 2: Run** `pnpm exec tsx --test test/chatcard.test.ts` (or the project's `pnpm test -- test/chatcard.test.ts`). Expected: FAIL, module not found.
- [ ] **Step 3: Implement `chatRows`** in `web/chatcard.js`; add the module to `VERSIONED` and `web/sw.js`.
- [ ] **Step 4: Run** the test file and the static/sw test (`test/service-worker.test.ts`, `test/static.test.ts` if present). Expected: PASS.
- [ ] **Step 5: Commit** `Add the chat task card's field lines`.

### Task 2: Role plaques in the people list — `web/fieldsheet.js`

**Files:**
- Modify: `web/fieldsheet.js` (`peopleNodes`), `web/participants.js` (pure helper), `web/cardpagewire.js` (`people` passes `onPerson`)
- Test: `test/participants.test.ts`

**Interfaces:**
- Produces: `rolePlaques(roles: string[]) → string[]` in `participants.js` — `ROLE_TITLES` of the roles in `ROLES` order, `['Участник']` when none.
- `peopleNodes(task, { …, plaques = false, onPerson = null })`: with `plaques`, a row is `[name button] [plaque…] [×]`:
  the name calls `onPerson(party)` (or toggles the roles when `onPerson` is null), each plaque toggles the role chips under the row
  (the existing `openPerson` chips: «Участник», `ROLES`, «Не отвечать», «Убрать из задачи», staying open); `user:` rows stay as now.
- `cardpagewire.js` `page.ctx(task).people(redraw, { plaques, onPerson })` forwards the two options.

- [ ] **Step 1: Write the failing test** `'a person's plaques: their roles in menu order, «Участник» when none'`:
  `rolePlaques(['watchers','executors'])` → `['Исполнитель','Наблюдатель']`; `rolePlaques([])` → `['Участник']`.
- [ ] **Step 2: Run** `test/participants.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `rolePlaques`, the `plaques` row in `peopleNodes`, the options in `cardpagewire.js`.
- [ ] **Step 4: Run** `test/participants.test.ts` and `test/cardtabs.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `Show a task's people with role plaques`.

### Task 3: The chat variant of the card and its panel

**Files:**
- Modify: `web/chatcard.js` (DOM assembly), `web/taskdetails.js` (`part === 'chat'` branch), `web/detailspanel.js` (`part: 'chat'`), `web/panels.css`
- Test: `test/contextpanel.test.ts` (already has the chat base; add nothing if covered), browser check below.

**Interfaces:**
- Consumes: `chatRows` (Task 1), `peopleNodes` with `plaques` (Task 2), `sideCtx(task, redraw)` (detailsside.js: `onPerson`, `onTask`, `panelInput`).
- Produces: `chatCard(task, { head, top, chips, onField, people, subtasks, feed, rest }) → HTMLElement` in `chatcard.js`;
  `taskDetails(task, { …, part: 'chat' })` returns `{ node, headline: null, tab: 'page', talk: state, hint: writeHint(task), chats: [], comments: true, conversation: null, readable: null, … }`.

- [ ] **Step 1: In `taskDetails`**, for `part === 'chat'`: the same head as `'side'` (☐, title, ⋯ in `.card-page-tools`, description `noteBlock`), the box classes
  `card-page-panel chat-card`; body = `chatCard(…)` with `top: pageTop()`, `chips: pageChips()`, `people: ctx.people?.(redraw, { plaques: true, onPerson: ctx.onPerson })`,
  `subtasks: steps()`, `feed: processPane(task, { ...panes, form: false })`, `rest: pageRest()`, then `ctx.panelInput?.(task, 'details', null)`. No `talkPane`, `peopleStrip`, `cutLine`.
- [ ] **Step 2: In `chatCard`**: field lines as `task-cut-line` buttons (icon · title · value or «—», `late`), a tap → `onField(key)`; then «Ещё: …» words for `more`;
  sections «Люди» (with the add button), subtasks, «Ход работы», rest — each a `section.chat-card-sec`.
- [ ] **Step 3: In `detailspanel.js`**, the task base: `part = next.chat ? 'chat' : side ? 'side' : 'page'`; `trackRead` and the talk scroll only when not `'chat'`; `d.headTools(next.id)` for `'chat'` too.
- [ ] **Step 4: Styles** in `web/panels.css`: `.chat-card` sections spaced as the mock-up (12–16 px, a line between), role plaques as `.chip` small soft, × shown on hover/focus.
- [ ] **Step 5: Run** `pnpm typecheck` and the module tests touched. Expected: PASS.
- [ ] **Step 6: Browser check** on fictional data (local `pnpm start` with a scratch `DATA_DIR`): 1440 px — open a chat with a task: no conversation in the panel; title and description edited in place;
  «Срок» opens its sheet; a role plaque opens the roles, two roles in a row; «+ Добавить человека»; a name opens the card, «назад»; a subtask by Enter and the next one;
  a record «полтора часа, 36 км» in the panel's input lands in «Ход работы», not in the chat; another task chosen in the chat head redraws the panel.
  375 px — the panel from the right edge shows the same card. A task beside a list (1440 px) still shows its chat. «Задачи» — opens without console errors.
- [ ] **Step 7: Commit** `Show the chat's task as an editable card in the right panel`.

### Task 4: Docs, full run, deploy

**Files:** `decisions.md`, `CONCEPT.md` §5, design doc status, `docs/CODEMAP.md`, `docs/architecture/task-page.md`, `PLAN.md`, `docs/OWNER-CHECKS.md`.

- [ ] **Step 1:** decision entry (chat's task = editable card, no conversation; why); CONCEPT §5 line; design → «Согласован 2026-12-30»; CODEMAP row for `chatcard.js`, `part: 'chat'` in task-page.md.
- [ ] **Step 2:** full `pnpm test` on Linux (srv-150 throwaway container) and `pnpm typecheck`. Expected: all pass except known skips.
- [ ] **Step 3:** tag `before-2026-12-30-chat-card`, commit, push, `sudo -n bash /srv/stream/app/deploy/install.sh`, both `/healthz` `{"ok":true}`, the new module served.
- [ ] **Step 4:** PLAN Done entry, OWNER-CHECKS line; commit and push.
