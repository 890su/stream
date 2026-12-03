// The bottom navigation on a phone (owner, 2026-12-01, review docs/reviews/2026-12-01-mobile-ui-review.md step 2):
// Чат · Задачи · План · Контакты — any section in one tap. Чат is the queue, Задачи the list of the chosen view
// (a tap on it again opens the filters on the left), План the days on the right, Контакты the directory on the left;
// both panels open over the whole width from here. Hidden in a conversation, a task card, while typing and on a wide
// screen (the columns are there). navActive is pure — tested in node.

export const NAV = [
  { id: 'home', title: 'Чат', icon: '<path d="M20 14a3 3 0 0 1-3 3h-6l-5 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z"/><path d="M8 9h8m-8 4h5"/>' },
  { id: 'tasks', title: 'Задачи', icon: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>' },
  { id: 'plan', title: 'План', icon: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4M7.5 13h3M13.5 13h3M7.5 16.5h3"/>' },
  { id: 'contacts', title: 'Контакты', icon: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>' },
];

// Which section is in front: a panel opened over the centre wins, then the centre's view.
export function navActive({ mode, drawerOpen = false, drawerMode = null, planner = false }) {
  if (drawerOpen && drawerMode === 'contacts') return 'contacts';
  if (planner) return 'plan';
  if (mode === 'tasks' || mode === 'now' || mode === 'notes') return 'tasks';
  return 'home';
}

// deps: { state() → { mode, drawerOpen, drawerMode, planner, card }, waiting() → the queue's count, go(view), openDrawer(mode),
//   closeDrawer(), openPlanner(), closePlanner(), boxMenu(anchor) — the long press on «Задачи» }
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
  for (const item of NAV) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nav-item';
    button.dataset.nav = item.id;
    button.innerHTML = `<span class="nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${item.icon}</svg><span class="nav-badge" hidden></span></span><span class="nav-label">${item.title}</span>`;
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
    if (id === active && id !== 'tasks') return;
    if (id === 'tasks' && active === 'tasks') { deps.openDrawer('tasks'); return; } // again — the filters
    if (id !== 'contacts' && state.drawerOpen) { deps.closeDrawer(); await settled(); }
    if (id !== 'plan' && state.planner) { deps.closePlanner(); await settled(); }
    if (id === 'home' || id === 'tasks') await deps.go(id);
    if (id === 'plan') deps.openPlanner();
    if (id === 'contacts') deps.openDrawer('contacts');
    update();
  }

  function update() {
    const state = deps.state();
    const active = navActive(state);
    for (const [id, button] of buttons) {
      const on = id === active;
      button.classList.toggle('on', on);
      if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    const waiting = deps.waiting();
    const badge = buttons.get('home').querySelector('.nav-badge');
    badge.hidden = !waiting;
    badge.textContent = waiting > 99 ? '99+' : String(waiting || '');
    document.body.classList.toggle('panel-screen', active === 'contacts' || active === 'plan');
    // «+» (plusmenu.js) stands over the sections, not over a side panel that is not one: the task filters, a card.
    document.body.classList.toggle('plus-covered', Boolean(state.card || (state.drawerOpen && state.drawerMode !== 'contacts')));
    // «План» as a section is named by the top bar; over a conversation or a task card the panel keeps its head and ×.
    const covered = document.body.classList.contains('in-chat') || document.querySelector('#task-screen:not([hidden])');
    document.body.classList.toggle('plan-screen', active === 'plan' && !covered);
  }

  // The panel that fills the screen and has no head of its own — the top bar names it (viewswitch.js).
  function section() {
    if (navActive(deps.state()) === 'contacts') return 'contacts';
    return document.body.classList.contains('plan-screen') ? 'plan' : null;
  }

  return { update, section };
}
