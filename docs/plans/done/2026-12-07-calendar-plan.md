<!-- Implementation plan of the calendar's stage 1 (day by hours, 8-cell week, gestures), owner-approved design 2026-12-07. -->
# Календарь, этап 1 — план реализации

> Исполнение: в этой сессии (владелец: «Утверждаю, делай»), задачи по порядку, коммит после каждой.

**Цель:** день по часам и неделя из 8 клеток, задачи и события вместе, второй вид ящиков «Сегодня / Завтра /
Запланировано».
**Архитектура:** чистые модули (`calitems`, `callayout`, `calnav`, `calmode`) считают, тонкие DOM-модули (`calday`,
`calweek`, `calgesture`) рисуют и ловят жесты, `calview` держит состояние, `calwire` соединяет с приложением.
**Стек:** PWA без сборщика (ES-модули `web/`), тесты `node --test` на TypeScript, стили `web/calendar.css`.
**Дизайн:** [2026-12-07-calendar-design.md](../2026-12-07-calendar-design.md) — читать вместе с планом.

## Общие ограничения

- Новый `web/*.js` и `web/calendar.css` — в `VERSIONED` (`src/server/static.ts`, `web/sw.js`).
- Файл — одна задача, до ~300 строк; заголовок-комментарий по-английски: зачем, вход, выход; контракты — JSDoc.
- Тексты интерфейса по-русски; день — местный день устройства (`localDay`, `boxes.js`); неделя с понедельника.
- Модули вида не пишут в журнал: действия приходят параметром `actions`.

## На что смотреть при проверке

1. Задача со временем срока, но без начала: встаёт в сетку по времени срока (тест в `calitems`).
2. Событие через полночь и задача с оценкой за 24:00: обрезаны по 24:00, без вылета из сетки (`calitems`).
3. Переход недели через месяц и год, свайп назад с понедельника (`calnav`).
4. Нажатие на галочку не засчитывается как свайп (порог 60 px, `calgesture.gestureOf`).
5. Пустой день и неделя без событий (нет Google) — сетка и задачи без ошибок (браузер).

---

### Задача 1: `calitems.js` — элементы календаря

**Файлы:** создать `web/calitems.js`, тест `test/calitems.test.ts`.
**Даёт:** типы `CalItem`, `DayItems` (дизайн); `taskItem(task, day, now) → CalItem|null`;
`dayItems({ tasks, events, day, now, calendars }) → DayItems`; `taskWhen(task) → { day, start|null }`.
Правила: день задачи — `planDay` (`boxes.js`); время — `start.time`, иначе время срока (срок с `T`); длительность —
`estimate_min` или 30; конец ≤ 1440. Открытые: `isOpen`, `involvesMe`, не `unconfirmed`, не `filed`, не `trashed`.
Закрытые — в день `doneAt`. Сегодня (`day === localDay(now)`) в `untimed` ещё просроченные (`late: true`) и «в работе»
без времени. События — `eventDays` (`boxevents.js`): весь день → `allDay`, со временем → `timed` в день начала, конец
обрезан по 1440. Сортировка: `timed` по началу, `untimed` — просроченные, затем по приоритету ↓, названию.
Тесты: задача с началом и временем; срок со временем; без времени → `untimed`; просроченная сегодня `late`, в другой
день — нет; закрытая — в день `doneAt`, `done: true`; чужая (без «я» в ролях) — нет; оценка 120 → `end − start = 120`;
23:30 + 60 → `end 1440`; событие весь день на 2 дня; событие 23:00–01:00 → в день начала, `end 1440`.

### Задача 2: `callayout.js` — наложение по времени

**Файлы:** `web/callayout.js`, `test/callayout.test.ts`.
**Даёт:** `layoutTimed(items: CalItem[]) → [{ item, top, height, col, cols }]` — `top`/`height` в минутах,
минимальная высота 20; пересекающиеся — соседние колонки (жадно по началу), `cols` — ширина группы пересечения.
Тесты: два непересекающихся — `cols 1`; два пересекающихся — `col 0/1`, `cols 2`; три, где 1-й и 3-й не
пересекаются, — третий снова в колонке 0; короткий (5 мин) — высота 20.

### Задача 3: `calnav.js` и `calmode.js` — переходы и режим

**Файлы:** `web/calnav.js`, `web/calmode.js`, `test/calnav.test.ts`.
**Даёт:** `move(state, gesture, today) → CalState`: день `up` → +1 день, `down` → −1, `toWeek` → неделя того же дня;
неделя `up` → +7, `down` → −7, `toDay` → день `state.day`; `today` → тот же вид, сегодня; `{ pick }` → день `pick`.
`weekDays(day) → string[7]` (пн–вс). `weekTitle(day)` → «7–13 дек» / «29 дек – 4 янв»; `dayTitle` — из `boxes.js`.
`calendarMode() → boolean`, `setCalendarMode(on)` (`localStorage` `stream.calendarMode`), `boxStartDay(box, now)`:
`today` → сегодня, `tomorrow` → +1, `scheduled` → +2.
Тесты: каждый жест; неделя через год (2026-12-31 → неделя с 2026-12-28 по 2027-01-03); `weekTitle` через месяц.

### Задача 4: сервер — окно событий

**Файлы:** `registry/google.json` (`window_days: 60`, `past_days: 7`), `src/google/calendar.ts` (тип `Config` +
`timeMin = now − past_days`), `src/server/google.ts` (`from` по умолчанию `now − past_days`), тест в
`test/google-calendar.test.ts` (запрос в Google с `timeMin` за 7 дней).

### Задача 5: календарик с точками

**Файлы:** `web/minical.js` — `miniCalendar({ value, today, onPick, marks })`, `marks(day) → boolean`
(необязательно), класс `marked`; тест `monthGrid` уже есть, вид — в браузере.

### Задача 6: `calgesture.js` — жесты

**Файлы:** `web/calgesture.js`, `test/calgesture.test.ts`.
**Даёт:** чистая `gestureOf({ dx, dy, view, atTop, atBottom, inGrid }) → Gesture|null`: порог 60 px; по большему
сдвигу; горизонтальный вправо (`dx > 0`) в дне → `toWeek`, влево в неделе → `toDay`; вертикальный: вверх (`dy < 0`)
→ `up`, вниз → `down`; в сетке часов — только у края в эту сторону (`up` при `atBottom`, `down` при `atTop`).
DOM: `attachGestures(root, { view(), grid(), onGesture }) → detach()` — касания, `data-swipe-object` на корне,
клавиши ↑↓←→ и колесо у края.
Тесты: 30 px → null; горизонтальный 80 → `toWeek` (день), null (неделя вправо); вертикальный в сетке не у края → null;
у края → жест; вне сетки — всегда.

### Задача 7: `calday.js`, `calweek.js`, `calendar.css` — вид

**Файлы:** `web/calday.js`, `web/calweek.js`, `web/calendar.css`, `web/index.html` (подключить css).
**Даёт:** `dayView({ items: DayItems, day, today, now, actions, marks }) → HTMLElement` — сетка 24 ч (час 48 px),
линия «сейчас», элементы по `layoutTimed`; колонка: дата, `allDay`, `untimed`, календарик.
`weekView({ days: DayItems[7], day, today, actions, marks }) → HTMLElement` — 2 × 4, клетка: «Пн 7», до 6 строк,
«ещё N», 8-я — календарик. `actions`: `done(task)`, `openTask(id)`, `openEvent(event)`, `pickDay(day)`.
Проверка — браузер (задача 9).

### Задача 8: `calview.js`, `calwire.js` и подключение

**Файлы:** `web/calview.js`, `web/calwire.js`, `web/feed.js`, `web/taskview.js`, `web/viewswitch.js`,
`web/index.html`, `web/app.js`, VERSIONED.
**Даёт:** `createCalendar({ data, actions, onHead }) → { node, show(day), today(), redraw() }` — состояние
`CalState`, жесты, заголовок `{ title, actions: [Список, Сегодня] }`. `setupCalendarWire({ quick, details, feed })` →
`{ nodeFor(view, tasks, now) → HTMLElement|null }`: календарь, если режим включён и ящик из трёх; смена ящика —
`show(boxStartDay)`. Шапка списка трёх ящиков получает действие «Календарь». `viewHead` / `setupViewTitle`:
необязательные `actions: [{ id, label, onClick }]` → кнопки в `#view-actions`.

### Задача 9: документы, проверка, выкладка

`CONCEPT.md` §2.12/§5, `docs/CODEMAP.md` (новые модули), `decisions.md`, `PLAN.md`, `docs/OWNER-CHECKS.md`. Полный
прогон тестов и типов; браузер 375 и 1440 px, обе темы, на вымышленных задачах и подменённых событиях; выкладка
`install.sh main`, `/healthz`.
