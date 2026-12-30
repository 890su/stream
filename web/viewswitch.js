// The views of the centre and the system back (docs/plans/2026-11-21-workspace-redesign-design.md): the conversation
// queue (home, since 2026-11-22) is the root — the app opens on it and the system back ends there; the dashboard
// («Сейчас»), a list of Задачи and the Лента get a history entry of their own, an open conversation one of its own
// (chatview.js). The left panel opens the dashboard, lists and contacts. The top bar says what stands in front, once
// (owner, 2026-12-03: no heading repeats the mode's name). backTarget, toHome and viewHead are pure.
import { CONV_FILTERS, convFilter } from './convfilter.js';
import { icon } from './icons.js';
import { rootView, has } from './features.js';

const TITLES = { now: 'Сейчас', notes: 'Заметки', feed: 'Лента', notices: 'Уведомления' };
const SECTIONS = { conversations: 'Чат', tasks: 'Задачи', notes: 'Заметки', plan: 'План' };

// A menu dismissed above a task must leave its underlying conversation open.
export const keepsConversation = (state) => Boolean(state?.conversation || state?.details || state?.task);

// Where the system back goes when it lands on `state` in view `mode`: the view under it (a conversation opened over
// a list), else the root — the queue, in the tasks app «Сегодня» (features.js); null — nothing to do here (an entry of a panel, a card or the view itself, or home).
export function backTarget(mode, state) {
  if (state?.drawer || keepsConversation(state)) return null;
  const target = state?.view ?? rootView();
  return target === mode ? null : target;
}

// Going home from a view or a conversation with its own history entry: pop that entry ('back'), so no dead entry is
// left for the system back to step through at the root; else switch in place ('stay').
export const toHome = (state) => (state?.view || state?.conversation ? 'back' : 'stay');

// The head of the top bar: { title, count?, onMenu? }. `section` — a phone's panel in front; `group` — the chosen
// group of «Чат»; `list` — the head of the open list of Задачи (taskview.js). A conversation has a head of its own
// (cardhead.js, with 🔍 of its own), so the top bar is not shown there (chat.css).
export function viewHead(mode, { section = null, group = null, list = null } = {}) {
  if (section === 'tasks' && !has('own')) return { title: has('focus') ? 'Задачи' : 'Проекты' }; // the project app's panel (apppanel.js)
  if (SECTIONS[section]) return { title: SECTIONS[section] };
  if (mode === 'home') return { title: CONV_FILTERS.find((item) => item.id === (group ?? 'all'))?.title ?? 'Все' };
  if (mode === 'tasks') return list ?? { title: 'Задачи' };
  if (mode === 'notes') return list ?? { title: TITLES.notes };
  return { title: TITLES[mode] ?? '' };
}

export function setupViewTitle({ feed }) {
  const title = document.querySelector('#view-title');
  const menu = document.querySelector('#list-menu');
  const actions = document.querySelector('#view-actions');
  const actionButton = (action) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: `${action.icon ? 'icon-button' : 'view-action'}${action.wide ? ' wide-only' : ''}${action.narrow ? ' narrow-only' : ''}${action.strong ? ' strong' : ''}` });
    if (action.icon) button.append(icon(action.icon)); else button.textContent = action.label;
    if (action.pressed !== undefined) button.setAttribute('aria-pressed', String(Boolean(action.pressed)));
    if (action.badge) button.append(Object.assign(document.createElement('span'), { className: 'view-action-badge', textContent: String(action.badge) }));
    button.dataset.action = action.id;
    const name = action.title ?? (action.icon ? action.label : null);
    if (name) { button.title = name; button.setAttribute('aria-label', name); }
    button.onclick = action.onClick;
    return button;
  };
  return {
    update(section = null) {
      const head = viewHead(feed.mode(), { section, group: convFilter.get(), list: feed.listHead?.() ?? null });
      const count = head.count ? Object.assign(document.createElement('span'), { className: 'task-list-count', textContent: String(head.count) }) : null;
      // A head with `onTitle(anchor)` makes its name a button (a project: the projects around it, projecthead.js); `up` — a small line above.
      if (head.onTitle) {
        const name = Object.assign(document.createElement('button'), { type: 'button', className: 'view-title-button' });
        name.setAttribute('aria-haspopup', 'menu');
        if (head.titleLabel) name.setAttribute('aria-label', head.titleLabel);
        const line = Object.assign(document.createElement('span'), { className: 'view-title-name' });
        line.append(Object.assign(document.createElement('span'), { className: 'view-title-text', textContent: head.title }), ...(count ? [count] : []), icon('chevron'));
        if (head.up) name.append(Object.assign(document.createElement('span'), { className: 'view-title-up', textContent: head.up }));
        name.append(line);
        name.onclick = () => head.onTitle(name);
        title.replaceChildren(name);
      } else title.replaceChildren(head.title, ...(count ? [' ', count] : []));
      title.classList.toggle('with-button', Boolean(head.onTitle));
      title.hidden = !head.title;
      menu.hidden = !head.onMenu;
      menu.onclick = head.onMenu ? () => head.onMenu(menu) : null;
      // The head's own buttons (`actions: [{ id, label, icon?, title?, wide?, strong?, onClick }]`, the calendar's —
      // calwire.js; with `icon` the button is that icon, `label` its name);
      // `calendar: true` hides the bar's buttons that do not belong to it (calendar.css).
      actions.replaceChildren(...(head.actions ?? []).map(actionButton));
      actions.hidden = !head.actions?.length;
      document.body.classList.toggle('calendar-on', Boolean(head.calendar));
    },
  };
}
