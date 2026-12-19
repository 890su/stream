// Routes narrow-screen navigation: Чат · Задачи · Календарь · Заметки («План» gave way to the right panel, 2026-12-06;
// «Календарь» — owner, 2026-12-19). Icons only: the name is the tooltip and the button's accessible name.

import { has } from './features.js';

export const NAV = [
  { id: 'home', title: 'Чат', feature: 'chat', icon: '<path d="M20 14a3 3 0 0 1-3 3h-6l-5 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z"/><path d="M8 9h8m-8 4h5"/>' },
  { id: 'tasks', title: 'Задачи', icon: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>' },
  { id: 'calendar', title: 'Календарь', icon: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="M8 13.5h2m4 0h2m-8 3h2"/>' },
  { id: 'notes', title: 'Заметки', icon: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18M3 7h4m-4 5h4m-4 5h4m5-9h5m-5 4h5"/>' },
];

// The sections this copy of the app has (features.js).
export const navItems = () => NAV.filter((item) => !item.feature || has(item.feature));

// Which section is in front: a panel opened over the centre wins, then the centre's view.
// `calendar` — the tasks show the calendar (calwire.js).
export function navActive({ mode, drawerOpen = false, drawerMode = null, calendar = false }) {
  if (drawerOpen) return { conversations: 'home', tasks: 'tasks', notes: 'notes' }[drawerMode] ?? 'home';
  if (mode === 'notes') return 'notes';
  if (mode === 'tasks' && calendar) return 'calendar';
  if (mode === 'tasks' || mode === 'now') return 'tasks';
  return 'home';
}

// deps: { state() → { mode, drawerOpen, drawerMode, card }, waiting() → the queue's count, go(view), openDrawer(mode),
//   given() → tasks given to me and not answered, closeDrawer(), pressDrawer(mode, current), rightOpen(), closeRight() — the right panel slid out over the centre,
//   boxMenu(anchor) — the long press on «Задачи», openCalendar(again) — «Календарь» (again: it is in front already) }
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
  for (const item of navItems()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nav-item';
    button.dataset.nav = item.id;
    button.title = item.title;
    button.setAttribute('aria-label', item.title);
    button.innerHTML = `<span class="nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${item.icon}</svg><span class="nav-badge" hidden></span></span>`;
    button.onclick = () => { if (held) { held = false; return; } pick(item.id); };
    if (item.id === 'tasks' && deps.boxMenu) holdTab(button);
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
    if (id === 'calendar') {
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
    const active = navActive(state);
    for (const [id, button] of buttons) {
      const on = id === active;
      button.classList.toggle('on', on);
      if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    const counts = { home: deps.waiting(), tasks: deps.given?.() ?? 0 };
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
