// The switch of a list's view in the top bar (task views design §2): the current view's icon opens a small menu of
// the list's views (listviews.js). A box with only the list and the calendar keeps its «Календарь» button (calwire.js).
import { VIEW_TITLES } from './listviews.js';
import { popMenu } from './popmenu.js';

const ICONS = { list: 'list', calendar: 'calendar', matrix: 'flag', agenda: 'week', years: 'date', goals: 'star', board: 'board' };

// The head's action for `shown` ({ view, views }), or the calendar's button, or null for a list with one view.
export function listSwitch(shown, { onView, calendarAction = null }) {
  const others = shown.views.filter((view) => view !== 'calendar');
  if (others.length < 2) return calendarAction;
  return {
    id: 'list-view',
    icon: ICONS[shown.view] ?? 'list', // an icon keeps the list's name in the bar of a phone
    label: `Вид: ${VIEW_TITLES[shown.view].toLowerCase()}`,
    onClick: (event) => popMenu(event.currentTarget, shown.views.map((view) => ({
      icon: ICONS[view] ?? 'list',
      label: VIEW_TITLES[view],
      hint: view === shown.view ? 'сейчас' : undefined,
      run: () => { if (view !== shown.view) onView?.(view); },
    }))),
  };
}
