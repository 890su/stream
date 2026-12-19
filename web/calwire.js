// The calendar inside the app (design 2026-12-07): the second view of the boxes Сегодня, Завтра, Запланировано.
// feed.js asks `nodeFor(view, tasks)` when the list's view is the calendar (listviews.js, a `view_change` of the person)
// and the box has one, else null (the list). Choosing a box opens the calendar on that box's day. The
// top bar gets the calendar's title and its buttons — ‹ ›, «Список», «Сегодня»; a list of the three boxes gets
// «Календарь» (`listAction`). Tasks close through taskquick.js, cards open in the right panel, events in their
// window (planevents.js) or in Google.
//
// Stage 2: a task dropped on an hour gets it the way «Когда?» writes it (with «Вернуть»), an event moves through the
// event window's request, an empty hour's «Задача» opens the quick-add sheet with its day and time, «Событие» the
// new-event window.
//
// setupCalendarWire({ quick, details, setView, onHeadChange, addTask }) → { nodeFor(view, tasks), head(), listAction(box) }
//   quick() → taskquick.js actions; details() → the right panel (details.js, its `calendar` — planevents.js);
//   setView(view) — the list's view written ('calendar' | 'list'); onHeadChange() — the top bar again (a move inside the calendar);
//   addTask(prefix) — the quick-add sheet with its line started (taskadd.js).
import { createCalendar } from './calview.js';
import { taskMove, eventMove, taskPrefix, eventHours } from './caldrag.js';
import { clock } from './calparts.js';
import { dayHead } from './calnav.js';
import { hasCalendar, boxStartDay } from './calmode.js';

export function setupCalendarWire({ quick, details, setView, onHeadChange = () => {}, addTask = () => {} }) {
  let calendar = null;
  let tasks = [];
  let box = null; // the box the calendar was opened from: another box — its day again

  const plan = () => details()?.calendar ?? null;
  const openEvent = (event) => {
    if (plan()?.canWrite(event.calendar)) plan().edit(event);
    else if (event.link) window.open(event.link, '_blank', 'noopener');
  };
  const ensure = () => calendar ??= createCalendar({
    data: { tasks: () => tasks, events: () => plan()?.busy() ?? [], calendars: () => plan()?.titles() ?? new Map() },
    actions: {
      done: (task) => quick()?.done(task),
      openTask: (id) => details()?.openTask(id),
      openEvent,
      canWrite: (id) => Boolean(plan()?.canWrite(id)),
      moveTask: (task, day, minute) => quick()?.act(task, taskMove(task, day, minute), `«${task.title}» — ${dayHead(day)}, ${clock(minute)}`),
      moveEvent: (event, day, minute) => plan()?.move(event, eventMove(event, day, minute)),
      newTask: (day, minute) => addTask(taskPrefix(day, minute)),
      newEvent: (day, minute) => plan()?.add(day, eventHours(minute)),
    },
    onHead: () => onHeadChange(),
  });
  const switchTo = (on) => { if (!on) box = null; void setView(on ? 'calendar' : 'list'); };

  return {
    // The calendar's node for this list, or null to draw the list.
    nodeFor(view, list) {
      if (!hasCalendar(view?.box)) { box = null; return null; }
      tasks = list;
      ensure();
      void plan()?.load(); // at most once a minute; new events redraw through planevents.subscribe
      if (view.box !== box) { box = view.box; calendar.show(boxStartDay(box)); } else calendar.redraw();
      return calendar.node;
    },
    // The top bar while the calendar is shown.
    // ‹ › and «Неделя / День» are for a mouse (`wide`: hidden on a phone, where the swipes do it); the bar keeps only
    // what the owner named (2026-12-07): notes, contacts, «Сегодня» — `calendar: true` hides the rest (viewswitch.js).
    head: () => ({
      title: calendar.head().title,
      calendar: true,
      actions: [
        { id: 'cal-prev', label: '‹', wide: true, title: calendar.head().view === 'day' ? 'Предыдущий день' : 'Предыдущая неделя', onClick: () => calendar.go('down') },
        { id: 'cal-next', label: '›', wide: true, title: calendar.head().view === 'day' ? 'Следующий день' : 'Следующая неделя', onClick: () => calendar.go('up') },
        { id: 'cal-week', label: calendar.head().view === 'day' ? 'Неделя' : 'День', icon: calendar.head().view === 'day' ? 'week' : 'date', wide: true, onClick: () => calendar.go(calendar.head().view === 'day' ? 'toWeek' : 'toDay') },
        // «Запланировано» has its feed too (agendaview.js): «Лента» beside «Список».
        ...(box === 'scheduled' ? [{ id: 'cal-agenda', label: 'Лента', icon: 'week', onClick: () => { box = null; void setView('agenda'); } }] : []),
        { id: 'cal-list', label: 'Список', icon: 'list', onClick: () => switchTo(false) },
        { id: 'cal-today', label: 'Сегодня', icon: 'sun', onClick: () => calendar.today() },
      ],
    }),
    // Back to today (the bottom bar's «Календарь» pressed again).
    today: () => calendar?.today(),
    // The list's button to the calendar, for the three boxes.
    listAction: (listBox) => (hasCalendar(listBox) ? { id: 'cal-open', label: 'Календарь', icon: 'calendar', onClick: () => switchTo(true) } : null),
  };
}
