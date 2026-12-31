// Routes narrow-screen navigation: ⋮ · Чат · Задачи · Заметки («План» gave way to the right panel, 2026-12-06). Icons only:
// the name is the tooltip and the button's accessible name. «Календарь» left the row for the tabs of «Задачи» (tasktabs.js,
// owner 2026-12-31); the tasks app keeps it as a section of its own. ⋮ stands first (owner, 2026-12-31).

import { has } from './features.js';

export const NAV = [
  { id: 'home', title: 'Чат', feature: 'chat', icon: '<path d="M20 14a3 3 0 0 1-3 3h-6l-5 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z"/><path d="M8 9h8m-8 4h5"/>' },
  { id: 'tasks', title: 'Задачи', icon: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>' },
  // The tasks app with «Сегодня и Фокус» (design 2026-12-25-tasks-app-manager): «Сегодня · Проекты · Календарь · Уведомления».
  { id: 'projects', title: 'Проекты', app: true, feature: 'focus', icon: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>' },
  { id: 'calendar', title: 'Календарь', feature: 'calendar', app: true, icon: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="M8 13.5h2m4 0h2m-8 3h2"/>' },
  { id: 'notes', title: 'Заметки', feature: 'own', icon: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18M3 7h4m-4 5h4m-4 5h4m5-9h5m-5 4h5"/>' },
  // The app of shared projects (projectapp.js, design 2026-12-25): «Проект · Мои · Уведомления», only without the personal layer.
  { id: 'mine', title: 'Мои', app: true, without: 'focus', icon: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>' },
  { id: 'notices', title: 'Уведомления', app: true, icon: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>' },
];
const PROJECT = { title: 'Проект', icon: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>' };

// The sections this copy of the app has (features.js); without one's own tasks «Задачи» is the open project.
const TODAY = { title: 'Сегодня', icon: '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z"/>' };
export const navItems = () => NAV.filter((item) => (!item.feature || has(item.feature)) && (!item.app || !has('own')) && !(item.without && has(item.without)))
  .map((item) => (item.id === 'tasks' && !has('own') ? { ...item, ...(has('focus') ? TODAY : PROJECT) } : item));

// Which section is in front: a panel opened over the centre wins, then the centre's view.
// `calendar` — the tasks show the calendar (calwire.js); `mine` — the person's «Мои» of the project app.
// `project` — the tasks app with «Сегодня и Фокус» shows a project (its own section «Проекты»).
export function navActive({ mode, drawerOpen = false, drawerMode = null, calendar = false, mine = false, project = false }) {
  if (mode === 'notices') return 'notices';
  if (project && mode === 'tasks' && !drawerOpen && !calendar) return 'projects';
  if (mine && mode === 'tasks' && !drawerOpen) return 'mine';
  if (drawerOpen) return { conversations: 'home', tasks: 'tasks', notes: 'notes' }[drawerMode] ?? 'home';
  if (mode === 'notes') return 'notes';
  if (mode === 'tasks' && calendar) return 'calendar';
  if (mode === 'tasks' || mode === 'now') return 'tasks';
  return 'home';
}

// deps: { state() → { mode, drawerOpen, drawerMode, card }, waiting() → the queue's count, go(view), openDrawer(mode),
//   given() → tasks given to me and not answered, closeDrawer(), pressDrawer(mode, current), rightOpen(), closeRight() — the right panel slid out over the centre,
//   boxMenu(anchor) — the long press on «Задачи», openCalendar(again) — «Календарь» (again: it is in front already),
//   openProject(), openMine(), openNotices(), openToday(), notices() → the count not seen yet — the project app's sections }
export function setupBottomNav(deps) {
  const nav = document.querySelector('#bottom-nav');
  const buttons = new Map();
  // A long press on «Задачи» (450 ms) lifts the column of boxes (boxmenu.js); the tap that ends it does nothing else.
  let held = false;
  function holdTab(button) {
    let timer = null;
    let at = null;
    const cancel = () => { clearTimeout(timer); timer = null; };
    button.addEventListener('pointerdown', (event) => {
      held = false;
      at = { x: event.clientX, y: event.clientY };
      timer = setTimeout(() => { timer = null; held = true; navigator.vibrate?.(10); deps.boxMenu(button); }, 450);
    });
    button.addEventListener('pointermove', (event) => { if (timer && (Math.abs(event.clientX - at.x) > 10 || Math.abs(event.clientY - at.y) > 10)) cancel(); });
    button.addEventListener('pointerup', cancel);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('contextmenu', (event) => { event.preventDefault(); cancel(); if (!held) { held = true; deps.boxMenu(button); } });
  }
  // ⋮ — the app's menu (settings.js), first in the row (owner, 2026-12-31; before — last).
  const menu = document.createElement('button');
  menu.type = 'button';
  menu.className = 'nav-item app-menu-button';
  menu.title = 'Меню';
  menu.setAttribute('aria-label', 'Меню');
  menu.setAttribute('aria-haspopup', 'menu');
  menu.innerHTML = '<span class="nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg></span>';
  nav.append(menu);
  for (const item of navItems()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nav-item';
    button.dataset.nav = item.id;
    button.title = item.title;
    button.setAttribute('aria-label', item.title);
    button.innerHTML = `<span class="nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${item.icon}</svg><span class="nav-badge" hidden></span></span>`;
    button.onclick = () => { if (held) { held = false; return; } pick(item.id); };
    if (item.id === 'tasks' && deps.boxMenu && has('own')) holdTab(button);
    nav.append(button);
    buttons.set(item.id, button);
  }

  // A panel closes through the history (the system back stays in step): the next step waits for that back to land,
  // or a new panel's entry would be the one popped.
  const settled = () => new Promise((resolve) => {
    const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 350);
    window.addEventListener('popstate', done);
  });

  async function pick(id) {
    const state = deps.state();
    const active = navActive(state);
    if (deps.rightOpen?.()) { deps.closeRight(); await settled(); } // the right panel gives the screen back first
    if (!has('own') && ['tasks', 'projects', 'mine', 'notices'].includes(id)) {
      // The project app's sections replace the centre; the panel, if open, gives the screen back first. With «Сегодня и Фокус» «Сегодня» is a box.
      if (state.drawerOpen) { deps.closeDrawer?.(); await settled(); }
      await { tasks: has('focus') ? deps.openToday : deps.openProject, projects: deps.openProject, mine: deps.openMine, notices: deps.openNotices }[id]?.();
    } else if (id === 'calendar') {
      if (state.drawerOpen) { deps.closeDrawer?.(); await settled(); }
      await deps.openCalendar?.(active === 'calendar');
    } else {
      // Inside a conversation «Чат» goes back to the chats, not to the panel over it; from the calendar «Задачи» opens
      // their list (null — the section's default).
      const current = active === 'calendar' || (id === 'home' && state.mode === 'conversations' && !state.drawerOpen) ? null : active;
      deps.pressDrawer(id === 'home' ? 'conversations' : id, current === 'home' ? 'conversations' : current);
    }
    update();
    deps.onChange?.(); // switching an open panel changes its top-bar title too
  }

  function update() {
    const state = deps.state();
    const shown = navActive(state);
    const active = shown === 'calendar' && !buttons.has('calendar') ? 'tasks' : shown; // the calendar is a tab of «Задачи» here
    for (const [id, button] of buttons) {
      const on = id === active;
      button.classList.toggle('on', on);
      if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    const counts = { home: deps.waiting(), tasks: deps.given?.() ?? 0, notices: deps.notices?.() ?? 0 };
    for (const [id, count] of Object.entries(counts)) {
      const badge = buttons.get(id)?.querySelector('.nav-badge');
      if (!badge) continue;
      badge.hidden = !count;
      badge.textContent = count > 99 ? '99+' : String(count || '');
    }
    // «+» (plusmenu.js) stands over the sections, not over a side panel that is not one: the task filters, a card.
    document.body.classList.toggle('plus-covered', Boolean(state.card || state.drawerOpen));
  }

  // The panel that fills the screen and has no head of its own — the top bar names it (viewswitch.js).
  function section() {
    const state = deps.state();
    return state.drawerOpen ? state.drawerMode : null;
  }

  return { update, section };
}
