// The views of the centre and the system back (docs/plans/2026-11-21-workspace-redesign-design.md): the conversation
// queue (home, since 2026-11-22) is the root — the app opens on it and the system back ends there; the dashboard
// («Сейчас»), a list of Задачи and the Лента get a history entry of their own, an open conversation one of its own
// (chatview.js). The left panel opens the dashboard, lists and contacts. The top bar says what stands in front, once
// (owner, 2026-12-03: no heading repeats the mode's name). backTarget, toHome and viewHead are pure.
import { CONV_FILTERS, convFilter } from './convfilter.js';

const TITLES = { now: 'Сейчас', notes: 'Заметки', feed: 'Лента' };
const SECTIONS = { contacts: 'Контакты', plan: 'План' }; // a phone's panels over the whole width (bottomnav.js)

// Where the system back goes when it lands on `state` in view `mode`: the view under it (a conversation opened over
// a list), else the queue; null — nothing to do here (an entry of a panel, a card or the view itself, or home).
export function backTarget(mode, state) {
  if (state?.drawer || state?.details || state?.conversation || state?.task) return null;
  const target = state?.view ?? 'home';
  return target === mode ? null : target;
}

// Going home from a view or a conversation with its own history entry: pop that entry ('back'), so no dead entry is
// left for the system back to step through at the root; else switch in place ('stay').
export const toHome = (state) => (state?.view || state?.conversation ? 'back' : 'stay');

// The head of the top bar: { title, count?, onMenu? }. `section` — a phone's panel in front; `group` — the chosen
// group of «Чат»; `list` — the head of the open list of Задачи (taskview.js). A conversation has a head of its own
// (cardhead.js), so the top bar says nothing there.
export function viewHead(mode, { section = null, group = null, list = null } = {}) {
  if (SECTIONS[section]) return { title: SECTIONS[section] };
  if (mode === 'home') return { title: CONV_FILTERS.find((item) => item.id === (group ?? 'all'))?.title ?? 'Все' };
  if (mode === 'tasks') return list ?? { title: 'Задачи' };
  if (mode === 'notes') return list ?? { title: TITLES.notes };
  return { title: TITLES[mode] ?? '' };
}

export function setupViewTitle({ feed }) {
  const title = document.querySelector('#view-title');
  const menu = document.querySelector('#list-menu');
  return {
    update(section = null) {
      const head = viewHead(feed.mode(), { section, group: convFilter.get(), list: feed.listHead?.() ?? null });
      const count = head.count ? Object.assign(document.createElement('span'), { className: 'task-list-count', textContent: String(head.count) }) : null;
      title.replaceChildren(head.title, ...(count ? [' ', count] : []));
      title.hidden = !head.title;
      menu.hidden = !head.onMenu;
      menu.onclick = head.onMenu ? () => head.onMenu(menu) : null;
    },
  };
}
