// The calendar itself (design docs/plans/2026-12-07-calendar-design.md): holds where it stands (CalState, calnav.js),
// builds the things of the shown days (calitems.js), draws the day (calday.js) or the week (calweek.js), turns
// gestures (calgesture.js) into moves, fits its height to the screen and keeps the hour grid's scroll across redraws.
// Knows nothing of the journal: `data` and `actions` come from calwire.js.
//
// createCalendar({ data, actions, onHead }) → { node, show(day), today(), go(gesture), redraw(), head(), toggleHours() }
//   data:    { tasks() → folded tasks, events() → Google events, calendars() → Map(id → title) }
//   actions: CalActions without pickDay (calparts.js) — the calendar adds pickDay itself
//   onHead({ title }) — the top bar's title changed (a move); head() — the current { title, view }
import { localDay, givenQuiet } from './boxes.js';
import { isOpen, involvesMe } from './taskfold.js';
import { dayItems, taskWhen } from './calitems.js';
import { eventDays } from './boxevents.js';
import { move, weekDays, dayHead, weekHead } from './calnav.js';
import { attachGestures } from './calgesture.js';
import { dragging } from './calpress.js';
import { dayView, gridStart } from './calday.js';
import { hourRange, workHours, setWorkHours } from './calhours.js';
import { weekView } from './calweek.js';
import { element } from './dom.js';

// The days that have things, for the mini month's dots: open tasks of mine with a date and the events' days.
function marksOf(tasks, events) {
  const days = new Set();
  for (const task of tasks) {
    if (!isOpen(task) || task.unconfirmed || task.trashed || task.filed || !involvesMe(task) || givenQuiet(task)) continue;
    const when = taskWhen(task);
    if (when) days.add(when.day);
  }
  for (const event of events) for (const key of eventDays(event).keys) days.add(key);
  return (day) => days.has(day);
}

// The height that fills the screen from the calendar's top to the first bar under it (the input, the sections).
function fit(root) {
  if (!root.isConnected) return;
  const top = root.getBoundingClientRect().top;
  const below = [...document.querySelectorAll('footer, nav')]
    .map((node) => node.getBoundingClientRect())
    .filter((box) => box.height > 0 && box.top > top + 120)
    .map((box) => box.top);
  root.style.height = `${Math.max(320, Math.min(window.innerHeight, ...below) - top)}px`;
}

// How many lines a week cell holds: the cell's height (4 rows on a phone, 2 on a wide screen) less its head.
const LINE_PX = 22;
const HEAD_PX = 30;
function linesFor(height) {
  const rows = window.matchMedia?.('(min-width: 1100px)').matches ? 2 : 4;
  return Math.max(2, Math.floor((height / rows - HEAD_PX) / LINE_PX));
}

export function createCalendar({ data, actions, onHead = () => {} }) {
  const today = () => localDay(new Date());
  let state = { view: 'day', day: today() };
  let grid = null;
  let scrolled = null; // { day, top } — the grid's scroll of the day shown, kept across redraws
  let work = workHours(); // working hours only (calhours.js), the device's choice
  const node = element('div', 'cal');
  const all = { ...actions, pickDay: (day) => go({ pick: day }) };

  const weekLines = () => linesFor(node.clientHeight || window.innerHeight * 0.7);
  const head = () => ({ title: state.view === 'day' ? dayHead(state.day) : weekHead(state.day), view: state.view, work });

  function draw(motion = null) {
    const now = new Date();
    const tasks = data.tasks();
    const events = data.events();
    const calendars = data.calendars();
    const marks = marksOf(tasks, events);
    const itemsOf = (day) => dayItems({ tasks, events, day, now, calendars });
    const items = state.view === 'day' ? itemsOf(state.day) : null;
    const range = items ? hourRange(items.timed, { work }) : { from: 0, to: 24 };
    const view = items
      ? dayView({ items, day: state.day, today: today(), now, actions: all, marks, range })
      : weekView({ days: weekDays(state.day).map(itemsOf), day: state.day, today: today(), actions: all, marks, lines: weekLines() });
    if (motion) view.classList.add(`cal-in-${typeof motion === 'string' ? motion : 'pick'}`);
    node.replaceChildren(view);
    grid = view.querySelector('.cal-grid');
    if (grid) {
      const day = state.day;
      grid.addEventListener('scroll', () => { scrolled = { day, top: grid.scrollTop }; }, { passive: true });
    }
    // Sized and scrolled once on screen: the feed may attach the node a few frames later (a first draw).
    const place = (tries) => {
      if (!node.isConnected) { if (tries > 0) requestAnimationFrame(() => place(tries - 1)); return; }
      fit(node);
      if (grid) grid.scrollTop = scrolled?.day === state.day ? scrolled.top : gridStart(state.day, today(), new Date(), range.from);
    };
    requestAnimationFrame(() => place(60));
  }

  function go(gesture) {
    const next = move(state, gesture, today());
    if (next.view === state.view && next.day === state.day) return;
    state = next;
    draw(gesture);
    onHead(head());
  }

  attachGestures(node, { view: () => state.view, grid: () => grid, onGesture: go, busy: dragging });
  window.addEventListener('resize', () => fit(node));

  return {
    node,
    head,
    go,
    show: (day) => { state = { view: 'day', day }; scrolled = null; draw(); },
    today: () => go('today'),
    redraw: () => draw(),
    // «Рабочие часы ↔ Все часы»: the grid drawn again from its usual place.
    toggleHours: () => { work = !work; setWorkHours(work); scrolled = null; draw(); onHead(head()); },
  };
}
