// The switch of a list's view in the top bar (task views design §2): the current view's icon opens a small menu of
// the list's views (listviews.js). A box with only the list and the calendar keeps its «Календарь» button (calwire.js).
import { VIEW_TITLES } from './listviews.js';
import { popMenu } from './popmenu.js';

const ICONS = { list: 'list', calendar: 'calendar', matrix: 'flag', agenda: 'week', years: 'date', goals: 'star', board: 'board' };

// The head's action for `shown` ({ view, views }), or the calendar's button, or null for a list with one view.
// A board is offered twice: by sections and by statuses (its columns, boardcols.js).
export function listSwitch(shown, { onView, calendarAction = null }) {
  const others = shown.views.filter((view) => view !== 'calendar');
  if (others.length < 2) return calendarAction;
  const items = shown.views.flatMap((view) => (view === 'board'
    ? [['sections', 'Канбан по разделам'], ['status', 'Канбан по статусам']].map(([columns, label]) => ({ view, columns, label, now: shown.view === 'board' && shown.columns === columns }))
      // A board by a field (its «Вид», boardviewpanel.js) is the current one too.
      .concat(shown.view === 'board' && !['sections', 'status'].includes(shown.columns) ? [{ view, columns: shown.columns, label: 'Канбан', now: true }] : [])
    : [{ view, label: VIEW_TITLES[view], now: view === shown.view }]));
  return {
    id: 'list-view',
    icon: ICONS[shown.view] ?? 'list', // an icon keeps the list's name in the bar of a phone
    label: `Вид: ${VIEW_TITLES[shown.view].toLowerCase()}`,
    onClick: (event) => popMenu(event.currentTarget, items.map((item) => ({
      icon: ICONS[item.view] ?? 'list',
      label: item.label,
      hint: item.now ? 'сейчас' : undefined,
      run: () => { if (!item.now) onView?.(item.view, item.columns); },
    }))),
  };
}
